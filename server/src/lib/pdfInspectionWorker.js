// Parses one uploaded PDF for pdfInspection.js. A small file can inflate to gigabytes, so this runs in its own process:
// its worker thread parses (heap capped), while its main thread watches the process's memory, which also holds the
// decompressed data that the heap cap doesn't count. Watching this process alone keeps other server work out of it.
const { clearInterval } = require('timers');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const MEMORY_POLL_MS = 10;

// A complete PDF ends with this marker. pdf.js silently rebuilds many cut-off files, so a successful parse alone
// doesn't show that the file is whole.
const EOF_MARKER = '%%EOF';
const EOF_SEARCH_BYTES = 1024;

// Operators that put something other than text on a page.
const PAINT_OPS = [
  'stroke', 'closeStroke', 'fill', 'eoFill', 'fillStroke', 'eoFillStroke', 'closeFillStroke', 'closeEOFillStroke',
  'shadingFill', 'paintImageXObject', 'paintImageXObjectRepeat', 'paintInlineImageXObject',
  'paintInlineImageXObjectGroup', 'paintImageMaskXObject', 'paintImageMaskXObjectGroup',
  'paintImageMaskXObjectRepeat', 'paintSolidColorImageMask',
];

// pdf.js gives no glyphs at all for text in a font it can't load. That is still text, so the page isn't blank.
function showsText(glyphs) {
  const characters = glyphs.filter((glyph) => typeof glyph?.unicode === 'string');
  return characters.length === 0 || characters.some((glyph) => glyph.unicode.trim() !== '');
}

// Stops at the first text found: that settles both questions (not blank, not a text-less scan).
async function scanPages(document, OPS, maxPages) {
  const paintOps = new Set(PAINT_OPS.map((name) => OPS[name]));
  let hasGraphics = false;
  for (let number = 1; number <= Math.min(document.numPages, maxPages); number += 1) {
    const page = await document.getPage(number);
    const { fnArray, argsArray } = await page.getOperatorList();
    for (let i = 0; i < fnArray.length; i += 1) {
      if (fnArray[i] === OPS.showText && showsText(argsArray[i][0])) return { hasText: true, hasGraphics };
      if (paintOps.has(fnArray[i])) hasGraphics = true;
    }
  }
  return { hasText: false, hasGraphics };
}

async function parse(bytes, maxPages) {
  // ESM-only package. Outside the try: a broken install is a server error, not a bad file.
  const { getDocument, OPS, VerbosityLevel } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const endsProperly = Buffer.from(bytes.subarray(-EOF_SEARCH_BYTES)).includes(EOF_MARKER);
  const loadingTask = getDocument({
    data: new Uint8Array(bytes), // a copy: pdf.js may detach what it is given
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    const document = await loadingTask.promise;
    if (!endsProperly) return { status: 'damaged' };
    const { hasText, hasGraphics } = await scanPages(document, OPS, maxPages);
    if (!hasText && !hasGraphics && document.numPages <= maxPages) return { status: 'blank' };
    return { status: 'ok', hasText };
  } catch (error) {
    if (error?.name === 'PasswordException') return { status: 'password' };
    if (error?.name === 'InvalidPDFException') return { status: 'damaged' };
    // Name and message come from the parser, not the file's name or text.
    return { status: 'unreadable', reason: { name: error?.name, message: error?.message } };
  } finally {
    await loadingTask.destroy();
  }
}

// The child process's main thread. It answers once and is then killed by the parent.
function supervise({ bytes, maxPages, heapMb, growthBytes }) {
  const baseline = process.memoryUsage.rss();
  const worker = new Worker(__filename, {
    workerData: { bytes, maxPages },
    resourceLimits: { maxOldGenerationSizeMb: heapMb },
  });
  let answered = false;
  let watchdog = null;
  const answer = (message) => {
    if (answered) return;
    answered = true;
    clearInterval(watchdog);
    process.send(message);
    worker.terminate();
  };
  watchdog = setInterval(() => {
    if (process.memoryUsage.rss() - baseline > growthBytes) {
      answer({ result: { status: 'unreadable', reason: 'memory limit' } });
    }
  }, MEMORY_POLL_MS);
  worker.on('message', answer);
  worker.on('error', (error) => {
    if (error?.code === 'ERR_WORKER_OUT_OF_MEMORY') {
      answer({ result: { status: 'unreadable', reason: 'heap limit' } });
    } else {
      answer({ failure: `${error?.name}: ${error?.message}` });
    }
  });
}

if (isMainThread) {
  process.once('message', supervise);
  process.on('disconnect', () => process.exit(0));
} else {
  parse(workerData.bytes, workerData.maxPages).then(
    (result) => parentPort.postMessage({ result }),
    (error) => parentPort.postMessage({ failure: `${error?.name}: ${error?.message}` })
  );
}
