// Pure reliability helpers for the Gemini integration: no I/O, state or clock (callers inject rng), so each
// function is deterministic and unit-testable. gemini.js composes them.

/**
 * Parse an HTTP `Retry-After` value into milliseconds. Handles both integer seconds and an HTTP-date;
 * returns null when absent or unparseable so the caller falls back to computed backoff.
 * @param {string|null|undefined} headerValue
 * @param {number} [nowMs] current time in ms (injectable)
 * @returns {number|null} milliseconds to wait, or null
 */
function parseRetryAfter(headerValue, nowMs = Date.now()) {
  if (headerValue == null) return null;
  const raw = String(headerValue).trim();
  if (raw === '') return null;

  // delta-seconds form (e.g. "120")
  if (/^\d+$/.test(raw)) {
    return parseInt(raw, 10) * 1000;
  }

  // HTTP-date form (e.g. "Wed, 21 Oct 2015 07:28:00 GMT")
  const dateMs = Date.parse(raw);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - nowMs);
  }

  return null;
}

/**
 * Bounded exponential backoff with full jitter: `baseMs * 2^attempt` capped at `capMs`, then a random value
 * in [0, cappedBase] so concurrent clients don't retry in lockstep. A server Retry-After (ms) takes precedence
 * but is still capped unless `respectRetryAfterAboveCap` is true.
 *
 * @param {number} attempt zero-indexed retry attempt (0 = first retry)
 * @param {object} [opts]
 * @param {number} [opts.baseMs=500]
 * @param {number} [opts.capMs=8000]
 * @param {number|null} [opts.retryAfterMs=null] server Retry-After in ms, if any
 * @param {() => number} [opts.rng=Math.random] injectable RNG for deterministic tests
 * @returns {number} delay in milliseconds (integer, >= 0)
 */
function computeBackoffMs(attempt, opts = {}) {
  const { baseMs = 500, capMs = 8000, retryAfterMs = null, rng = Math.random } = opts;

  if (retryAfterMs != null && retryAfterMs >= 0) {
    // Honor the server's instruction but cap it so a hostile header can't stall a request.
    return Math.min(Math.round(retryAfterMs), capMs);
  }

  const safeAttempt = attempt < 0 ? 0 : attempt;
  const cappedBase = Math.min(capMs, baseMs * 2 ** safeAttempt);
  return Math.round(rng() * cappedBase);
}

// India Standard Time is a fixed UTC+5:30 offset year-round (no DST), so it
// can be handled with plain arithmetic rather than a timezone library.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * The next moment that is `hour:minute` IST at or after `nowMs` (tomorrow's if already past). Used for the key
 * pool's daily quota reset, since Gemini's quota resets at a fixed clock time.
 * @param {number} nowMs
 * @param {{hour?: number, minute?: number}} [opts] IST hour/minute, 24h clock. Default 12:30.
 * @returns {number} epoch ms of the next occurrence
 */
function nextDailyResetAt(nowMs, opts = {}) {
  const { hour = 12, minute = 30 } = opts;
  // Shift into IST, read the wall-clock date/time via the UTC accessors (the
  // shifted ms value, read as UTC, IS the IST wall clock), then shift back.
  const istNowMs = nowMs + IST_OFFSET_MS;
  const istDate = new Date(istNowMs);
  const istMidnightMs = Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate());
  let resetIstMs = istMidnightMs + hour * 60 * 60 * 1000 + minute * 60 * 1000;
  if (resetIstMs <= istNowMs) resetIstMs += 24 * 60 * 60 * 1000;
  return resetIstMs - IST_OFFSET_MS;
}

// Statuses that represent a transient upstream condition worth retrying.
const RETRIABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

/**
 * Classify a Gemini error or response condition into a retry decision and a stable reason code. The single
 * source of truth for what is retryable.
 *
 * @param {object} error an Error, optionally with `.status` (HTTP), `.code` (app-level, e.g. INPUT_BLOCKED) and/or `.name` (e.g. TimeoutError)
 * @returns {{ retriable: boolean, reason: string }}
 */
function classifyGeminiError(error) {
  if (!error) return { retriable: false, reason: 'unknown' };

  // App-level safety blocks are raised AFTER a successful 200 response; they
  // are not transport failures and must never be retried.
  if (error.code === 'INPUT_BLOCKED' || error.code === 'OUTPUT_BLOCKED') {
    return { retriable: false, reason: 'safety_blocked' };
  }

  // The teacher cancelled ("Stop generating") — a deliberate client action, never a transient failure to retry.
  if (error.code === 'CLIENT_ABORTED') {
    return { retriable: false, reason: 'client_aborted' };
  }

  // Abort/timeout from AbortSignal.timeout has no HTTP status.
  if (error.name === 'TimeoutError' || error.name === 'AbortError') {
    return { retriable: true, reason: 'timeout' };
  }

  const status = error.status;
  if (status == null) {
    // No status → network-level failure (DNS, connection reset, etc.).
    return { retriable: true, reason: 'network' };
  }
  if (status === 429) {
    return { retriable: true, reason: 'rate_limited' };
  }
  if (RETRIABLE_STATUS.has(status)) {
    return { retriable: true, reason: 'upstream_5xx' };
  }
  if (status === 401 || status === 403) {
    return { retriable: false, reason: 'auth' };
  }
  // Key-specific, so gemini.js tries the next key instead of failing the request. A 404 is a model this key can't
  // use (e.g. gemini-2.5-flash "no longer available to new users" on some keys); a 400 with Google's reason
  // API_KEY_INVALID is a bad key, cooled down like any auth failure. Every other 400 (e.g. INVALID_ARGUMENT, a bad
  // request body) is the same on every key, so it stays a non-rotating client_error.
  if (status === 404) {
    return { retriable: false, reason: 'model_unavailable' };
  }
  if (status === 400 && error.googleReason === 'API_KEY_INVALID') {
    return { retriable: false, reason: 'auth' };
  }
  if (status >= 400 && status < 500) {
    return { retriable: false, reason: 'client_error' };
  }
  // Any other status: be conservative and do not retry.
  return { retriable: false, reason: 'non_retriable' };
}

const GOOGLE_CODE_RE = /^[A-Z][A-Z0-9_]{0,63}$/;

/**
 * The machine-readable codes from a Gemini error body ({ error: { status, details: [{ reason }] } }), for logging and
 * classification. Only enum-like codes (e.g. "NOT_FOUND", "API_KEY_INVALID") are returned, never Google's message
 * text, so nothing request-specific can reach the logs. Missing or malformed bodies give nulls.
 * @param {string} text the raw error response body
 * @returns {{ googleStatus: string|null, googleReason: string|null }}
 */
function parseGoogleError(text) {
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { googleStatus: null, googleReason: null };
  }
  const error = body && typeof body === 'object' ? body.error : null;
  const status = error && typeof error.status === 'string' && GOOGLE_CODE_RE.test(error.status) ? error.status : null;
  const details = error && Array.isArray(error.details) ? error.details : [];
  const reasonEntry = details.find((d) => d && typeof d.reason === 'string' && GOOGLE_CODE_RE.test(d.reason));
  return { googleStatus: status, googleReason: reasonEntry ? reasonEntry.reason : null };
}

module.exports = {
  parseRetryAfter, computeBackoffMs, classifyGeminiError, nextDailyResetAt, parseGoogleError, RETRIABLE_STATUS,
};
