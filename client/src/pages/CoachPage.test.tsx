// How Settings defaults, the teaching-context panel and reopened chats decide what POST /coach receives. The panel is the real
// TeachingContextMenu; the sidebar and composer are stubs exposing only the props under test, and `api` is mocked.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import CoachPage from './CoachPage';
import { api } from '../api';
import { useClassroomMode } from '../hooks/useClassroomMode';
import type { HistoryItem } from '../types';

const mockUser = vi.hoisted(() => ({
  current: {
    id: 'u1', name: 'Demo Teacher', email: 't@example.com', role: 'teacher',
    school: { id: 's1', name: 'Test School', code: 'TS01' },
    preferences: {} as Record<string, unknown>,
  },
}));

vi.mock('../auth', () => ({ useAuth: () => ({ user: mockUser.current, updateUser: vi.fn() }) }));
vi.mock('../api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api')>()), api: vi.fn() }));
vi.mock('../config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../config')>()), CLASSROOM_MODE_ENABLED: true }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../onboarding', () => ({ useOnboarding: () => ({ introReopened: false, closeIntro: vi.fn() }) }));
vi.mock('../hooks/useOnboardingTip', () => ({ useOnboardingTip: () => ({ visible: false, dismiss: vi.fn() }) }));
vi.mock('../components/TopBar', () => ({ default: ({ extraControl }: { extraControl?: ReactNode }) => <div>{extraControl}</div> }));
vi.mock('../components/WelcomeScreen', () => ({ default: () => null }));
vi.mock('../components/MessageList', () => ({
  default: <T extends { id: string; query: string }>({ turns, onRetry }: { turns: T[]; onRetry: (turn: T) => void }) => (
    <div>
      {turns.map((turn) => (
        <button
          type="button"
          key={turn.id}
          data-urls={((turn as { attachments?: { previewUrl?: string }[] }).attachments ?? []).map((a) => a.previewUrl).join(',')}
          data-names={((turn as { attachments?: { name: string }[] }).attachments ?? []).map((a) => a.name).join(',')}
          onClick={() => onRetry(turn)}
        >
          Retry {turn.query}
        </button>
      ))}
    </div>
  ),
}));
vi.mock('../components/ChatSearchOverlay', () => ({ default: () => null }));
vi.mock('../components/Sidebar', () => ({
  default: ({ open, items, onNewChat, onSelect }: { open: boolean; items: HistoryItem[]; onNewChat: () => void; onSelect: (item: HistoryItem) => void }) => (
    <div data-testid="sidebar" data-open={open}>
      <button type="button" onClick={onNewChat}>New chat</button>
      {items.map((item) => <button type="button" key={item.id} onClick={() => onSelect(item)}>{item.query}</button>)}
    </div>
  ),
}));
vi.mock('../components/Composer', () => ({
  default: ({ value, onChange, onSubmit, onClassroomModeChange, attachments }: {
    value: string; onChange: (v: string) => void; onSubmit: () => void; onClassroomModeChange: (on: boolean) => void;
    attachments: { add: (files: File[]) => void };
  }) => (
    <div>
      <button
        type="button"
        onClick={() => attachments.add([
          new File([new Uint8Array(8)], 'one.png', { type: 'image/png' }),
          new File([new Uint8Array(8)], 'two.png', { type: 'image/png' }),
        ])}
      >
        Attach images
      </button>
      <input aria-label="Question" value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" onClick={() => onSubmit()}>Send</button>
      <button type="button" onClick={() => onClassroomModeChange(true)}>Classroom Mode</button>
    </div>
  ),
}));

const DEFAULTS = { defaultLanguage: 'hi', defaultGrade: 'Class 5', defaultSubject: 'Science', defaultClassroomType: 'Multi-Grade' };

const HISTORY_ROW = {
  id: 'q1', query: 'Saved question', text: 'Saved answer', language: 'bn', conversationId: 'thread-1', rating: null,
  context: { grade: 'Class 2', subject: 'English', classroomType: 'Mixed Ability', issueType: '' },
  responseTime: 1, createdAt: '2026-10-01T10:00:00.000Z', title: null, pinned: false,
};

const mockedApi = vi.mocked(api);

function coachBodies() {
  return mockedApi.mock.calls
    .filter(([path]) => path === '/coach')
    .map(([, options]) => (options as { body: { language: string; context: Record<string, string>; conversationId?: string; classroomMode?: boolean } }).body);
}

