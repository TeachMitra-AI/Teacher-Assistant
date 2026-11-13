// The tray feeds the shared viewer from both callers: the Composer (preview variant) and a sent message (chips variant).
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AttachmentTray, { type AttachmentTrayItem } from './AttachmentTray';

const item = (id: string, over: Partial<AttachmentTrayItem> = {}): AttachmentTrayItem => ({
  id, name: `${id}.png`, kind: 'image', previewUrl: `blob:${id}`, ...over,
});
const open = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Preview ${name}` }));
const viewerImg = () => document.querySelector('.attachment-modal-img') as HTMLImageElement | null;

describe('AttachmentTray viewer', () => {
  test('preview variant: clicking a thumbnail opens the viewer on that file and steps through the others', () => {
    render(<AttachmentTray attachments={[item('a'), item('b'), item('c')]} variant="preview" onRemove={vi.fn()} />);
    open('b.png');
    expect(viewerImg()).toHaveAttribute('src', 'blob:b');
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(viewerImg()).toHaveAttribute('src', 'blob:c');
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(viewerImg()).toBeNull();
  });

  test('files with no preview URL are skipped in the viewer and are not clickable', () => {
    render(<AttachmentTray attachments={[item('a'), item('h', { previewUrl: null }), item('c')]} variant="preview" />);
    expect(screen.queryByRole('button', { name: 'Preview h.png' })).not.toBeInTheDocument();
    open('a.png');
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(viewerImg()).toHaveAttribute('src', 'blob:c');
  });

  test('chips variant (a sent message) opens the viewer when the file still has a URL', () => {
    render(<AttachmentTray attachments={[item('a'), item('b')]} />);
    open('b.png');
    expect(viewerImg()).toHaveAttribute('src', 'blob:b');
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });

  test('chips variant with no URL renders as before: name and icon, no button, no picture', () => {
    const { container } = render(<AttachmentTray attachments={[item('a', { previewUrl: undefined }), item('b', { previewUrl: undefined, kind: 'pdf', name: 'b.pdf' })]} />);
    expect(screen.getByText('a.png')).toBeInTheDocument();
    expect(screen.getByText('b.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  test('removing the open file closes the viewer; removing another file keeps the same one open', () => {
    const { rerender } = render(<AttachmentTray attachments={[item('a'), item('b'), item('c')]} variant="preview" onRemove={vi.fn()} />);
    open('b.png');
    rerender(<AttachmentTray attachments={[item('b'), item('c')]} variant="preview" onRemove={vi.fn()} />);
    expect(viewerImg()).toHaveAttribute('src', 'blob:b');
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    rerender(<AttachmentTray attachments={[item('c')]} variant="preview" onRemove={vi.fn()} />);
    expect(viewerImg()).toBeNull();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('the remove button on a thumbnail still removes without opening the viewer', () => {
    const onRemove = vi.fn();
    render(<AttachmentTray attachments={[item('a')]} variant="preview" onRemove={onRemove} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.png' }));
    expect(onRemove).toHaveBeenCalledWith('a');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
