const childProcess = require('child_process');
const { inspectPdf } = require('../../src/lib/pdfInspection');
const { buildPdf, TEXT, SHAPE, IMAGE } = require('../helpers/pdfFixtures');

const inspect = (buffer) => inspectPdf(buffer, { maxPages: 10 });

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe('inspectPdf', () => {
  test('a text PDF is ok, and the caller\'s buffer is left intact', async () => {
    const buffer = buildPdf([TEXT]);
    const before = Buffer.from(buffer);
    expect(await inspect(buffer)).toEqual({ status: 'ok', hasText: true });
    expect(buffer.equals(before)).toBe(true);
  });

  test.each([
    ['an image-only (scanned) page', [IMAGE]],
    ['a drawing-only page', [SHAPE]],
    ['an image after a blank page', ['', IMAGE]],
  ])('%s is ok without text', async (_label, pages) => {
    expect(await inspect(buildPdf(pages))).toEqual({ status: 'ok', hasText: false });
  });

  test('text on a later page counts', async () => {
    expect(await inspect(buildPdf([IMAGE, TEXT]))).toEqual({ status: 'ok', hasText: true });
  });

  test.each([
    ['one empty page', ['']],
    ['several empty pages', ['', '', '']],
    ['only spaces as text', ['BT /F1 24 Tf 72 700 Td (   ) Tj ET']],
  ])('%s is blank', async (_label, pages) => {
    expect(await inspect(buildPdf(pages))).toEqual({ status: 'blank' });
  });

  test('a file longer than the pages looked at is not called blank', async () => {
    expect(await inspectPdf(buildPdf(['', '', '']), { maxPages: 2 })).toEqual({ status: 'ok', hasText: false });
  });

  test('a PDF that needs a password', async () => {
    expect(await inspect(buildPdf([TEXT], { encrypt: 'user' }))).toEqual({ status: 'password' });
  });

  test('a restricted PDF that opens without a password is accepted', async () => {
    const result = await inspect(buildPdf([SHAPE], { encrypt: 'owner' }));
    expect(result.status).toBe('ok');
  });

  test.each([0.9, 0.6, 0.3])('a PDF cut off at %s of its length is damaged', async (share) => {
    const whole = buildPdf([TEXT, TEXT, TEXT]);
    expect(await inspect(whole.subarray(0, Math.floor(whole.length * share)))).toEqual({ status: 'damaged' });
  });

  test('a PDF header followed by rubbish is damaged', async () => {
    expect(await inspect(Buffer.from('%PDF-1.4\nnot really a pdf', 'latin1'))).toEqual({ status: 'damaged' });
  });

  test('a few bytes after the end marker are tolerated', async () => {
    const result = await inspect(Buffer.concat([buildPdf([TEXT]), Buffer.alloc(100, 0x20)]));
    expect(result).toEqual({ status: 'ok', hasText: true });
  });

  test('text in a font that cannot be loaded is not called blank', async () => {
    const buffer = buildPdf([TEXT], { font: '<< /Type /Font /Subtype /Bogus /BaseFont /Nope >>' });
    expect(await inspect(buffer)).toEqual({ status: 'ok', hasText: true });
  });
});

describe('inspectPdf limits', () => {
  const inspectWith = (buffer, limits) => inspectPdf(buffer, { maxPages: 10, limits });
  const expectStopped = (reason) =>
    expect(console.warn).toHaveBeenCalledWith('[pdfInspection] could not read a PDF', { reason });

  test('too many drawing operations hit the heap limit', async () => {
    const bomb = buildPdf(['0 0 1 1 re f\n'.repeat(2_000_000)], { compress: true });
    const limits = { heapMb: 64, growthBytes: 2 ** 31 };
    expect(await inspectWith(bomb, limits)).toEqual({ status: 'unreadable' });
    expectStopped('heap limit');
  }, 30_000);

  test('a stream that inflates hugely hits the memory limit', async () => {
    const bomb = buildPdf([Buffer.alloc(200_000_000, 0x20)], { compress: true });
    expect(await inspectWith(bomb, { growthBytes: 64 * 1024 * 1024 })).toEqual({ status: 'unreadable' });
    expectStopped('memory limit');
  }, 30_000);

  test('a parse that takes too long is stopped, and later files are still inspected', async () => {
    expect(await inspectWith(buildPdf([TEXT]), { timeoutMs: 1 })).toEqual({ status: 'unreadable' });
    expectStopped('time limit');
    expect(await inspect(buildPdf([TEXT]))).toEqual({ status: 'ok', hasText: true });
  });

  test('concurrent inspections all get their own answer', async () => {
    const results = await Promise.all([inspect(buildPdf([TEXT])), inspect(buildPdf([''])), inspect(buildPdf([SHAPE]))]);
    expect(results.map((result) => result.status)).toEqual(['ok', 'blank', 'ok']);
  });

  test('the parser process gets none of the server\'s environment', async () => {
    const spawn = vi.spyOn(childProcess, 'spawn');
    await inspect(buildPdf([TEXT]));
    expect(spawn.mock.calls[0][2].env).toEqual({});
  });
});
