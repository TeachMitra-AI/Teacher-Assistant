// Slide editor component: edits reach the canvas and the parent, filmstrip actions, Delete asks first, Undo, and
// teacher-typed markup is never turned into HTML (all slide text goes through SlideView's escaping).
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SlideEditor from './SlideEditor';
import { ApiError } from '../../api';
import * as slidesLib from '../../lib/slides';
import type { Slide, SlideDeck } from '../../lib/slides';

vi.mock('../../lib/slides', async (importOriginal) => ({
  ...(await importOriginal<typeof slidesLib>()),
  assistSlide: vi.fn(),
}));
const assistSlide = vi.mocked(slidesLib.assistSlide);
beforeEach(() => assistSlide.mockReset());

// A reply the test resolves (or rejects) when it chooses, so the dialog's "working" state can be observed.
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const DECK: SlideDeck = {
  version: 1,
  theme: 'classic_cream',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Plants', source: 'topic' },
  slides: [
    { id: 's_01', layout: 'title', title: 'Plants' },
    { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
    { id: 's_03', layout: 'question', title: 'Check', question: { type: 'short_answer', prompt: 'Needs?', answer: 'Light' } },
    { id: 's_04', layout: 'summary', title: 'Summary', bullets: ['Food'] },
    { id: 's_05', layout: 'summary', title: 'Recap', bullets: ['Leaves'] },
  ],
};

function setup(deck: SlideDeck = DECK) {
  const onChange = vi.fn();
  render(<SlideEditor initialDeck={deck} onChange={onChange} />);
  const last = () => onChange.mock.calls[onChange.mock.calls.length - 1][0] as SlideDeck;
  const canvas = () => screen.getByRole('region', { name: /^Slide \d+ of \d+$/ });
  return { onChange, last, canvas };
}

describe('SlideEditor', () => {
  test('editing the title updates the canvas and reports the deck', async () => {
    const { last, canvas } = setup();
    const title = screen.getByLabelText('Slide title');
    await userEvent.clear(title);
    await userEvent.type(title, 'Photosynthesis');
    expect(within(canvas()).getByRole('heading', { name: 'Photosynthesis' })).toBeInTheDocument();
    expect(last().slides[0].title).toBe('Photosynthesis');
  });

  test('selecting a slide shows its fields', async () => {
    const { canvas } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit slide 2: Inputs' }));
    expect(canvas()).toHaveAccessibleName('Slide 2 of 5');
    expect(screen.getByLabelText('Point 1')).toHaveValue('Sunlight');
  });

  test('move, duplicate and Undo', async () => {
    const { last } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Move slide 1 down' }));
    expect(last().slides.map((s) => s.id).slice(0, 2)).toEqual(['s_02', 's_01']);
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate slide 1' }));
    expect(last().slides).toHaveLength(6);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(last()).toEqual(DECK);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  test('Delete asks first; cancelling keeps the slide', async () => {
    const { last } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Delete slide 5' }));
    const dialog = screen.getByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(last().slides).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: 'Delete slide 5' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete slide' }));
    expect(last().slides).toHaveLength(4);
    // At the minimum, Delete is disabled.
    expect(screen.getByRole('button', { name: 'Delete slide 1' })).toBeDisabled();
  });

  // Browser test finding #3: the dialog's opener is removed with the slide, so focus used to fall to <body>.
  test('after a confirmed delete, focus moves to the selected slide and Ctrl+Z still undoes it', async () => {
    const { last } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit slide 5: Recap' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete slide 5' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete slide' }));
    expect(last().slides).toHaveLength(4);
    const active = document.activeElement as HTMLElement;
    expect(active).toHaveAttribute('aria-current', 'true');
    expect(active.getAttribute('aria-label')).toMatch(/^Edit slide \d: /);
    fireEvent.keyDown(active, { key: 'z', ctrlKey: true });
    expect(last().slides).toHaveLength(5);
  });

  test('switching layout changes the form; "Explanation + diagram" is not offered without a diagram', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit slide 2: Inputs' }));
    const layout = screen.getByLabelText('Layout');
    expect(within(layout).queryByRole('option', { name: 'Explanation + diagram' })).not.toBeInTheDocument();
    await userEvent.selectOptions(layout, 'question');
    expect(screen.getByLabelText('Question')).toHaveValue('');
    expect(screen.getByRole('list', { name: 'Problems on slide 2' })).toHaveTextContent('Write the question.');
  });

  test('Ctrl+Z undoes outside a text field, but not inside one (native undo stays)', async () => {
    const { last } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Move slide 1 down' }));
    fireEvent.keyDown(screen.getByLabelText('Slide title'), { key: 'z', ctrlKey: true });
    expect(last().slides[0].id).toBe('s_02');
    fireEvent.keyDown(screen.getByRole('group', { name: 'Slide editor' }), { key: 'z', ctrlKey: true });
    expect(last().slides[0].id).toBe('s_01');
  });

  // Review finding #2: the delete dialog is portalled, but React still bubbles its key events to the editor.
  test('Ctrl+Z inside the delete dialog does not undo behind it', async () => {
    const { last } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Move slide 1 down' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete slide 5' }));
    const cancel = within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' });
    fireEvent.keyDown(cancel, { key: 'z', ctrlKey: true });
    expect(last().slides[0].id).toBe('s_02');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  test('markup typed into a slide is shown as text, never as HTML', async () => {
    const { canvas } = setup();
    const title = screen.getByLabelText('Slide title');
    await userEvent.clear(title);
    fireEvent.change(title, { target: { value: '<img src=x onerror="alert(1)">Hi' } });
    expect(canvas().querySelector('img')).toBeNull();
    expect(document.querySelector('.slide-editor img')).toBeNull();
    expect(canvas()).toHaveTextContent('<img src=x onerror="alert(1)">Hi');
  });
});

// Slice 4b: per-slide AI assist with a preview the teacher Applies or Cancels. The API is mocked; the route's own
// validation, budget and limiter are covered by the server tests.
describe('SlideEditor — AI assist', () => {
  const REVISED: Slide = { id: 's_01', layout: 'title', title: 'How plants make food' };
  const dialog = () => screen.getByRole('dialog', { name: /slide 1$/ });

  test('Simplify opens the dialog at once, sends the trimmed deck, and shows current vs suggested', async () => {
    const reply = deferred<Slide>();
    assistSlide.mockReturnValueOnce(reply.promise);
    setup();
    // A Cancel after the request was sent still spends the unit (the server refunds only failures, not a Cancel).
    expect(screen.getByText('Each uses 1 of your daily slide generations, even if you cancel.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Simplify' }));

    const status = within(dialog()).getByRole('status');
    expect(status).toHaveTextContent('Simplifying slide 1…');
    const [sentDeck, slideId, action, signal] = assistSlide.mock.calls[0];
    expect(sentDeck).toEqual(DECK);
    expect([slideId, action]).toEqual(['s_01', 'simplify']);
    expect(signal).toBeInstanceOf(AbortSignal);

    await act(async () => reply.resolve(REVISED));
    // Review nit #1: the same live region now says the suggestion is ready, and focus is not moved onto Apply.
    expect(within(dialog()).getByRole('status')).toBe(status);
    expect(status).toHaveTextContent(/^Suggestion ready\.$/);
    expect(document.activeElement).not.toBe(within(dialog()).getByRole('button', { name: 'Apply' }));
    expect(within(dialog()).getByRole('region', { name: 'Current slide 1' })).toHaveTextContent('Plants');
    expect(within(dialog()).getByRole('region', { name: 'Suggested slide 1' })).toHaveTextContent('How plants make food');
    expect(within(dialog()).getByText(/Not saved until you Save/)).toBeInTheDocument();
    expect(within(dialog()).queryByText(/The diagram stays as it was/)).not.toBeInTheDocument();
  });

  test('Apply replaces the slide in one undo step; Undo brings the old one back', async () => {
    assistSlide.mockResolvedValueOnce(REVISED);
    const { last, canvas } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Apply' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(last().slides[0]).toEqual(REVISED);
    expect(within(canvas()).getByRole('heading', { name: 'How plants make food' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(last()).toEqual(DECK);
  });

  test('Cancel while working aborts the request, and a late reply is ignored', async () => {
    const reply = deferred<Slide>();
    assistSlide.mockReturnValueOnce(reply.promise);
    const { last } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Simplify' }));
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

    expect(assistSlide.mock.calls[0][3]?.aborted).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(async () => reply.resolve(REVISED));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(last()).toEqual(DECK);
  });

  // Review nit #3: leaving the page while a request runs stops it.
  test('unmounting the editor during a request aborts it', async () => {
    assistSlide.mockReturnValueOnce(new Promise(() => {}));
    const { unmount } = render(<SlideEditor initialDeck={DECK} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Simplify' }));
    expect(assistSlide.mock.calls[0][3]?.aborted).toBe(false);
    unmount();
    expect(assistSlide.mock.calls[0][3]?.aborted).toBe(true);
  });

  test('Cancel on the preview (or Escape) changes nothing', async () => {
    assistSlide.mockResolvedValue(REVISED);
    const { last } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Simplify' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(last()).toEqual(DECK);
    await userEvent.click(screen.getByRole('button', { name: 'Simplify' }));
    await screen.findByRole('region', { name: 'Suggested slide 1' });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(last()).toEqual(DECK);
  });

  test('a server error (e.g. the daily budget) is shown as worded, with nothing to apply', async () => {
    assistSlide.mockRejectedValueOnce(new ApiError("You have used up today's slide deck budget.", 429, { code: 'BUDGET_EXHAUSTED' }));
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Simplify' }));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent("You have used up today's slide deck budget.");
    expect(within(dialog()).queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('assist waits while the deck has problems: buttons disabled and no request', async () => {
    setup();
    await userEvent.clear(screen.getByLabelText('Slide title'));
    expect(screen.getByRole('button', { name: 'Simplify' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Regenerate' })).toBeDisabled();
    expect(screen.getByText('Fix the problems in your slides first.')).toBeInTheDocument();
    expect(assistSlide).not.toHaveBeenCalled();
  });

  test('R9: a diagram slide warns that its diagram is kept as it was', async () => {
    const diagramSlide: Slide = {
      id: 's_02', layout: 'explain_diagram', title: 'Steps', bullets: ['Light first'],
      diagram: { type: 'process_diagram', data: { steps: [{ label: 'Light', description: 'Light falls.' }, { label: 'Sugar', description: 'Sugar is made.' }] } } as Slide['diagram'],
    };
    const deck = { ...DECK, slides: DECK.slides.map((s) => (s.id === 's_02' ? diagramSlide : s)) };
    assistSlide.mockResolvedValueOnce({ ...diagramSlide, bullets: ['Sunlight comes first'] });
    setup(deck);
    await userEvent.click(screen.getByRole('button', { name: 'Edit slide 2: Steps' }));
    await userEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
    expect(await screen.findByText('The diagram stays as it was. Check it still matches the new text.')).toBeInTheDocument();
  });

  test('Ctrl+Z inside the dialog does not undo behind it', async () => {
    assistSlide.mockResolvedValueOnce(REVISED);
    const { last } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Move slide 1 down' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit slide 2: Plants' }));
    await userEvent.click(screen.getByRole('button', { name: 'Simplify' }));
    const apply = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Apply' });
    fireEvent.keyDown(apply, { key: 'z', ctrlKey: true });
    expect(last().slides[0].id).toBe('s_02');
  });

  test('markup in a suggested slide is shown as text, never as HTML', async () => {
    const payload = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    assistSlide.mockResolvedValueOnce({ ...REVISED, title: payload, body: payload });
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Simplify' }));
    const suggested = await screen.findByRole('region', { name: 'Suggested slide 1' });
    expect(dialog().querySelector('img')).toBeNull();
    expect(dialog().querySelector('script')).toBeNull();
    expect(suggested).toHaveTextContent('<img src=x onerror="alert(1)">');
  });
});
