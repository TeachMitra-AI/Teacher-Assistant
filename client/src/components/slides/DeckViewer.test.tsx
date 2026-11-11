// DeckViewer: moving through a deck by buttons, keys and thumbnails, revealing answers, and speaker notes.
import { describe, expect, test } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DeckViewer from './DeckViewer';
import type { SlideDeck } from '../../lib/slides';

const DECK: SlideDeck = {
  version: 1,
  theme: 'classic_cream',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
  slides: [
    { id: 's_01', layout: 'title', title: 'Photosynthesis', notes: 'Ask who has seen a leaf.' },
    { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
    { id: 's_03', layout: 'question', title: 'Check', reveal: true, question: { type: 'true_false', prompt: 'Light?', answer: 'True' } },
  ],
};

const currentSlide = () => screen.getByRole('region', { name: /^Slide \d of 3$/ });

describe('DeckViewer', () => {
  test('starts on slide 1 with its notes, and Previous disabled', () => {
    render(<DeckViewer deck={DECK} />);
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 3');
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    expect(screen.getByText('Ask who has seen a leaf.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous slide' })).toBeDisabled();
  });

  test('Next and Previous move one slide; Next is disabled on the last', async () => {
    render(<DeckViewer deck={DECK} />);
    await userEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 3');
    expect(screen.queryByText('Ask who has seen a leaf.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(screen.getByRole('button', { name: 'Next slide' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Previous slide' }));
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 3');
  });

  test('arrow, Page and Home/End keys move through the deck (clicker keys)', () => {
    render(<DeckViewer deck={DECK} />);
    const viewer = screen.getByLabelText('Slide deck viewer');
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 3');
    fireEvent.keyDown(viewer, { key: 'PageDown' });
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 3');
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 3');
    fireEvent.keyDown(viewer, { key: 'Home' });
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 3');
    fireEvent.keyDown(viewer, { key: 'End' });
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 3');
    fireEvent.keyDown(viewer, { key: 'ArrowLeft' });
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 3');
  });

  test('a question slide offers Show answer, which toggles the answer', async () => {
    render(<DeckViewer deck={DECK} />);
    expect(screen.queryByRole('button', { name: /show answer/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Go to slide 3: Check' }));
    const reveal = screen.getByRole('button', { name: /show answer/i });
    expect(screen.queryByText('Answer:')).not.toBeInTheDocument();
    await userEvent.click(reveal);
    expect(screen.getByText('Answer:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /hide answer/i })).toHaveAttribute('aria-pressed', 'true');
  });

  test('thumbnails jump to a slide and mark the current one', async () => {
    render(<DeckViewer deck={DECK} />);
    const thumb = screen.getByRole('button', { name: 'Go to slide 2: Inputs' });
    await userEvent.click(thumb);
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 3');
    expect(thumb).toHaveAttribute('aria-current', 'true');
  });

  test('re-rendering with an equal deck object keeps the position; a new key (new deck) starts at slide 1', async () => {
    const { rerender } = render(<DeckViewer key="gen-1" deck={DECK} />);
    await userEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    // A parent re-render that rebuilds the deck object (e.g. parseDeck on every render) must not reset the viewer.
    rerender(<DeckViewer key="gen-1" deck={{ ...DECK, slides: [...DECK.slides] }} />);
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 3');
    rerender(<DeckViewer key="gen-2" deck={{ ...DECK, slides: [...DECK.slides] }} />);
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 3');
  });
});
