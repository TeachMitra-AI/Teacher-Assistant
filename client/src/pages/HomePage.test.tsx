import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HomePage from './HomePage';

// jsdom has no matchMedia; usePreferences reads it for the initial theme.
beforeEach(() => {
  window.matchMedia =
    window.matchMedia ||
    ((() => ({
      matches: false,
      media: '',
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia);
});

afterEach(() => {
  // Unmount first so useJsonLd/useDocumentMeta tidy <head> themselves; then wipe whatever a test put there.
  cleanup();
  document.head.innerHTML = '';
});

function renderFaq() {
  const { container } = render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );
  const section = container.querySelector<HTMLElement>('#faq')!;
  // A button group, not a navigation landmark: the buttons switch which questions are shown rather than navigate.
  expect(within(section).queryByRole('navigation')).toBeNull();
  return { section, nav: within(section).getByRole('group', { name: 'FAQ categories' }) };
}

describe('HomePage FAQ', () => {
  test('lists the four categories with the first one active', () => {
    const { nav } = renderFaq();
    const buttons = within(nav).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Getting Started',
      'Features & Teaching Tools',
      'Languages & Classroom Support',
      'Privacy & Accuracy',
    ]);
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
  });

  test('selecting a category shows only its questions, and every answer stays in the DOM', () => {
    const { section, nav } = renderFaq();
    expect(within(section).getByText('What is SarasTech?')).toBeVisible();
    expect(within(section).getByText('Which languages does it support?')).not.toBeVisible();

    fireEvent.click(within(nav).getByRole('button', { name: 'Languages & Classroom Support' }));

    expect(within(nav).getByRole('button', { name: 'Languages & Classroom Support' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(nav).getByRole('button', { name: 'Getting Started' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(section).getByText('Which languages does it support?')).toBeVisible();
    expect(within(section).getByText('What is SarasTech?')).not.toBeVisible();
    // Hidden panels are still rendered, so their text is present for indexing.
    expect(within(section).getByText('Can the AI make mistakes?')).toBeInTheDocument();
  });

  test('FAQPage JSON-LD lists every question across all categories', () => {
    const { section } = renderFaq();
    const rendered = [...section.querySelectorAll('.home-faq-question span')].map((s) => s.textContent);
    expect(rendered).toHaveLength(12);

    const graphs = [...document.head.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent!));
    const nodes = graphs.flatMap((g) => g['@graph'] ?? [g]);
    const faqPage = nodes.find((n) => n['@type'] === 'FAQPage');
    expect(faqPage.mainEntity.map((q: { name: string }) => q.name)).toEqual(rendered);
  });

  test('each panel is its own exclusive accordion', () => {
    const { section } = renderFaq();
    const names = [...section.querySelectorAll('details')].map((d) => d.getAttribute('name'));
    expect(new Set(names)).toEqual(
      new Set(['home-faq-getting-started', 'home-faq-features', 'home-faq-languages', 'home-faq-privacy']),
    );
  });
});

function renderHome() {
  return render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );
}

describe('HomePage mobile menu', () => {
  test('Escape closes the menu and returns focus to its toggle', () => {
    const { getByRole, queryByRole } = renderHome();
    const toggle = getByRole('button', { name: 'Open menu' });
    fireEvent.click(toggle);
    expect(getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');
    expect(getByRole('navigation', { name: 'Mobile' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(queryByRole('navigation', { name: 'Mobile' })).toBeNull();
    const closed = getByRole('button', { name: 'Open menu' });
    expect(closed).toHaveAttribute('aria-expanded', 'false');
    expect(closed).toHaveFocus();
  });

  test('while open the menu is sized to the space left under the header, and the size is released on close', () => {
    const { getByRole } = renderHome();
    fireEvent.click(getByRole('button', { name: 'Open menu' }));
    const menu = getByRole('navigation', { name: 'Mobile' });
    expect(menu.style.maxHeight).toMatch(/^\d+(\.\d+)?px$/);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.style.maxHeight).toBe('');
  });
});

describe('HomePage scroll reveal', () => {
  const original = globalThis.IntersectionObserver;
  afterEach(() => {
    globalThis.IntersectionObserver = original;
    vi.restoreAllMocks();
  });

  test('without IntersectionObserver nothing is hidden', () => {
    // @ts-expect-error jsdom has none; make the absence explicit.
    delete globalThis.IntersectionObserver;
    const { container } = renderHome();
    expect(container.querySelector('.home-page')).not.toHaveClass('home-reveal-ready');
  });

  test('blocks reveal once they intersect, and the page opts in only when it can reveal them', () => {
    let notify: (entries: Partial<IntersectionObserverEntry>[]) => void = () => {};
    class FakeObserver {
      // HomeTour builds observers too; only the page's reveal observer (the one with the bottom rootMargin) is under test.
      constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void, options?: IntersectionObserverInit) {
        if (options?.rootMargin === '0px 0px -8% 0px') notify = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver;
    // jsdom lays nothing out (every rect is 0), so the first pass marks every block as already in view; push one below the fold.
    const below = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const top = this.id === 'features' || this.classList.contains('home-faq-list') ? 5000 : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON() {} };
    });

    const { container, unmount } = renderHome();
    expect(container.querySelector('.home-page')).toHaveClass('home-reveal-ready');
    const faqList = container.querySelector<HTMLElement>('.home-faq-list')!;
    const whyCopy = container.querySelector<HTMLElement>('.home-why-copy')!;
    expect(faqList).not.toHaveClass('is-revealed');
    // Already in view at load: shown without the fade, so it doesn't blink out and back in.
    expect(whyCopy).toHaveClass('is-revealed');
    expect(whyCopy).not.toHaveClass('is-revealing');

    // Revealed by the observer: marked revealed and given the one-shot fade.
    notify([{ target: faqList, isIntersecting: true }]);
    expect(faqList).toHaveClass('is-revealed', 'is-revealing');

    unmount();
    expect(faqList).not.toHaveClass('is-revealed');
    expect(faqList).not.toHaveClass('is-revealing');
    below.mockRestore();
  });
});

describe('HomePage Seed Fund announcement', () => {
  beforeEach(() => sessionStorage.clear());

  test('shows the approved message above the header and links it to the recognition section', () => {
    const { getByRole, container } = renderHome();
    const bar = getByRole('region', { name: 'Announcement' });
    expect(bar).toHaveTextContent('Got Seed Fund from Bihar Startup!');
    expect(bar.querySelector('a')).toHaveAttribute('href', '#seed-fund');
    expect(container.querySelector('#seed-fund')).not.toBeNull();
    expect(bar.nextElementSibling).toBe(container.querySelector('.home-header-bar'));
  });

  test('shows the recognition once, before the FAQ, in place of the Android card', () => {
    const { getByRole, container } = renderHome();
    const section = getByRole('region', { name: 'Proudly supported by Bihar Startup' });
    expect(section.id).toBe('seed-fund');
    expect(section.textContent).toContain('SarasTech has received Seed Fund support from Bihar Startup');
    expect(section.textContent).not.toMatch(/government|award|grant|equity|partner/i);
    expect(section.nextElementSibling).toBe(container.querySelector('#faq'));
    expect(container.querySelector('#android')).toBeNull();
    expect(container.querySelector('main')?.firstElementChild).toBe(container.querySelector('.home-hero'));
  });

  test('keeps the Android question in the FAQ', () => {
    const { container } = renderHome();
    expect(container.querySelector('#faq')?.textContent).toContain('Is there a SarasTech Android app?');
  });
});

describe('HomePage schools section', () => {
  test('keeps the demo booking link and offers registration beside it', () => {
    const { container } = renderHome();
    const section = within(container.querySelector('#schools') as HTMLElement);
    expect(section.getByRole('link', { name: 'Schedule a Call' })).toHaveAttribute('href', '/schedule-demo');
    expect(section.getByRole('button', { name: 'Register Now' })).toBeInTheDocument();
  });
});

describe('HomePage hero product preview', () => {
  test('keeps the headline, supporting copy, badge and both CTAs', () => {
    const { container } = renderHome();
    const hero = container.querySelector('.home-hero') as HTMLElement;
    const h = within(hero);
    expect(h.getByRole('heading', { level: 1 }).textContent).toBe('Your AI teaching assistant for everyday classrooms');
    expect(hero.textContent).toContain('Ask a question and get a classroom-ready lesson plan, worksheet or quiz, in English or your regional language.');
    expect(hero.textContent).toContain('Made for teachers');
    expect(h.getByRole('button', { name: /Register/ })).toBeInTheDocument();
    expect(h.getByRole('link', { name: /Watch the 30-sec tour/ })).toHaveAttribute('href', '#see-it-in-action');
  });

  test('the Recent list includes a Hindi exchange that is marked as Hindi and carries class and subject tags', () => {
    const { container } = renderHome();
    const hero = container.querySelector('.home-hero') as HTMLElement;
    const hindi = Array.from(hero.querySelectorAll<HTMLButtonElement>('.home-hero-visual-sidebar-item')).find((b) =>
      b.textContent?.includes('जल चक्र'),
    );
    expect(hindi).toBeDefined();
    fireEvent.click(hindi as HTMLButtonElement);
    const replies = hero.querySelectorAll('.home-hero-visual-msg--ai');
    expect(replies).toHaveLength(1);
    expect(replies[0]).toHaveAttribute('lang', 'hi');
    expect(Array.from(hero.querySelectorAll('.home-hero-visual-chip')).map((c) => c.textContent)).toEqual(['Class 3-5', 'Science']);
  });

  test('the phone switcher offers every exchange and changes the conversation shown', () => {
    const { container } = renderHome();
    const hero = container.querySelector('.home-hero') as HTMLElement;
    const tabs = Array.from(hero.querySelectorAll<HTMLButtonElement>('.home-hero-visual-tab'));
    expect(tabs.map((t) => t.textContent)).toEqual(['Science', 'Worksheet', 'Activity', 'हिन्दी']);
    expect(tabs[0]).toHaveAttribute('aria-current', 'true');
    fireEvent.click(tabs[1]);
    expect(tabs[1]).toHaveAttribute('aria-current', 'true');
    expect(tabs[0]).not.toHaveAttribute('aria-current');
    expect(hero.querySelector('.home-hero-visual-msg--user')?.textContent).toContain('fractions');
  });
});
