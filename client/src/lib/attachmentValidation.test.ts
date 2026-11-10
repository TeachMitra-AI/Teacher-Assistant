import { describe, expect, it } from 'vitest';
import { attachmentKind, effectiveMimeType, validateAttachmentFile, validateNewAttachments } from './attachmentValidation';
import { MAX_ATTACHMENT_SIZE_MB, MAX_ATTACHMENTS_COUNT, MAX_ATTACHMENTS_TOTAL_SIZE_MB } from '../config';

function makeFile(name: string, type: string, sizeBytes: number): File {
  const content = new Uint8Array(sizeBytes);
  return new File([content], name, { type });
}

describe('attachmentKind', () => {
  it('maps application/pdf to "pdf"', () => {
    expect(attachmentKind('application/pdf')).toBe('pdf');
  });

  it('maps any image/* mimeType to "image"', () => {
    expect(attachmentKind('image/jpeg')).toBe('image');
    expect(attachmentKind('image/png')).toBe('image');
    expect(attachmentKind('image/webp')).toBe('image');
  });

  it('returns null for anything else', () => {
    expect(attachmentKind('application/msword')).toBeNull();
    expect(attachmentKind('text/plain')).toBeNull();
  });
});

describe('effectiveMimeType', () => {
  it('keeps a real browser-reported type, even when the extension disagrees', () => {
    expect(effectiveMimeType(makeFile('photo.heic', 'image/jpeg', 10))).toBe('image/jpeg');
  });

  it('infers heic/heif from the extension only when the type is missing or octet-stream', () => {
    expect(effectiveMimeType(makeFile('a.HEIC', '', 10))).toBe('image/heic');
    expect(effectiveMimeType(makeFile('a.heif', 'application/octet-stream', 10))).toBe('image/heif');
    expect(effectiveMimeType(makeFile('a.bin', '', 10))).toBe('');
  });
});

describe('validateAttachmentFile', () => {
  it('accepts a small JPEG', () => {
    const file = makeFile('question.jpg', 'image/jpeg', 1024);
    expect(validateAttachmentFile(file)).toEqual({ ok: true });
  });

  it('accepts a PDF right at the size boundary', () => {
    const file = makeFile('chapter.pdf', 'application/pdf', MAX_ATTACHMENT_SIZE_MB * 1024 * 1024);
    expect(validateAttachmentFile(file)).toEqual({ ok: true });
  });

  it('rejects a file over the size cap', () => {
    const file = makeFile('big.jpg', 'image/jpeg', MAX_ATTACHMENT_SIZE_MB * 1024 * 1024 + 1);
    const result = validateAttachmentFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('too large');
  });

  it('rejects an empty file', () => {
    const file = makeFile('empty.jpg', 'image/jpeg', 0);
    const result = validateAttachmentFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('empty');
  });

  it('accepts iPhone HEIC/HEIF photos by declared type', () => {
    expect(validateAttachmentFile(makeFile('IMG_1.heic', 'image/heic', 1024))).toEqual({ ok: true });
    expect(validateAttachmentFile(makeFile('IMG_2.heif', 'image/heif', 1024))).toEqual({ ok: true });
  });

  it('accepts a .heic/.heif file the browser reports with no type, matched by extension (case-insensitive)', () => {
    expect(validateAttachmentFile(makeFile('IMG_1.HEIC', '', 1024))).toEqual({ ok: true });
    expect(validateAttachmentFile(makeFile('IMG_2.heif', 'application/octet-stream', 1024))).toEqual({ ok: true });
  });

  it('still rejects an untyped file with any other extension, and a typed non-image named .heic', () => {
    expect(validateAttachmentFile(makeFile('notes.txt', '', 1024)).ok).toBe(false);
    expect(validateAttachmentFile(makeFile('noextension', '', 1024)).ok).toBe(false);
    expect(validateAttachmentFile(makeFile('fake.heic', 'text/plain', 1024)).ok).toBe(false);
  });

  it('still enforces the size cap and rejects empty HEIC files', () => {
    expect(validateAttachmentFile(makeFile('big.heic', 'image/heic', MAX_ATTACHMENT_SIZE_MB * 1024 * 1024 + 1)).ok).toBe(false);
    expect(validateAttachmentFile(makeFile('empty.heic', 'image/heic', 0)).ok).toBe(false);
  });

  it('rejects an unsupported mimeType (e.g. a DOCX)', () => {
    const file = makeFile('notes.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 1024);
    const result = validateAttachmentFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('Unsupported');
  });
});

describe('validateNewAttachments', () => {
  it('accepts multiple valid files of mixed types with no existing attachments', () => {
    const files = [makeFile('a.jpg', 'image/jpeg', 1024), makeFile('b.png', 'image/png', 1024), makeFile('c.pdf', 'application/pdf', 1024)];
    const result = validateNewAttachments([], files);
    expect(result.accepted).toEqual(files);
    expect(result.error).toBeNull();
  });

  it('drops invalid files (wrong type / too large) but keeps the valid ones, with a combined error message', () => {
    const good = makeFile('a.jpg', 'image/jpeg', 1024);
    const badType = makeFile('b.docx', 'application/msword', 1024);
    const badSize = makeFile('c.jpg', 'image/jpeg', MAX_ATTACHMENT_SIZE_MB * 1024 * 1024 + 1);
    const result = validateNewAttachments([], [good, badType, badSize]);
    expect(result.accepted).toEqual([good]);
    expect(result.error).toContain("2 files weren't added");
  });

  it('accepts files up to MAX_ATTACHMENTS_COUNT and drops the rest, counting files already in the tray', () => {
    const existingSizes = Array(MAX_ATTACHMENTS_COUNT - 1).fill(1024); // one slot free
    const newFiles = [makeFile('a.jpg', 'image/jpeg', 1024), makeFile('b.jpg', 'image/jpeg', 1024)];
    const result = validateNewAttachments(existingSizes, newFiles);
    expect(result.accepted).toHaveLength(1);
    expect(result.accepted[0]).toBe(newFiles[0]); // earliest-selected wins
    expect(result.error).toContain(`up to ${MAX_ATTACHMENTS_COUNT} files`);
  });

  it('rejects new files once the combined size would exceed MAX_ATTACHMENTS_TOTAL_SIZE_MB, even though each is individually within the per-file cap', () => {
    const totalCapBytes = MAX_ATTACHMENTS_TOTAL_SIZE_MB * 1024 * 1024;
    const existingSizes = [totalCapBytes - 1024]; // 1KB of room left
    const newFile = makeFile('a.jpg', 'image/jpeg', 2048); // fits per-file cap, not the remaining room
    const result = validateNewAttachments(existingSizes, [newFile]);
    expect(result.accepted).toEqual([]);
    expect(result.error).toContain('combined limit');
  });

  it('returns no error when every file is accepted cleanly', () => {
    const result = validateNewAttachments([], [makeFile('a.jpg', 'image/jpeg', 1024)]);
    expect(result.error).toBeNull();
  });
});
