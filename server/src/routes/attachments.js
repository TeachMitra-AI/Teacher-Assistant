// Multimodal attachments: POST /api/coach/attachment, a sibling of /api/coach rather than an extension, with the same
// response envelope, auth and normalization, so the most-used /coach handler is untouched
// (docs/multimodal-attachments-architecture.md).
// Files are never persisted: multer uses memoryStorage and the buffer is discarded when the request completes. Never
// use diskStorage here; Railway's filesystem is ephemeral. What IS saved, after a successful answer, is the history row
// (question, answer and the file names and kinds only), so the turn survives a refresh like a text turn does.
// It reuses attachments/uploadGate.js (flag gate + multer), lib/fileValidation.js, attachments/describeAttachment.js and
// assistant/budget.js's generic per-user counter.

const crypto = require('crypto');
const express = require('express');

const { asyncHandler } = require('../lib/asyncHandler');
const { sendAiError } = require('../lib/sendAiError');
const { authRequired } = require('../middleware/auth');
const { requireAttachmentsEnabled, uploadFiles } = require('../attachments/uploadGate');
const { validateAttachmentBatch } = require('../lib/fileValidation');
const { describeAttachment } = require('../attachments/describeAttachment');
const { normalizeQuery } = require('../safety/inputGuard');
const { LANGUAGE_NAMES } = require('../prompts');
const { prisma } = require('../lib/db');
const { threadKeyWhere } = require('../lib/conversationHistory');

const router = express.Router();

// Mirrors MAX_QUERY_LENGTH in index.js (the /coach bound), which index.js doesn't export. Promote to a shared leaf
// module if a third file needs it (see lib/resourceFields.js).
const MAX_QUERY_LENGTH = 500;

// Same rule as POST /api/coach's optional conversationId (index.js): groups this turn with the earlier turns of a thread.
const CONVERSATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_STORED_NAME_LENGTH = 120;

// The name to store for an uploaded file. Browsers send UTF-8 names but the multipart parser reads them as latin1, so a
// Hindi or accented name arrives garbled; re-decoding recovers it, and a name that wasn't UTF-8 is kept as received.
// Control characters are stripped and the length bounded: it is teacher-supplied text that history later shows.
function storedFileName(originalname) {
  let name = typeof originalname === 'string' ? originalname : '';
  // Only a name made entirely of latin1 characters can be a mis-decoded UTF-8 one. A name that already holds characters
  // above U+00FF was decoded correctly (say, after a parser setting change), and re-decoding it would corrupt it.
  if (!/[\u0100-\uffff]/.test(name)) {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD')) name = decoded;
  }
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_STORED_NAME_LENGTH);
  return name || 'attachment';
}

// Wording for this route's Gemini-failure responses, passed to the shared sendAiError mapper (lib/).
const AI_ERROR_MESSAGES = {
  safetyBlockedMessage: "This couldn't be processed — try rephrasing your question.",
  upstreamUnavailableMessage: 'Failed to process the attachment. Please try again.',
};

