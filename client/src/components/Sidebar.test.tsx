// "Clear all" deletes every chat, so it must go through the type-to-confirm dialog.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Sidebar from './Sidebar';
import type { HistoryItem } from '../types';

vi.mock('./Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('./ProfileMenu', () => ({ default: () => null }));

const onClearAll = vi.fn();
const item: HistoryItem = {
  id: 'a', query: 'Fractions', language: 'en', context: {}, text: 'Answer', responseTime: 0,
  createdAt: new Date().toISOString(), rating: null, title: null, pinned: false,
};

// jsdom has no element scrolling; Sidebar resets its brand row's scroll when it opens.
Element.prototype.scrollTo = () => {};

function renderSidebar() {
  render(
    <MemoryRouter>
      <Sidebar
        open items={[item]} loading={false} isMobile={false}
        isPinned={() => false} titleFor={(i) => i.query} pinnedIds={[]}
        togglePin={() => {}} rename={() => {}} forget={() => {}}
        onClose={() => {}} onOpen={() => {}} onNewChat={() => {}} onSelect={() => {}}
        onDelete={() => {}} onClearAll={onClearAll} onSearchToggle={() => {}} searchOpen={false}
      />
    </MemoryRouter>
  );
  return userEvent.setup();
}

const openDialog = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Clear all' }));

beforeEach(() => onClearAll.mockClear());

describe('Sidebar "Clear all"', () => {
  test('Cancel and Escape close the dialog without clearing', async () => {
    const user = renderSidebar();
    await openDialog(user);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete all chats?');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await openDialog(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClearAll).not.toHaveBeenCalled();
  });

  test('clears once after DELETE is typed and confirmed', async () => {
    const user = renderSidebar();
    await openDialog(user);
    const confirm = screen.getByRole('button', { name: 'Delete all' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByRole('textbox'), 'DELETE');
    await user.click(confirm);
    expect(onClearAll).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