function renderPage() {
  return render(
    <MemoryRouter>
      <CoachPage preferences={{} as never} classroomMode={false} onClassroomModeChange={vi.fn()} />
    </MemoryRouter>
  );
}

// Stands in for AppRoutes: the mode is held above the page, and leaving the route unmounts the page.
function PageWithRoutes() {
  const [classroomMode, setClassroomMode] = useClassroomMode('u1');
  const [onChat, setOnChat] = useState(true);
  return (
    <MemoryRouter>
      <button type="button" onClick={() => setOnChat((v) => !v)}>{onChat ? 'Leave chat' : 'Return to chat'}</button>
      {onChat && <CoachPage preferences={{} as never} classroomMode={classroomMode} onClassroomModeChange={setClassroomMode} />}
    </MemoryRouter>
  );
}

async function ask(user: ReturnType<typeof userEvent.setup>, text: string) {
  const sentBefore = coachBodies().length;
  await user.type(screen.getByLabelText('Question'), text);
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(coachBodies()).toHaveLength(sentBefore + 1));
  return coachBodies()[sentBefore];
}

async function pickInPanel(user: ReturnType<typeof userEvent.setup>, field: string, value: string) {
  await user.click(screen.getByRole('button', { name: /^Teaching context/ }));
  await user.selectOptions(screen.getByLabelText(field), value);
  await user.click(screen.getByRole('button', { name: 'Close teaching context' }));
}

