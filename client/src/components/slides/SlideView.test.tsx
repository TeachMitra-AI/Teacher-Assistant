// SlideView draws every layout from model/teacher text, so the point is: each layout shows its fields, answers stay hidden
// until revealed, and text is escaped (no HTML from a slide ever becomes markup).
import { describe, expect, test } from 'vitest';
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
    expect(await screen.findByText('Sugar is made.')).toBeInTheDocument();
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
