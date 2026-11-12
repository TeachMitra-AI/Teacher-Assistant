// Slide editor component: edits reach the canvas and the parent, filmstrip actions, Delete asks first, Undo, and
// teacher-typed markup is never turned into HTML (all slide text goes through SlideView's escaping).
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SlideEditor from './SlideEditor';
import type { SlideDeck } from '../../lib/slides';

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

function setup() {
  const onChange = vi.fn();
  render(<SlideEditor initialDeck={DECK} onChange={onChange} />);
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
