// Why an uploaded PDF can't be used, decided locally (pdf.js) so it costs no AI call and no daily budget, and so the
// teacher gets a specific message. It only parses: nothing is rendered or written to disk. The parsing happens in a
// short-lived child process (pdfInspectionWorker.js), so a hostile file can't take the server down or stall it.
const childProcess = require('child_process');
const path = require('path');
const { clearTimeout } = require('timers');

const WORKER_PATH = path.join(__dirname, 'pdfInspectionWorker.js');

// Per PDF. An ordinary 10-page scan needs well under a fifth of the memory and a second of the time.
const LIMITS = { heapMb: 256, growthBytes: 256 * 1024 * 1024, timeoutMs: 10_000 };

function inspectInChild(buffer, maxPages, { heapMb, growthBytes, timeoutMs }) {
  return new Promise((resolve, reject) => {
    // An empty environment: the parser gets none of the server's secrets.
    const child = childProcess.spawn(process.execPath, [WORKER_PATH], {
      env: {},
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      serialization: 'advanced',
    });
    let settled = false;
    let timer = null;
    const settle = (finish, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      finish(value);
    };
    const unreadable = (reason) => settle(resolve, { status: 'unreadable', reason });

    timer = setTimeout(() => unreadable('time limit'), timeoutMs);
    child.on('error', (error) => settle(reject, error));
    child.on('exit', () => unreadable('parser stopped'));
    child.on('message', ({ result, failure }) => {
      if (failure) settle(reject, new Error(`PDF inspection failed: ${failure}`));
      else settle(resolve, result);
    });
    child.send({ bytes: buffer, maxPages, heapMb, growthBytes }, (error) => {
      if (error) unreadable('parser stopped');
    });
  });
}

// One at a time, so parsing can't add up to more than one PDF's limit.
let queue = Promise.resolve();

/**
 * @param {Buffer} buffer a file whose magic bytes already say PDF
 * @param {{ maxPages: number, limits?: Partial<typeof LIMITS> }} options maxPages: pages looked at; a longer file is
 *   never called blank. limits: for tests
 * @returns {Promise<{status: 'ok', hasText: boolean} | {status: 'password'|'damaged'|'blank'|'unreadable'}>}
 */
async function inspectPdf(buffer, { maxPages, limits }) {
  const run = queue.then(() => inspectInChild(buffer, maxPages, { ...LIMITS, ...limits }));
  queue = run.catch(() => {});
  const { reason, ...result } = await run;
  if (result.status === 'unreadable') console.warn('[pdfInspection] could not read a PDF', { reason });
  return result;
}

module.exports = { inspectPdf };
