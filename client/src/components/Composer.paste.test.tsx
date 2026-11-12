// Pasting a screenshot into the chat box stages it like the "+" picker does; text pastes are left alone.
import { createRef } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';

const flags = vi.hoisted(() => ({ attachmentsEnabled: true }));
vi.mock('../config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config')>();
  return {
    ...actual,
    get ATTACHMENTS_ENABLED() {
      return flags.attachmentsEnabled;
    },
  };
});
vi.mock('../hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));

import Composer from './Composer';

const png = () => new File([new Uint8Array(8)], 'image.png', { type: 'image/png' });
const pdf = () => new File([new Uint8Array(8)], 'a.pdf', { type: 'application/pdf' });

function setup(loading = false) {
  const add = vi.fn();
  const attachments = { attachments: [], error: null, add, remove: vi.fn(), clear: vi.fn() };
  render(
    <Composer
      value=""
      onChange={vi.fn()}
      onSubmit={vi.fn()}
      loading={loading}
      canStop={false}
      onStop={vi.fn()}
      voice={{ supported: false } as never}
      attachments={attachments as never}
      textareaRef={createRef<HTMLTextAreaElement>()}
      classroomMode={false}
      onClassroomModeChange={vi.fn()}
    />
  );
  return { add, box: screen.getByLabelText('Your question') };
}

// fireEvent returns false when the event was default-prevented.
function paste(box: HTMLElement, files: File[], text = '') {
  const event = createEvent.paste(box, {
    clipboardData: { files, getData: (t: string) => (t === 'text/plain' ? text : '') },
  });
  fireEvent(box, event);
  return event.defaultPrevented;
}

describe('Composer paste', () => {
  beforeEach(() => {
    flags.attachmentsEnabled = true;
  });

  test('an image-only clipboard is staged through attachments.add and the default paste is prevented', () => {
    const { add, box } = setup();
    const file = png();
    expect(paste(box, [file])).toBe(true);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith([file]);
  });

  test('several images in one paste go to a single add call', () => {
    const { add, box } = setup();
    const files = [png(), png()];
    expect(paste(box, files)).toBe(true);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith(files);
  });

  test('a text-only clipboard is left to the browser', () => {
    const { add, box } = setup();
    expect(paste(box, [], 'hello')).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  test('a mixed text + image clipboard (Word, web page) still pastes as text', () => {
    const { add, box } = setup();
    expect(paste(box, [png()], 'copied text')).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  test('a non-image file is ignored', () => {
    const { add, box } = setup();
    expect(paste(box, [pdf()])).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  test('does nothing when attachments are disabled', () => {
    flags.attachmentsEnabled = false;
    const { add, box } = setup();
    expect(paste(box, [png()])).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  test('does nothing while a request is loading', () => {
    const { add, box } = setup(true);
    expect(paste(box, [png()])).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });
});