beforeEach(() => {
  mockUser.current.preferences = { onboarding: { seenWelcomeIntro: true }, ...DEFAULTS };
  mockedApi.mockReset();
  mockedApi.mockImplementation(async (path: string) => (
    path === '/coach' ? { success: true, text: 'An answer.', queryId: 'q9' } : { queries: [HISTORY_ROW] }
  ) as never);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

describe('CoachPage teaching context', () => {
  test('the first question uses the saved defaults', async () => {
    const user = userEvent.setup();
    renderPage();

    const body = await ask(user, 'First');

    expect(body.language).toBe('hi');
    expect(body.context).toEqual({ grade: 'Class 5', subject: 'Science', classroomType: 'Multi-Grade', issueType: '' });
  });

  test('New chat drops the last chat\'s panel choices and restores the saved defaults', async () => {
    const user = userEvent.setup();
    renderPage();

    await pickInPanel(user, 'Grade', 'Class 9');
    await pickInPanel(user, 'Focus', 'Assessment');
    const edited = await ask(user, 'First');
    expect(edited.context).toMatchObject({ grade: 'Class 9', issueType: 'Assessment' });

    await user.click(screen.getByRole('button', { name: 'New chat' }));
    const fresh = await ask(user, 'Second');

    expect(fresh.context).toEqual({ grade: 'Class 5', subject: 'Science', classroomType: 'Multi-Grade', issueType: '' });
  });

  test('New chat leaves the language as it was', async () => {
    const user = userEvent.setup();
    renderPage();

    await pickInPanel(user, 'Language', 'en');
    await user.click(screen.getByRole('button', { name: 'New chat' }));

    expect((await ask(user, 'Second')).language).toBe('en');
  });

  test('"Any" in the panel overrides a default with a blank for the turn', async () => {
    const user = userEvent.setup();
    renderPage();

    await pickInPanel(user, 'Grade', '');

    expect((await ask(user, 'First')).context.grade).toBe('');
  });

  test('a reopened chat continues with its own language and context, not the defaults', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Saved question' }));
    const body = await ask(user, 'Follow-up');

    expect(body.language).toBe('bn');
    expect(body.conversationId).toBe('thread-1');
    expect(body.context).toEqual({ grade: 'Class 2', subject: 'English', classroomType: 'Mixed Ability', issueType: '' });
  });
});

describe('CoachPage reset to defaults', () => {
  const SAVED_CONTEXT = { grade: 'Class 5', subject: 'Science', classroomType: 'Multi-Grade', issueType: '' };

  async function resetInPanel(user: ReturnType<typeof userEvent.setup>, name = 'Reset to my defaults') {
    await user.click(screen.getByRole('button', { name: /^Teaching context/ }));
    await user.click(screen.getByRole('button', { name }));
    await user.click(screen.getByRole('button', { name: 'Close teaching context' }));
  }

  function nonCoachWrites() {
    return mockedApi.mock.calls.filter(([path, options]) => path !== '/coach' && (options as { method?: string } | undefined)?.method);
  }

  test('restores the saved language and context, clears Focus, and saves nothing', async () => {
    const user = userEvent.setup();
    renderPage();

    await pickInPanel(user, 'Grade', 'Class 9');
    await pickInPanel(user, 'Language', 'en');
    await pickInPanel(user, 'Focus', 'Assessment');
    await resetInPanel(user);
    const body = await ask(user, 'First');

    expect(body.language).toBe('hi');
    expect(body.context).toEqual(SAVED_CONTEXT);
    expect(nonCoachWrites()).toEqual([]);
  });

  test('applies to the next question in the same thread', async () => {
    const user = userEvent.setup();
    renderPage();

    await pickInPanel(user, 'Grade', 'Class 9');
    const first = await ask(user, 'First');
    await resetInPanel(user);
    const second = await ask(user, 'Second');

    expect(second.context).toEqual(SAVED_CONTEXT);
    expect(second.conversationId).toBe(first.conversationId);
  });

  test('a retry after a reset keeps the turn\'s own language and context', async () => {
    const user = userEvent.setup();
    renderPage();

    await pickInPanel(user, 'Grade', 'Class 9');
    await pickInPanel(user, 'Language', 'en');
    const first = await ask(user, 'First');
    await resetInPanel(user);

    await user.click(screen.getByRole('button', { name: 'Retry First' }));
    await waitFor(() => expect(coachBodies()).toHaveLength(2));
    const retried = coachBodies()[1];

    expect(retried.language).toBe('en');
    expect(retried.context).toEqual({ ...SAVED_CONTEXT, grade: 'Class 9' });
    expect(retried.conversationId).toBe(first.conversationId);

    const next = await ask(user, 'Second');
    expect(next.language).toBe('hi');
    expect(next.context).toEqual(SAVED_CONTEXT);
  });

  test('a reopened chat stays the same thread after a reset', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Saved question' }));
    await resetInPanel(user);
    const body = await ask(user, 'Follow-up');

    expect(body.conversationId).toBe('thread-1');
    expect(body.language).toBe('hi');
    expect(body.context).toEqual(SAVED_CONTEXT);
  });

  test('a field with no saved default goes back to Any', async () => {
    mockUser.current.preferences = { onboarding: { seenWelcomeIntro: true }, defaultGrade: 'Class 5' };
    const user = userEvent.setup();
    renderPage();

    await pickInPanel(user, 'Subject', 'Science');
    await pickInPanel(user, 'Language', 'hi');
    await resetInPanel(user);
    const body = await ask(user, 'First');

    expect(body.language).toBe('en');
    expect(body.context).toEqual({ grade: 'Class 5', subject: '', classroomType: '', issueType: '' });
  });

  test('with no saved defaults, Clear selections returns to a blank context in English', async () => {
    mockUser.current.preferences = { onboarding: { seenWelcomeIntro: true } };
    const user = userEvent.setup();
    renderPage();

    await pickInPanel(user, 'Grade', 'Class 9');
    await pickInPanel(user, 'Language', 'hi');
    await resetInPanel(user, 'Clear selections');
    const body = await ask(user, 'First');

    expect(body.language).toBe('en');
    expect(body.context).toEqual({ grade: '', subject: '', classroomType: '', issueType: '' });
  });

  test('with no saved defaults, the status changes when selections are cleared', async () => {
    mockUser.current.preferences = { onboarding: { seenWelcomeIntro: true } };
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: /^Teaching context/ }));
    expect(screen.getByRole('status')).toHaveTextContent('No saved defaults');

    await user.selectOptions(screen.getByLabelText('Grade'), 'Class 9');
    expect(screen.getByRole('status')).toHaveTextContent('Custom for this chat');

    await user.click(screen.getByRole('button', { name: 'Clear selections' }));
    expect(screen.getByRole('status')).toHaveTextContent('No saved defaults');
  });

  test('the panel reports the defaults again once a reset lands', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: /^Teaching context/ }));
    const reset = screen.getByRole('button', { name: 'Reset to my defaults' });
    expect(reset).toHaveAttribute('aria-disabled', 'true');

    await user.selectOptions(screen.getByLabelText('Grade'), 'Class 9');
    expect(screen.getByRole('status')).toHaveTextContent('Custom for this chat');

    await user.click(reset);
    expect(screen.getByRole('status')).toHaveTextContent('Using your defaults');
    expect(screen.getByLabelText('Grade')).toHaveValue('Class 5');
    expect(reset).toHaveFocus();
  });

  test('leaves Classroom Mode on', async () => {
    const user = userEvent.setup();
    render(<PageWithRoutes />);

    await user.click(screen.getByRole('button', { name: 'Classroom Mode' }));
    await pickInPanel(user, 'Grade', 'Class 9');
    await resetInPanel(user);

    expect((await ask(user, 'First')).classroomMode).toBe(true);
  });
});

