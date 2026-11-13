// SlideView draws every layout from model/teacher text, so the point is: each layout shows its fields, answers stay hidden
// until revealed, and text is escaped (no HTML from a slide ever becomes markup).
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SlideView from './SlideView';
import type { Slide } from '../../lib/slides';

const draw = (slide: Slide, props: Partial<Parameters<typeof SlideView>[0]> = {}) =>
  render(<SlideView slide={slide} theme="classic_cream" label="Slide 1 of 6" {...props} />);

describe('SlideView', () => {
  test('a title slide shows its title and line, as a labelled region in its theme', () => {
    const { container } = draw({ id: 's_01', layout: 'title', title: 'Photosynthesis', body: 'How plants make food' });
    expect(screen.getByRole('region', { name: 'Slide 1 of 6' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Photosynthesis' })).toBeInTheDocument();
    expect(screen.getByText('How plants make food')).toBeInTheDocument();
    expect(container.querySelector('.slide-theme-classic_cream.slide-layout-title')).not.toBeNull();
  });

  // R16: a slide is drawn inside a page that has its own h1, so slide headings are h2 (title layout) and h3 (the rest).
  test('slide headings never use h1: h2 on a title slide, h3 elsewhere', () => {
    const { container, unmount } = draw({ id: 's_01', layout: 'title', title: 'Photosynthesis' });
    expect(container.querySelector('h1')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Photosynthesis', level: 2 })).toBeInTheDocument();
    unmount();
    const layouts: Slide[] = [
      { id: 'a', layout: 'objectives', title: 'Objectives', bullets: ['x'] },
      { id: 'b', layout: 'explain', title: 'Explain', bullets: ['x'] },
      { id: 'c', layout: 'worked_example', title: 'Example', body: 'x' },
      { id: 'd', layout: 'question', title: 'Question', question: { type: 'short_answer', prompt: 'p', answer: 'a' } },
      { id: 'e', layout: 'activity', title: 'Activity', body: 'x' },
      { id: 'f', layout: 'summary', title: 'Summary', bullets: ['x'] },
    ];
    for (const slide of layouts) {
      const view = draw(slide);
      expect(view.container.querySelector('h1')).toBeNull();
      expect(screen.getByRole('heading', { name: slide.title, level: 3 })).toBeInTheDocument();
      view.unmount();
    }
  });

  test('bullet layouts list their points; a worked example numbers its steps', () => {
    draw({ id: 's_02', layout: 'explain', title: 'Inputs', body: 'Plants need three things.', bullets: ['Sunlight', 'Water'] });
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Sunlight', 'Water']);
    expect(screen.getByText('Plants need three things.')).toBeInTheDocument();
  });

  test('a worked example uses an ordered list', () => {
    const { container } = draw({ id: 's_03', layout: 'worked_example', title: 'Add', body: '2 + 3', bullets: ['Count 2', 'Count 3 more'] });
    expect(container.querySelector('ol.slide-bullets')).not.toBeNull();
  });

  test('a question shows its options with letters and hides the answer until revealed', () => {
    const slide: Slide = {
      id: 's_04', layout: 'question', title: 'Quick check', reveal: true,
      question: { type: 'mcq', prompt: 'Which gas?', options: ['Oxygen', 'Carbon dioxide'], answer: 'Carbon dioxide' },
    };
    const { rerender } = draw(slide);
    expect(screen.getByText('Which gas?')).toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.queryByText('Answer:')).not.toBeInTheDocument();
    rerender(<SlideView slide={slide} theme="classic_cream" revealed />);
    expect(screen.getByText('Answer:')).toBeInTheDocument();
  });

  test('a thumbnail is hidden from screen readers and never shows an answer', () => {
    const slide: Slide = {
      id: 's_04', layout: 'question', title: 'Check', question: { type: 'true_false', prompt: 'Light?', answer: 'True' },
    };
    const { container } = draw(slide, { thumbnail: true, revealed: true });
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(container.textContent).not.toContain('Answer:');
  });

  test('a diagram slide draws its diagram with the existing Learning Representation view', async () => {
    draw({
      id: 's_05', layout: 'explain_diagram', title: 'Steps', bullets: ['Light first'],
      diagram: {
        type: 'process_diagram',
        data: { steps: [{ label: 'Light', description: 'Light falls.' }, { label: 'Sugar', description: 'Sugar is made.' }] },
      },
    });
    // The diagram view is a lazy chunk; under a full parallel suite its import can exceed findBy's 1 s default.
    expect(await screen.findByText('Sugar is made.', undefined, { timeout: 5000 })).toBeInTheDocument();
  });

  // Browser testing found long slides silently cut off at the bottom; the text now shrinks to fit, down to a floor.
  test('text that overflows the canvas shrinks step by step, but never below the 28px floor', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('slide') ? 2000 : 0; // always too tall
    });
    const { container } = draw({ id: 's_09', layout: 'explain', title: 'Long', bullets: ['x'.repeat(120)] });
    const fit = Number(container.querySelector('.slide')?.getAttribute('data-text-fit'));
    expect(fit).toBeCloseTo(28 / 44, 3);
    spy.mockRestore();
  });

  test('text that fits keeps its full size', () => {
    const { container } = draw({ id: 's_10', layout: 'explain', title: 'Short', bullets: ['Sun'] });
    expect(container.querySelector('.slide')?.getAttribute('data-text-fit')).toBe('1');
  });

  // S5b-2: print lays the canvas out with `zoom: var(--slide-scale)`, so the scale must reach CSS, while the screen keeps
  // its transform unchanged.
  test('exposes its scale as --slide-scale and keeps the on-screen transform', () => {
    const { container } = draw({ id: 's_11', layout: 'explain', title: 'Short', bullets: ['Sun'] });
    const slide = container.querySelector<HTMLElement>('.slide')!;
    const transform = slide.style.transform.match(/^scale\(([\d.]+)\)$/);
    expect(transform).not.toBeNull();
    expect(slide.style.getPropertyValue('--slide-scale')).toBe(transform![1]);
  });

  test('renders maths through KaTeX', () => {
    const { container } = draw({ id: 's_06', layout: 'explain', title: 'Fractions', bullets: ['Half is $1/2$'] });
    expect(container.querySelector('.katex')).not.toBeNull();
  });

  test('slide text is escaped: HTML in a title, bullet, notes-free body or answer never becomes markup', () => {
    const payload = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    const { container, rerender } = draw({ id: 's_07', layout: 'explain', title: payload, body: payload, bullets: [payload] });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<img src=x');

    rerender(
      <SlideView
        slide={{ id: 's_08', layout: 'question', title: 'Q', question: { type: 'short_answer', prompt: payload, answer: payload } }}
        theme="dark_blue"
        revealed
      />
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });
});
