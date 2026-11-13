// The shared full-size viewer: stepping through files (buttons, keys, swipe), and the dialog behaviour that must not regress.
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AttachmentPreviewModal from './AttachmentPreviewModal';
import type { AttachmentTrayItem } from './AttachmentTray';

const item = (id: string, over: Partial<AttachmentTrayItem> = {}): AttachmentTrayItem => ({
  id, name: `${id}.png`, kind: 'image', previewUrl: `blob:${id}`, ...over,
});
const THREE = [item('a'), item('b'), item('c')];

// Holds the index like AttachmentTray does, with an opener button so focus restore can be checked.
function Harness({ items = THREE, start = 0, onClose = vi.fn() }: { items?: AttachmentTrayItem[]; start?: number; onClose?: () => void }) {
  const [open, setOpen] = useState(true);
  const [index, setIndex] = useState(start);
  return (
    <>
      <button type="button">opener</button>
      {open && (
        <AttachmentPreviewModal
          items={items}
          index={index}
          onNavigate={setIndex}
          onClose={() => { onClose(); setOpen(false); }}
        />
      )}
    </>
  );
}

const shown = () => screen.getByRole('img') as HTMLImageElement;
const body = () => document.querySelector('.attachment-modal-body') as HTMLElement;
const touch = (x: number, y: number) => ({ clientX: x, clientY: y });

describe('AttachmentPreviewModal', () => {
  test('opens on the given file with an "n of N" counter', () => {
    render(<Harness start={1} />);
    expect(shown()).toHaveAttribute('src', 'blob:b');
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'b.png' })).toBeInTheDocument();
  });

  test('Next and Previous step through the files, and stop at the ends', () => {
    render(<Harness />);
    const prev = screen.getByRole('button', { name: 'Previous image' });
    const next = screen.getByRole('button', { name: 'Next image' });
    expect(prev).toBeDisabled();
    fireEvent.click(next);
    expect(shown()).toHaveAttribute('src', 'blob:b');
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    fireEvent.click(next);
    expect(shown()).toHaveAttribute('src', 'blob:c');
    expect(next).toBeDisabled();
    fireEvent.click(prev);
    expect(shown()).toHaveAttribute('src', 'blob:b');
  });

  test('Left and Right keys step through the files', () => {
    render(<Harness start={1} />);
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(shown()).toHaveAttribute('src', 'blob:c');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(shown()).toHaveAttribute('src', 'blob:c');
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(shown()).toHaveAttribute('src', 'blob:a');
  });

  test('arrow keys are left alone with Alt/Ctrl/Meta held and inside a text field', () => {
    render(<Harness start={1} />);
    fireEvent.keyDown(document, { key: 'ArrowRight', altKey: true });
    fireEvent.keyDown(document, { key: 'ArrowRight', ctrlKey: true });
    fireEvent.keyDown(document, { key: 'ArrowRight', metaKey: true });
    const field = document.createElement('input');
    document.body.appendChild(field);
    fireEvent.keyDown(field, { key: 'ArrowRight' });
    field.remove();
    expect(shown()).toHaveAttribute('src', 'blob:b');
  });

  test('Escape and a click on the backdrop close it; a click inside does not', () => {
    const onClose = vi.fn();
    const { unmount } = render(<Harness onClose={onClose} />);
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    const onClose2 = vi.fn();
    render(<Harness onClose={onClose2} />);
    fireEvent.click(document.querySelector('.attachment-modal-backdrop') as HTMLElement);
    expect(onClose2).toHaveBeenCalledTimes(1);
  });

  test('a single file shows no arrows and no counter', () => {
    render(<Harness items={[item('a')]} />);
    expect(shown()).toHaveAttribute('src', 'blob:a');
    expect(screen.queryByRole('button', { name: 'Previous image' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next image' })).not.toBeInTheDocument();
    expect(screen.queryByText(/ of /)).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(shown()).toHaveAttribute('src', 'blob:a');
  });

  test('a sideways swipe steps; a short, mostly vertical or two-finger touch does not', () => {
    render(<Harness start={1} />);
    fireEvent.touchStart(body(), { touches: [touch(200, 100)] });
    fireEvent.touchEnd(body(), { changedTouches: [touch(100, 105)] });
    expect(shown()).toHaveAttribute('src', 'blob:c');

    fireEvent.touchStart(body(), { touches: [touch(100, 100)] });
    fireEvent.touchEnd(body(), { changedTouches: [touch(200, 100)] });
    expect(shown()).toHaveAttribute('src', 'blob:b');

    fireEvent.touchStart(body(), { touches: [touch(100, 100)] });
    fireEvent.touchEnd(body(), { changedTouches: [touch(130, 100)] });
    fireEvent.touchStart(body(), { touches: [touch(100, 100)] });
    fireEvent.touchEnd(body(), { changedTouches: [touch(180, 200)] });
    fireEvent.touchStart(body(), { touches: [touch(100, 100), touch(300, 100)] });
    fireEvent.touchEnd(body(), { changedTouches: [touch(300, 100)] });
    expect(shown()).toHaveAttribute('src', 'blob:b');
  });

  test('focus returns to the button that opened it when it closes', () => {
    function Opener() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>opener</button>
          {open && <AttachmentPreviewModal items={THREE} index={0} onNavigate={vi.fn()} onClose={() => setOpen(false)} />}
        </>
      );
    }
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'opener' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('button', { name: 'Close preview' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  test('focus lands on Close at open and moves off a button that becomes disabled', () => {
    render(<Harness items={[item('a'), item('b')]} />);
    expect(screen.getByRole('button', { name: 'Close preview' })).toHaveFocus();
    const next = screen.getByRole('button', { name: 'Next image' });
    next.focus();
    fireEvent.click(next);
    expect(next).toBeDisabled();
    expect(document.body).not.toHaveFocus();
    expect(document.activeElement).not.toBe(next);
  });

  test('a new onClose function on re-render does not pull focus back to Close or re-run the scroll lock', () => {
    const items = [item('a'), item('b')];
    const { rerender } = render(<AttachmentPreviewModal items={items} index={0} onNavigate={vi.fn()} onClose={vi.fn()} />);
    const next = screen.getByRole('button', { name: 'Next image' });
    next.focus();
    rerender(<AttachmentPreviewModal items={items} index={0} onNavigate={vi.fn()} onClose={vi.fn()} />);
    expect(next).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
  });

  test('locks page scroll while open and restores it on close', () => {
    document.body.style.overflow = 'scroll';
    const { unmount } = render(<Harness />);
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('scroll');
    document.body.style.overflow = '';
  });

  test('a PDF still renders in the browser viewer, and a file with no URL says it cannot be previewed', () => {
    const { unmount } = render(<Harness items={[item('p', { kind: 'pdf', name: 'p.pdf' })]} />);
    expect(document.querySelector('iframe')).toHaveAttribute('src', 'blob:p');
    unmount();
    render(<Harness items={[item('h', { previewUrl: null })]} />);
    expect(screen.getByText('This file can’t be previewed.')).toBeInTheDocument();
  });

  test('a file name is shown as text, not parsed as HTML', () => {
    render(<Harness items={[item('x', { name: '<img src=x onerror=alert(1)>.png' })]} />);
    expect(screen.getAllByText('<img src=x onerror=alert(1)>.png').length).toBeGreaterThan(0);
    expect(document.querySelector('img[onerror]')).toBeNull();
  });
});