describe('CoachPage Classroom Mode', () => {
  test('stays on after leaving the chat and coming back', async () => {
    const user = userEvent.setup();
    render(<PageWithRoutes />);

    await user.click(screen.getByRole('button', { name: 'Classroom Mode' }));
    await user.click(screen.getByRole('button', { name: 'Leave chat' }));
    expect(screen.queryByLabelText('Question')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Return to chat' }));

    expect((await ask(user, 'First')).classroomMode).toBe(true);
  });

  test('is left out of the request when it was never turned on', async () => {
    const user = userEvent.setup();
    render(<PageWithRoutes />);

    await user.click(screen.getByRole('button', { name: 'Leave chat' }));
    await user.click(screen.getByRole('button', { name: 'Return to chat' }));

    expect(await ask(user, 'First')).not.toHaveProperty('classroomMode');
  });
});

// The server answers in a language requested in the message ("give me the answer in Hindi") and returns it; the dropdown
// follows so later turns keep it, unless the teacher changed it while the turn was in flight.
describe('CoachPage follows the language the server answered in', () => {
  function answerIn(language: string) {
    mockedApi.mockImplementation(async (path: string) => (
      path === '/coach' ? { success: true, text: 'उत्तर।', queryId: 'q9', language } : { queries: [] }
    ) as never);
  }

  test('a requested language carries over to the next turn', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickInPanel(user, 'Language', 'en');
    answerIn('hi');

    expect((await ask(user, 'Give me the answer in Hindi')).language).toBe('en');
    expect((await ask(user, 'And a follow-up')).language).toBe('hi');
  });

  test('an unknown language code is ignored', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickInPanel(user, 'Language', 'en');
    answerIn('xx');

    await ask(user, 'First');
    expect((await ask(user, 'Second')).language).toBe('en');
  });

  test('a dropdown change made while the turn was in flight wins', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickInPanel(user, 'Language', 'en');
    let resolveCoach: (value: unknown) => void = () => {};
    mockedApi.mockImplementation(async (path: string) => (
      path === '/coach' ? new Promise((resolve) => { resolveCoach = resolve; }) : { queries: [] }
    ) as never);

    await ask(user, 'Give me the answer in Hindi');
    await pickInPanel(user, 'Language', 'bn');
    // loadHistory() runs right after the language decision, so a new history call means the response was handled.
    const historyCalls = () => mockedApi.mock.calls.filter(([path]) => path !== '/coach').length;
    const historyBefore = historyCalls();
    resolveCoach({ success: true, text: 'উত্তর।', queryId: 'q9', language: 'hi' });
    await waitFor(() => expect(historyCalls()).toBeGreaterThan(historyBefore));

    answerIn('bn');
    expect((await ask(user, 'Next')).language).toBe('bn');
  });
});

