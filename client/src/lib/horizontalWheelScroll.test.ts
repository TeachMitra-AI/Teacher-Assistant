import { describe, expect, test, vi } from 'vitest';
import type { WheelEvent } from 'react';
import { redirectVerticalWheelToHorizontalScroll } from './horizontalWheelScroll';

function wheelEvent(opts: { scrollWidth: number; clientWidth: number; scrollLeft?: number; deltaX?: number; deltaY?: number }) {
  const el = { scrollWidth: opts.scrollWidth, clientWidth: opts.clientWidth, scrollLeft: opts.scrollLeft ?? 0 };
  const preventDefault = vi.fn();
  const event = { currentTarget: el, deltaX: opts.deltaX ?? 0, deltaY: opts.deltaY ?? 0, preventDefault } as unknown as WheelEvent<HTMLElement>;
  return { el, event, preventDefault };
}

describe('redirectVerticalWheelToHorizontalScroll', () => {
  test('scrolls the element horizontally by the vertical delta when it overflows', () => {
    const { el, event, preventDefault } = wheelEvent({ scrollWidth: 800, clientWidth: 400, deltaY: 50 });
    redirectVerticalWheelToHorizontalScroll(event);
    expect(el.scrollLeft).toBe(50);
    expect(preventDefault).toHaveBeenCalled();
  });

  test('does nothing when the element has no horizontal overflow', () => {
    const { el, event, preventDefault } = wheelEvent({ scrollWidth: 400, clientWidth: 400, deltaY: 50 });
    redirectVerticalWheelToHorizontalScroll(event);
    expect(el.scrollLeft).toBe(0);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  test('leaves a dominant horizontal gesture (trackpad swipe) untouched', () => {
    const { el, event, preventDefault } = wheelEvent({ scrollWidth: 800, clientWidth: 400, deltaX: 50, deltaY: 10 });
    redirectVerticalWheelToHorizontalScroll(event);
    expect(el.scrollLeft).toBe(0);
    expect(preventDefault).not.toHaveBeenCalled();
  });
});
