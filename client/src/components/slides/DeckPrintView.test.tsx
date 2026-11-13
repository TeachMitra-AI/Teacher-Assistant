// Slice 5b: the print / Save as PDF sheet. A deck with a diagram waits for the lazy diagram chunk (and the chart's
// draw-in) before printing, so the page never prints an empty diagram box; unmounting first prints nothing.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import DeckPrintView from './DeckPrintView';
import type { SlideDeck } from '../../lib/slides';

const PRINTING_CLASS = 'slides-printing';

const deck = (withDiagram: boolean): SlideDeck => ({
  version: 1,
  theme: 'high_contrast',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
  slides: [
    { id: 's_01', layout: 'title', title: 'Photosynthesis' },
    withDiagram
      ? {
        id: 's_02', layout: 'explain_diagram', title: 'Steps', bullets: ['Light first'],
        diagram: {
          type: 'process_diagram',
          data: { steps: [{ label: 'Light', description: 'Light falls.' }, { label: 'Sugar', description: 'Sugar is made.' }] },
        },
      } as SlideDeck['slides'][number]
      : { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
  ],
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.classList.remove(PRINTING_CLASS);
});

describe('DeckPrintView', () => {
  test('a deck without diagrams prints at once: one page per slide, portalled to <body>', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<DeckPrintView deck={deck(false)} title="Plants deck" />);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const sheet = screen.getByTestId('slides-print');
    expect(sheet.parentElement).toBe(document.body);
    expect(sheet.querySelectorAll('.slides-print-page')).toHaveLength(2);
    expect(document.body).toHaveClass(PRINTING_CLASS);
    window.dispatchEvent(new Event('afterprint'));
    expect(document.body).not.toHaveClass(PRINTING_CLASS);
  });

  test('a diagram deck prints only once the diagram is drawn', async () => {
    let drawnAtPrint = false;
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      const sheet = screen.getByTestId('slides-print');
      drawnAtPrint = !sheet.querySelector('.slide-diagram-loading') && (sheet.textContent ?? '').includes('Sugar is made.');
    });
    render(<DeckPrintView deck={deck(true)} title="Plants deck" />);
    expect(print).not.toHaveBeenCalled();
    // Includes the lazy chunk's import and the chart settle wait.
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(drawnAtPrint).toBe(true);
  }, 10000);

  test('unmounting before the print starts prints nothing and leaves no print class', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { unmount } = render(<DeckPrintView deck={deck(true)} title="Plants deck" />);
    unmount();
    await new Promise((r) => setTimeout(r, 50));
    expect(print).not.toHaveBeenCalled();
    expect(document.body).not.toHaveClass(PRINTING_CLASS);
  });
});

// S5b-2: every theme prints the whole slide. jsdom has no print layout, so this pins what the print CSS relies on (one
// page per slide, the theme class, the --slide-scale that `zoom` reads, and the content that went missing on paper);
// the PDF itself is checked by hand (README P3).
describe('DeckPrintView — each theme', () => {
  const themedDeck = (theme: SlideDeck['theme']): SlideDeck => ({
    version: 1,
    theme,
    aspect: '16:9',
    meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
    slides: [
      { id: 's_01', layout: 'title', title: 'Photosynthesis', body: 'Class 7 Science' },
      { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight', 'Water'] },
      {
        id: 's_03', layout: 'question', title: 'Check',
        question: { type: 'mcq', prompt: 'What do leaves need?', options: ['Sunlight', 'Sand'], answer: 'Sunlight and water' },
      },
    ],
  });

  test.each(['classic_cream', 'dark_blue', 'high_contrast'] as const)('%s: one scaled page per slide, subtitle and answer included', async (theme) => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<DeckPrintView deck={themedDeck(theme)} title="Plants deck" />);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));

    const sheet = screen.getByTestId('slides-print');
    expect(sheet.querySelectorAll('.slides-print-page')).toHaveLength(3);
    const slides = [...sheet.querySelectorAll<HTMLElement>('.slide')];
    expect(slides).toHaveLength(3);
    for (const slide of slides) {
      expect(slide).toHaveClass(`slide-theme-${theme}`);
      expect(Number(slide.style.getPropertyValue('--slide-scale'))).toBeGreaterThan(0);
    }
    expect(sheet.textContent).toContain('Class 7 Science');
    expect(sheet.textContent).toContain('Sunlight and water');
  });
});