// Sent attachments keep an in-memory URL so they can be reopened full-size; the page releases it when the turn leaves the thread.
describe('CoachPage sent attachment previews', () => {
  let counter = 0;
  const revoked: string[] = [];

  beforeEach(() => {
    counter = 0;
    revoked.length = 0;
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => `blob:u${counter++}`), configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn((u: string) => { revoked.push(u); }), configurable: true, writable: true });
    mockedApi.mockImplementation(async (path: string) => (
      path === '/coach' || path === '/coach/attachment' ? { success: true, text: 'An answer.', queryId: 'q9' } : { queries: [] }
    ) as never);
  });

  const attachCalls = () => mockedApi.mock.calls.filter(([path]) => path === '/coach/attachment');

  async function sendWithImages(user: ReturnType<typeof userEvent.setup>, text: string) {
    await user.click(screen.getByRole('button', { name: 'Attach images' }));
    await user.type(screen.getByLabelText('Question'), text);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(attachCalls().length).toBeGreaterThan(0));
    return screen.getByRole('button', { name: `Retry ${text}` });
  }

  test('a sent turn gets its own URLs while the upload still carries the same files', async () => {
    const user = userEvent.setup();
    renderPage();
    const turnButton = await sendWithImages(user, 'Look at these');

    // The composer's own two URLs (u0, u1) were released on send; the turn holds two new ones (u2, u3).
    expect(turnButton).toHaveAttribute('data-urls', 'blob:u2,blob:u3');
    expect(revoked).toEqual(['blob:u0', 'blob:u1']);
    const form = (attachCalls()[0][1] as { body: FormData }).body;
    expect(form.getAll('files').map((f) => (f as File).name)).toEqual(['one.png', 'two.png']);
  });

  test('the URLs stay valid while the turn is on screen, even after another question', async () => {
    const user = userEvent.setup();
    renderPage();
    await sendWithImages(user, 'Look at these');
    await ask(user, 'And a follow-up');
    expect(revoked).toEqual(['blob:u0', 'blob:u1']);
  });

  test('New chat releases exactly the sent turn\'s URLs', async () => {
    const user = userEvent.setup();
    renderPage();
    await sendWithImages(user, 'Look at these');
    await user.click(screen.getByRole('button', { name: 'New chat' }));
    expect(revoked).toEqual(['blob:u0', 'blob:u1', 'blob:u2', 'blob:u3']);
  });

  test('leaving the page releases them too', async () => {
    const user = userEvent.setup();
    render(<PageWithRoutes />);
    await sendWithImages(user, 'Look at these');
    await user.click(screen.getByRole('button', { name: 'Leave chat' }));
    expect(revoked).toEqual(['blob:u0', 'blob:u1', 'blob:u2', 'blob:u3']);
  });
});

describe('CoachPage attachment turns are part of the chat thread', () => {
  const ATTACH_ROW = {
    ...HISTORY_ROW, id: 'q7', query: 'Explain the sheet', conversationId: 'thread-7',
    attachments: [{ name: 'sheet.pdf', kind: 'pdf' }, { name: 'photo.jpg', kind: 'image' }],
  };
  const attachCalls = () => mockedApi.mock.calls.filter(([path]) => path === '/coach/attachment');

  beforeEach(() => {
    mockedApi.mockImplementation(async (path: string) => (
      path === '/coach' || path === '/coach/attachment'
        ? { success: true, text: 'An answer.', queryId: 'q9' }
        : { queries: [ATTACH_ROW] }
    ) as never);
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:x'), configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
  });

  test('an attachment question sends a thread id, and a text question after it keeps the same one', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Attach images' }));
    await user.type(screen.getByLabelText('Question'), 'Look at these');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(attachCalls()).toHaveLength(1));
    const sentId = (attachCalls()[0][1] as { body: FormData }).body.get('conversationId');
    expect(sentId).toEqual(expect.any(String));

    const followUp = await ask(user, 'And a follow-up');
    expect(followUp.conversationId).toBe(sentId);
  });

  test('a reopened chat shows the saved file names again, with nothing to preview', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Explain the sheet' }));

    const turn = await screen.findByRole('button', { name: 'Retry Explain the sheet' });
    expect(turn).toHaveAttribute('data-names', 'sheet.pdf,photo.jpg');
    expect(turn).toHaveAttribute('data-urls', ',');
  });

  test('a reopened text-only chat has no attachments', async () => {
    const user = userEvent.setup();
    mockedApi.mockImplementation(async (path: string) => (
      path === '/coach' ? { success: true, text: 'An answer.', queryId: 'q9' } : { queries: [HISTORY_ROW] }
    ) as never);
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Saved question' }));

    expect(await screen.findByRole('button', { name: 'Retry Saved question' })).toHaveAttribute('data-names', '');
  });
});

describe('CoachPage Escape', () => {
  const sidebarOpen = () => screen.getByTestId('sidebar').getAttribute('data-open');

  test('closes the sidebar when nothing else handled it', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(sidebarOpen()).toBe('true');
    await user.keyboard('{Escape}');
    expect(sidebarOpen()).toBe('false');
  });

  test('leaves the sidebar open when a dialog already handled it', async () => {
    const user = userEvent.setup();
    renderPage();
    const handle = (e: KeyboardEvent) => e.preventDefault();
    document.addEventListener('keydown', handle);
    await user.keyboard('{Escape}');
    document.removeEventListener('keydown', handle);
    expect(sidebarOpen()).toBe('true');
  });
});