router.post(
  '/coach/attachment',
  authRequired,
  requireAttachmentsEnabled(),
  uploadFiles,
  asyncHandler(async (req, res) => {
    const requestId = crypto.randomUUID();
    const flags = req.attachmentFlags;

    // "Stop generating" (client Composer): the teacher aborted the fetch, which closes this connection. The signal is passed
    // to Gemini so the upstream call stops too, and a cancelled turn is neither saved nor answered. Listens on `res`, not
    // `req` as index.js does for /api/coach: multer has already read the body by now, and Node emits the request's 'close'
    // right after that (before this handler runs), so a listener added here on `req` would never fire on a real disconnect.
    // The response's 'close' fires on a dropped connection and also after a normal finish, hence the writableEnded check.
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const attachmentGemini = req.app.locals.attachmentGemini || req.app.locals.gemini;
    if (!attachmentGemini || typeof attachmentGemini.generateContent !== 'function') {
      return res.status(503).json({ error: 'AI features are unavailable right now.', requestId });
    }

    const files = req.files || [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'At least one file is required.', code: 'FILE_REQUIRED', requestId });
    }

    const { query, language = 'en', conversationId: rawConversationId } = req.body || {};
    if (typeof query !== 'string' || query.trim().length === 0) {
      return res.status(400).json({ error: 'A non-empty "query" string is required.', requestId });
    }
    if (query.length > MAX_QUERY_LENGTH) {
      return res.status(400).json({ error: `Query must be at most ${MAX_QUERY_LENGTH} characters.`, requestId });
    }
    if (typeof language !== 'string' || !LANGUAGE_NAMES[language]) {
      return res.status(400).json({ error: 'Unsupported "language".', requestId });
    }

    if (rawConversationId !== undefined && (typeof rawConversationId !== 'string' || !CONVERSATION_ID_PATTERN.test(rawConversationId))) {
      return res.status(400).json({ error: 'Invalid "conversationId".', requestId });
    }
    const conversationId = rawConversationId || null;

    const normalizedQuery = normalizeQuery(query.trim());
    if (normalizedQuery.length === 0) {
      return res.status(400).json({ error: 'A non-empty "query" string is required.', requestId });
    }

    // Per-user daily budget using assistant/budget.js's generic counter. One unit per request however many files it
    // carries; the per-request size and count caps bound the worst case.
    const budget = req.app.locals.attachmentBudget;
    if (budget && !budget.consume(req.user.id)) {
      return res.status(429).json({
        error: 'You have used up today\'s attachment budget. Please try again tomorrow.',
        code: 'BUDGET_EXHAUSTED',
        requestId,
      });
    }

    const validation = validateAttachmentBatch(
      files.map((f) => f.buffer),
      {
        maxBytes: flags.maxFileSizeMb * 1024 * 1024,
        maxPdfPages: flags.maxPdfPages,
        maxFiles: flags.maxFiles,
        maxTotalBytes: flags.maxTotalSizeMb * 1024 * 1024,
      }
    );
    if (!validation.ok) {
      return res.status(400).json({ error: validation.message, code: validation.code, requestId });
    }

    try {
      const attachments = files.map((file, i) => ({ buffer: file.buffer, mimeType: validation.files[i].mimeType }));
      const result = await describeAttachment({
        gemini: attachmentGemini,
        attachments,
        query: normalizedQuery,
        language,
        correlationId: requestId,
        signal: abortController.signal,
      });

      // Cancelled just as Gemini finished: the teacher already saw "Stopped generating", so nothing is saved or sent.
      if (abortController.signal.aborted) {
        console.log('[attachments] coach_attachment_cancelled', { requestId, fileCount: files.length, ...result.metrics });
        return;
      }

      console.log('[attachments] coach_attachment_completed', { requestId, fileCount: files.length, ...result.metrics });

      // Save the turn so it is still in history after a refresh. Only the names and kinds of the files are kept, never
      // their bytes. A failure here must not break the answer the teacher is waiting for, and never logs a name.
      let queryId = null;
      try {
        // A later turn inherits the thread's rename/pin (stored per row), scoped to this user like POST /api/coach.
        const thread = conversationId
          ? await prisma.query.findFirst({
              where: threadKeyWhere(req.user.id, conversationId),
              orderBy: { createdAt: 'desc' },
              select: { title: true, pinned: true },
            })
          : null;
        const saved = await prisma.query.create({
          data: {
            userId: req.user.id,
            schoolId: req.user.schoolId,
            queryText: normalizedQuery,
            language,
            context: JSON.stringify({
              attachments: files.map((file, i) => ({
                name: storedFileName(file.originalname),
                kind: validation.files[i].mimeType === 'application/pdf' ? 'pdf' : 'image',
              })),
            }),
            responseText: result.text,
            responseTimeMs: result.metrics.latencyMs || null,
            conversationId,
            ...(thread ? { title: thread.title, pinned: thread.pinned } : {}),
          },
        });
        queryId = saved.id;
      } catch (persistError) {
        // Not persistError.message: a Prisma error can echo the row's data (the question, the file names).
        console.error('[attachments] coach_attachment_persist_failed', { requestId, name: persistError.name, code: persistError.code });
      }

      return res.json({
        success: true,
        text: result.text,
        responseTime: result.metrics.latencyMs,
        timestamp: new Date().toISOString(),
        language,
        context: {},
        queryId,
        requestId,
        ...(conversationId ? { conversationId } : {}),
      });
    } catch (error) {
      // The teacher cancelled: the connection is gone, so there is nothing to send, save or count as a failure.
      if (abortController.signal.aborted) {
        console.log('[attachments] coach_attachment_cancelled', { requestId, fileCount: files.length, ...(error.metrics || {}) });
        return;
      }
      console.error('[attachments] coach_attachment_failed', {
        requestId,
        fileCount: files.length,
        status: error.status,
        code: error.code,
        message: error.message,
        ...(error.metrics || {}),
      });
      return sendAiError(res, error, requestId, AI_ERROR_MESSAGES);
    }
  })
);

module.exports = router;
