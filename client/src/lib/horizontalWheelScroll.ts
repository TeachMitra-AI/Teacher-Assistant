import type { WheelEvent } from 'react';

// Redirects a plain vertical mouse-wheel scroll (deltaY) into horizontal scroll on an element that scrolls horizontally but
// has no vertical overflow of its own. Without this, a hidden-scrollbar horizontal strip (see .topbar-nav and
// .sidebar-brand-row in index.css) looks stuck to anyone using a vertical scroll wheel — there's nothing to drag and a
// plain wheel sends only deltaY. Only kicks in once the element is actually overflowing, and only while the vertical
// component of the gesture dominates, so trackpad horizontal swipes (which already send deltaX) pass through untouched.
export function redirectVerticalWheelToHorizontalScroll(e: WheelEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (el.scrollWidth <= el.clientWidth) return;
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
  el.scrollLeft += e.deltaY;
  e.preventDefault();
}
