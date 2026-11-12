import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAttachments } from './useAttachments';

function makeFile(name: string, type: string): File {
  return new File([new Uint8Array(1024)], name, { type });
}

describe('useAttachments — HEIC/HEIF previews', () => {
  let createObjectURL: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    createObjectURL = vi.fn(() => 'blob:preview');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stages a HEIC/HEIF photo (even one with no browser type) as an image with no preview URL, so the tray shows the icon', () => {
    const { result } = renderHook(() => useAttachments());
    act(() => {
      result.current.add([makeFile('IMG_1.heic', 'image/heic'), makeFile('IMG_2.HEIF', '')]);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.attachments.map((a) => [a.kind, a.previewUrl])).toEqual([
      ['image', null],
      ['image', null],
    ]);
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('still creates an object-URL preview for JPEG and PDF', () => {
    const { result } = renderHook(() => useAttachments());
    act(() => {
      result.current.add([makeFile('a.jpg', 'image/jpeg'), makeFile('b.pdf', 'application/pdf')]);
    });
    expect(result.current.attachments.map((a) => a.previewUrl)).toEqual(['blob:preview', 'blob:preview']);
  });

  it('accepts pasted screenshots (image.png) and rejects a sixth file with the existing limit message', () => {
    const { result } = renderHook(() => useAttachments());
    act(() => {
      result.current.add(Array.from({ length: 5 }, () => makeFile('image.png', 'image/png')));
    });
    expect(result.current.error).toBeNull();
    expect(result.current.attachments).toHaveLength(5);
    act(() => {
      result.current.add([makeFile('image.png', 'image/png')]);
    });
    expect(result.current.attachments).toHaveLength(5);
    expect(result.current.error).toMatch(/Only up to 5 files/);
  });
});
