// Component tests for the Phase 4 Coach chat screen (docs/mobile-app-plan.md
// §23, §26 Phase 4's acceptance criteria: ask a question, see a rendered
// answer including the loading state; error/retry; feedback), plus the
// chat-history sidebar ported afterward (HistorySidebar.tsx, opened via
// Header's hamburger icon). The API layer (api/coach.ts) is mocked here —
// its own request-shaping is covered by api/__tests__/coach.test.ts — and
// useAuth is mocked directly rather than going through a real AuthProvider,
// since this suite is about the screen's own behavior, not auth (that's
// RootNavigator.test.tsx's job, which also covers Coach being unreachable
// while signed out / reachable once signed in).
//
// The sidebar toggle lives in the navigator's `header` option (set via
// navigation.setOptions, not rendered as this screen's child — see
// CoachScreen.tsx's useLayoutEffect) — following StudentsScreen.test.tsx's
// established pattern, it's driven with a mocked `navigation` object and
// invoked directly off the most recent setOptions call, rather than mounting
// a second render tree for Header. The sidebar's own content (once open) IS
// part of the main render tree (an inline Modal, per HistorySidebar.tsx —
// same "driven with normal fireEvent.press" precedent as StudentsScreen's
// Add/Edit sheet).
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../../../theme/ThemeContext';
import { ApiError } from '../../../api/client';
import { CoachScreen } from '../CoachScreen';
import {
  shouldClaimSidebarSwipe, isSidebarCloseSwipe, isSidebarOpenSwipe, shouldClaimEdgeOpenSwipe,
} from '../HistorySidebar';
import type { HistoryItem } from '../../../types';

let mockPreferences: Record<string, unknown> = {};

jest.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', name: 'Asha Verma', email: 'asha@example.com', role: 'teacher', preferences: mockPreferences } }),
}));

jest.mock('../../../api/coach', () => ({
  askCoach: jest.fn(),
  sendCoachFeedback: jest.fn(),
  listHistory: jest.fn(),
  deleteHistoryItem: jest.fn(),
  clearHistory: jest.fn(),
  updateHistoryItem: jest.fn(),
}));
const {
  askCoach, sendCoachFeedback, listHistory, deleteHistoryItem, clearHistory, updateHistoryItem,
} = jest.requireMock('../../../api/coach') as {
  askCoach: jest.Mock;
  sendCoachFeedback: jest.Mock;
  listHistory: jest.Mock;
  deleteHistoryItem: jest.Mock;
  clearHistory: jest.Mock;
  updateHistoryItem: jest.Mock;
};

// expo-speech-recognition is mocked globally in jest.setup.ts (a safe
// "unsupported device" default — see that file's own comment) — pulled in
// here by reference so the "voice input" tests below can flip
// isRecognitionAvailable() per test and inspect what useVoiceInput told the
// native module to do.
const { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } = jest.requireMock('expo-speech-recognition') as {
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: jest.Mock;
    requestPermissionsAsync: jest.Mock;
    start: jest.Mock;
    stop: jest.Mock;
    abort: jest.Mock;
  };
  useSpeechRecognitionEvent: jest.Mock;
};

// useSpeechRecognitionEvent is a no-op jest.fn(), so the "start"/"result"/
// "error"/"end" callbacks useVoiceInput registers are never actually wired
// to anything — this replays the most recently registered handler for a
// given event name, standing in for the native module firing it for real.
function latestVoiceHandler(event: string) {
  const calls = useSpeechRecognitionEvent.mock.calls.filter((c) => c[0] === event);
  return calls[calls.length - 1][1];
}

const HIST_1: HistoryItem = {
  id: 'q1', query: 'How do I teach fractions?', language: 'en',
  context: { grade: 'Class 5', subject: 'Mathematics' },
  text: 'Start with physical objects like fruit slices.', responseTime: 900,
  createdAt: '2026-08-28T10:00:00.000Z', rating: null, title: null, pinned: false,
};
const HIST_2: HistoryItem = {
  id: 'q2', query: 'Explain photosynthesis simply', language: 'en',
  context: {}, text: 'Plants convert light into energy.', responseTime: 700,
  createdAt: '2026-08-28T09:00:00.000Z', rating: null, title: null, pinned: false,
};

function makeNavigation() {
  return { setOptions: jest.fn() };
}

async function renderScreen(navigation = makeNavigation()) {
  await render(
    <SafeAreaProvider>
      <ThemeProvider>
        <CoachScreen
          navigation={navigation as never}
          route={{ key: 'c', name: 'Chat', params: undefined } as never}
        />
      </ThemeProvider>
    </SafeAreaProvider>
  );
  return navigation;
}

async function openSidebar(navigation: ReturnType<typeof makeNavigation>) {
  const calls = navigation.setOptions.mock.calls;
  const last = calls[calls.length - 1][0];
  const headerElement = last.header();
  await act(async () => headerElement.props.onMenuPress());
}

async function openContextMenu(navigation: ReturnType<typeof makeNavigation>) {
  const calls = navigation.setOptions.mock.calls;
  const last = calls[calls.length - 1][0];
  const headerElement = last.header();
  await act(async () => headerElement.props.onContextPress());
}

function headerProps(navigation: ReturnType<typeof makeNavigation>) {
  const calls = navigation.setOptions.mock.calls;
  const last = calls[calls.length - 1][0];
  return last.header().props;
}

describe('CoachScreen', () => {
  beforeEach(() => {
    askCoach.mockReset();
    sendCoachFeedback.mockReset();
    listHistory.mockReset().mockResolvedValue([]);
    deleteHistoryItem.mockReset();
    clearHistory.mockReset();
    updateHistoryItem.mockReset().mockResolvedValue(undefined);
  });

  it('renders the empty state with a personalized greeting and quick-action prompts', async () => {
    await act(async () => {
      await renderScreen();
    });
    expect(screen.getByText('Hi Asha Verma 👋')).toBeTruthy();
    expect(screen.getByTestId('quick-action-Lesson Plan')).toBeTruthy();
  });

  it('tapping a quick-action prompt prefills the composer without sending', async () => {
    await act(async () => {
      await renderScreen();
    });
    await fireEvent.press(screen.getByTestId('quick-action-Explain a Concept'));
    expect(screen.getByTestId('coach-composer-input').props.value).toBe('Explain this concept simply: ');
    expect(askCoach).not.toHaveBeenCalled();
  });

  it('the send button is disabled until there is non-whitespace text', async () => {
    await act(async () => {
      await renderScreen();
    });
    const input = screen.getByTestId('coach-composer-input');
    const send = screen.getByTestId('coach-composer-send');
    expect(send.props.accessibilityState?.disabled).toBe(true);

    await fireEvent.changeText(input, '   ');
    expect(send.props.accessibilityState?.disabled).toBe(true);

    await fireEvent.changeText(input, 'How do I teach fractions?');
    expect(send.props.accessibilityState?.disabled).toBe(false);
  });

  it('shows a loading state, then the rendered answer, on a successful round trip', async () => {
    let resolveAsk: (v: unknown) => void = () => {};
    askCoach.mockReturnValueOnce(new Promise((resolve) => { resolveAsk = resolve; }));

    await act(async () => {
      await renderScreen();
    });
    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'How do I teach fractions?');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));

    // Sent message renders immediately; the answer is still pending.
    expect(screen.getByText('How do I teach fractions?')).toBeTruthy();
    expect(screen.getByText('Preparing practical advice for you…')).toBeTruthy();
    // The composer clears once a turn is submitted.
    expect(screen.getByTestId('coach-composer-input').props.value).toBe('');

    await act(async () => {
      resolveAsk({
        success: true,
        text: 'Start with **physical objects** like fruit slices.',
        language: 'en',
        context: {},
        queryId: 'q1',
      });
    });

    await waitFor(() => expect(screen.getByText(/physical objects/)).toBeTruthy());
    expect(screen.queryByText('Preparing practical advice for you…')).toBeNull();
  });

  it('shows an inline error with a working retry on API failure', async () => {
    askCoach.mockRejectedValueOnce(new ApiError('Network error. Please check your connection.', 0));

    await act(async () => {
      await renderScreen();
    });
    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'A question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));

    await waitFor(() => expect(screen.getByText(/Network error/)).toBeTruthy());
    expect(screen.getByText('Try again')).toBeTruthy();

    askCoach.mockResolvedValueOnce({
      success: true,
      text: 'Here is a retried answer.',
      language: 'en',
      context: {},
      queryId: 'q2',
    });
    await fireEvent.press(screen.getByText('Try again'));

    await waitFor(() => expect(screen.getByText('Here is a retried answer.')).toBeTruthy());
    expect(askCoach).toHaveBeenCalledTimes(2);
  });

  it('a RATE_LIMITED failure shows a persistent cooldown countdown, hides Try again, and blocks the composer', async () => {
    const retryAt = Date.now() + 65_000;
    askCoach.mockRejectedValueOnce(new ApiError('Every AI key is busy.', 429, { code: 'RATE_LIMITED', retryAt }));

    await act(async () => {
      await renderScreen();
    });
    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'A question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));

    // Shows in both the failed turn's bubble AND the composer (blocking
    // further sends) — mirrors the web's MessageBubble.tsx + CoachPage.tsx
    // exactly.
    await waitFor(() => expect(screen.getAllByText(/AI usage limit reached/).length).toBe(2));
    // Not the plain error text — a live countdown replaces it, and the retry
    // button stays hidden until it's actually worth retrying.
    expect(screen.queryByText('Every AI key is busy.')).toBeNull();
    expect(screen.queryByText('Try again')).toBeNull();
    // The composer itself is blocked (not just the failed turn) — a teacher
    // must not be able to fire another request into the same exhausted pool.
    expect(screen.getByTestId('coach-composer-send').props.accessibilityState?.disabled).toBe(true);
  });

  it('editing a sent question resubmits the edited text in place, replacing the old answer', async () => {
    askCoach.mockResolvedValueOnce({
      success: true, text: 'First answer.', language: 'en', context: {}, queryId: 'q1',
    });
    await act(async () => { await renderScreen(); });
    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'Original question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));
    await waitFor(() => expect(screen.getByText('First answer.')).toBeTruthy());

    await fireEvent.press(screen.getByLabelText('Edit message'));
    expect(screen.getByLabelText('Edit your question')).toBeTruthy();

    askCoach.mockResolvedValueOnce({
      success: true, text: 'Edited answer.', language: 'en', context: {}, queryId: 'q2',
    });
    await fireEvent.changeText(screen.getByLabelText('Edit your question'), 'Edited question');
    await fireEvent.press(screen.getByText('Save'));

    // Same turn updated in place — one message, new question text, old
    // answer replaced by the new one (not appended as a second turn).
    await waitFor(() => expect(screen.getByText('Edited answer.')).toBeTruthy());
    expect(screen.getByText('Edited question')).toBeTruthy();
    expect(screen.queryByText('Original question')).toBeNull();
    expect(screen.queryByText('First answer.')).toBeNull();
    expect(askCoach).toHaveBeenCalledTimes(2);
    expect(askCoach).toHaveBeenLastCalledWith('Edited question', 'en', expect.anything());
  });

  it('Cancel on an in-progress edit discards the draft and keeps the original question', async () => {
    askCoach.mockResolvedValueOnce({
      success: true, text: 'An answer.', language: 'en', context: {}, queryId: 'q1',
    });
    await act(async () => { await renderScreen(); });
    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'Original question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));
    await waitFor(() => expect(screen.getByText('An answer.')).toBeTruthy());

    await fireEvent.press(screen.getByLabelText('Edit message'));
    await fireEvent.changeText(screen.getByLabelText('Edit your question'), 'Changed my mind');
    await fireEvent.press(screen.getByText('Cancel'));

    expect(screen.getByText('Original question')).toBeTruthy();
    expect(screen.queryByText('Changed my mind')).toBeNull();
    expect(askCoach).toHaveBeenCalledTimes(1);
  });

  it('does not offer Edit while a turn is still pending', async () => {
    let resolveAsk: (v: unknown) => void = () => {};
    askCoach.mockReturnValueOnce(new Promise((resolve) => { resolveAsk = resolve; }));
    await act(async () => { await renderScreen(); });
    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'A question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));

    expect(screen.queryByLabelText('Edit message')).toBeNull();

    await act(async () => {
      resolveAsk({ success: true, text: 'An answer.', language: 'en', context: {}, queryId: 'q1' });
    });
    await waitFor(() => expect(screen.getByLabelText('Edit message')).toBeTruthy());
  });

  it('sends thumbs-up feedback for the answered turn', async () => {
    askCoach.mockResolvedValueOnce({
      success: true,
      text: 'A good answer.',
      language: 'en',
      context: {},
      queryId: 'q3',
    });
    sendCoachFeedback.mockResolvedValueOnce(undefined);

    await act(async () => {
      await renderScreen();
    });
    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'A question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));
    await waitFor(() => expect(screen.getByText('A good answer.')).toBeTruthy());

    await fireEvent.press(screen.getByLabelText('Helpful'));
    await waitFor(() => expect(sendCoachFeedback).toHaveBeenCalledWith('q3', 'helpful'));
  });

  it('opening the sidebar shows the loaded chat history', async () => {
    listHistory.mockResolvedValueOnce([HIST_1, HIST_2]);
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalledWith(20));

    await openSidebar(navigation);

    expect(screen.getByLabelText('How do I teach fractions?')).toBeTruthy();
    expect(screen.getByLabelText('Explain photosynthesis simply')).toBeTruthy();
  });

  it('selecting a history item restores it as the active turn without calling the API', async () => {
    listHistory.mockResolvedValueOnce([HIST_1]);
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());
    await openSidebar(navigation);

    await fireEvent.press(screen.getByLabelText('How do I teach fractions?'));

    await waitFor(() => expect(screen.getByText('Start with physical objects like fruit slices.')).toBeTruthy());
    expect(askCoach).not.toHaveBeenCalled();
  });

  it('opening the sidebar renders the swipe-to-close gesture area', async () => {
    // The gesture DECISION logic (shouldClaimSidebarSwipe/isSidebarCloseSwipe,
    // exported from HistorySidebar.tsx) is unit-tested directly, below —
    // PanResponder only exposes the raw native responder props on
    // `panHandlers` (computing gesture state internally from real touch
    // history), so a fake event/gestureState pair passed to those wouldn't
    // actually exercise the config callbacks. This just confirms the wiring
    // is present: the swipe area renders with panHandlers attached.
    listHistory.mockResolvedValueOnce([]);
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());
    await openSidebar(navigation);

    const swipeArea = screen.getByTestId('sidebar-swipe-area');
    expect(typeof swipeArea.props.onMoveShouldSetResponder).toBe('function');
    expect(typeof swipeArea.props.onResponderRelease).toBe('function');
  });

  it('the left-edge swipe-to-open area is always present, closed or open', async () => {
    // Mirrors the swipe-to-close wiring check above, for the opening
    // gesture: it has to be reachable before the sidebar opens (that's the
    // whole point), so it renders unconditionally rather than only once
    // `sidebarOpen` is true.
    await act(async () => {
      await renderScreen();
    });

    const edgeArea = screen.getByTestId('sidebar-edge-swipe-area');
    expect(typeof edgeArea.props.onMoveShouldSetResponder).toBe('function');
    expect(typeof edgeArea.props.onResponderRelease).toBe('function');
  });

  it('New chat clears an active thread back to the empty state', async () => {
    listHistory.mockResolvedValueOnce([HIST_1]);
    askCoach.mockResolvedValueOnce({ success: true, text: 'An answer.', language: 'en', context: {}, queryId: 'q9' });
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());

    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'A question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));
    await waitFor(() => expect(screen.getByText('An answer.')).toBeTruthy());

    await openSidebar(navigation);
    await fireEvent.press(screen.getByTestId('sidebar-new-chat'));

    expect(screen.getByTestId('coach-empty-state')).toBeTruthy();
  });

  it('deleting a history item, after confirming, removes it from the sidebar', async () => {
    listHistory.mockResolvedValueOnce([HIST_1]);
    deleteHistoryItem.mockResolvedValueOnce(undefined);
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());
    await openSidebar(navigation);

    await fireEvent.press(screen.getByTestId('sidebar-actions-q1'));
    await fireEvent.press(screen.getByText('Delete chat'));

    await waitFor(() => expect(deleteHistoryItem).toHaveBeenCalledWith('q1'));
    await waitFor(() => expect(screen.queryByLabelText('How do I teach fractions?')).toBeNull());
  });

  it('renaming a chat updates its sidebar title', async () => {
    listHistory.mockResolvedValueOnce([HIST_1]);
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());
    await openSidebar(navigation);

    await fireEvent.press(screen.getByTestId('sidebar-actions-q1'));
    await fireEvent.press(screen.getByText('Rename chat'));
    await fireEvent.changeText(screen.getByTestId('rename-chat-input'), 'Fractions lesson');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(updateHistoryItem).toHaveBeenCalledWith('q1', { title: 'Fractions lesson' }));
    expect(screen.getByLabelText('Fractions lesson')).toBeTruthy();
  });

  it('the teaching-context icon shows no badge until a field is set', async () => {
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());
    expect(headerProps(navigation).contextActiveCount).toBe(0);
  });

  it('setting grade and subject via the teaching-context menu updates the header badge and the next question', async () => {
    askCoach.mockResolvedValueOnce({ success: true, text: 'An answer.', language: 'en', context: {}, queryId: 'q9' });
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());

    await openContextMenu(navigation);
    await fireEvent.press(screen.getByLabelText('Grade'));
    await fireEvent.press(screen.getByText('Class 3-5'));
    await fireEvent.press(screen.getByLabelText('Subject'));
    await fireEvent.press(screen.getByText('Mathematics'));

    await waitFor(() => expect(headerProps(navigation).contextActiveCount).toBe(2));

    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'How do fractions work?');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));

    await waitFor(() => expect(askCoach).toHaveBeenCalledWith(
      'How do fractions work?',
      'en',
      expect.objectContaining({ grade: 'Class 3-5', subject: 'Mathematics' })
    ));
  });

  it('New chat resets the teaching context (but not the language) back to defaults', async () => {
    // Sent in Hindi (picked below), so the server answers in Hindi.
    askCoach.mockResolvedValueOnce({ success: true, text: 'An answer.', language: 'hi', context: {}, queryId: 'q9' });
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());

    await openContextMenu(navigation);
    await fireEvent.press(screen.getByLabelText('Language'));
    await fireEvent.press(screen.getByText('हिंदी'));
    await fireEvent.press(screen.getByLabelText('Grade'));
    await fireEvent.press(screen.getByText('Class 3-5'));
    await waitFor(() => expect(headerProps(navigation).contextActiveCount).toBe(1));

    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'A question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));
    await waitFor(() => expect(screen.getByText('An answer.')).toBeTruthy());

    await openSidebar(navigation);
    await fireEvent.press(screen.getByTestId('sidebar-new-chat'));

    expect(headerProps(navigation).contextActiveCount).toBe(0);

    askCoach.mockResolvedValueOnce({ success: true, text: 'Another answer.', language: 'hi', context: {}, queryId: 'q10' });
    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'Another question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));

    // Grade was cleared, but the language choice survives New chat, same as the web.
    await waitFor(() => expect(askCoach).toHaveBeenCalledWith(
      'Another question',
      'hi',
      expect.objectContaining({ grade: '' })
    ));
  });

  describe('saved teaching defaults', () => {
    const DEFAULTS = { defaultLanguage: 'hi', defaultGrade: 'Class 3-5', defaultSubject: 'Science', defaultClassroomType: 'Multi-Grade' };
    const DEFAULT_CONTEXT = { grade: 'Class 3-5', subject: 'Science', classroomType: 'Multi-Grade', issueType: '' };

    afterEach(() => {
      mockPreferences = {};
    });

    async function ask(text: string) {
      // Echo the sent language, as the server does when the message names no other one (it returns the language it answered in).
      askCoach.mockImplementationOnce(async (_query: string, language: string) => (
        { success: true, text: `Answer to ${text}`, language, context: {}, queryId: text }
      ));
      await fireEvent.changeText(screen.getByTestId('coach-composer-input'), text);
      await fireEvent.press(screen.getByTestId('coach-composer-send'));
      await waitFor(() => expect(screen.getByText(`Answer to ${text}`)).toBeTruthy());
    }

    // Any state change re-renders the screen, which is how a save on the Settings screen reaches it through useAuth.
    async function saveDefaults(preferences: Record<string, unknown>) {
      mockPreferences = preferences;
      await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'typing');
    }

    async function newChat(navigation: ReturnType<typeof makeNavigation>) {
      await openSidebar(navigation);
      await fireEvent.press(screen.getByTestId('sidebar-new-chat'));
    }

    it('the first question uses the saved defaults', async () => {
      mockPreferences = DEFAULTS;
      await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await ask('First');

      expect(askCoach).toHaveBeenLastCalledWith('First', 'hi', DEFAULT_CONTEXT);
    });

    it('New chat drops the last chat\'s panel choices and restores the saved defaults', async () => {
      mockPreferences = DEFAULTS;
      const navigation = await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await openContextMenu(navigation);
      await fireEvent.press(screen.getByLabelText('Grade'));
      await fireEvent.press(screen.getByText('Class 6-8'));
      await ask('First');
      expect(askCoach).toHaveBeenLastCalledWith('First', 'hi', expect.objectContaining({ grade: 'Class 6-8' }));

      await newChat(navigation);
      await ask('Second');

      expect(askCoach).toHaveBeenLastCalledWith('Second', 'hi', DEFAULT_CONTEXT);
    });

    it('a default saved while the chat is empty applies to it without a restart', async () => {
      await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await saveDefaults(DEFAULTS);
      await ask('First');

      expect(askCoach).toHaveBeenLastCalledWith('First', 'hi', DEFAULT_CONTEXT);
    });

    it('a default saved during a chat leaves that chat alone, then applies at New chat', async () => {
      const navigation = await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await ask('First');
      await saveDefaults(DEFAULTS);
      await ask('Second');
      expect(askCoach).toHaveBeenLastCalledWith('Second', 'en', expect.objectContaining({ grade: '', subject: '' }));

      await newChat(navigation);
      await ask('Third');

      expect(askCoach).toHaveBeenLastCalledWith('Third', 'hi', DEFAULT_CONTEXT);
    });

    it('a save that changes no default leaves unsent panel choices on an empty chat', async () => {
      const navigation = await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await openContextMenu(navigation);
      await fireEvent.press(screen.getByLabelText('Language'));
      await fireEvent.press(screen.getByText('हिंदी'));
      await fireEvent.press(screen.getByLabelText('Grade'));
      await fireEvent.press(screen.getByText('Class 3-5'));

      await saveDefaults({ defaultLanguage: '', defaultGrade: '', defaultSubject: '', defaultClassroomType: '' });
      await ask('First');

      expect(askCoach).toHaveBeenLastCalledWith('First', 'hi', expect.objectContaining({ grade: 'Class 3-5' }));
    });

    async function pickHindi(navigation: ReturnType<typeof makeNavigation>) {
      await openContextMenu(navigation);
      await fireEvent.press(screen.getByLabelText('Language'));
      await fireEvent.press(screen.getByText('हिंदी'));
    }

    it('a non-language default saved during a chat keeps the current language at New chat', async () => {
      mockPreferences = { defaultLanguage: 'en' };
      const navigation = await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await pickHindi(navigation);
      await ask('First');
      await saveDefaults({ defaultLanguage: 'en', defaultSubject: 'Science' });
      await newChat(navigation);
      await ask('Second');

      expect(askCoach).toHaveBeenLastCalledWith('Second', 'hi', expect.objectContaining({ subject: 'Science' }));
    });

    it('a non-language default saved on an empty chat keeps an unsent language', async () => {
      const navigation = await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await pickHindi(navigation);
      await saveDefaults({ defaultSubject: 'Science' });
      await ask('First');

      expect(askCoach).toHaveBeenLastCalledWith('First', 'hi', expect.objectContaining({ subject: 'Science' }));
    });

    it('a language default saved on an empty chat keeps unsent context choices', async () => {
      const navigation = await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await openContextMenu(navigation);
      await fireEvent.press(screen.getByLabelText('Grade'));
      await fireEvent.press(screen.getByText('Class 3-5'));
      await saveDefaults({ defaultLanguage: 'hi' });
      await ask('First');

      expect(askCoach).toHaveBeenLastCalledWith('First', 'hi', expect.objectContaining({ grade: 'Class 3-5' }));
    });

    it('shows a saved grade that this app\'s list does not have', async () => {
      mockPreferences = { defaultGrade: 'Class 5' };
      const navigation = await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await openContextMenu(navigation);

      expect(screen.getByText('Class 5')).toBeTruthy();
    });
  });

  it('selecting a history item restores its language/context for the next question', async () => {
    const HIST_HINDI: HistoryItem = {
      ...HIST_1,
      language: 'hi',
      context: { grade: 'Class 3-5', subject: 'Mathematics' },
    };
    listHistory.mockResolvedValueOnce([HIST_HINDI]);
    askCoach.mockResolvedValueOnce({ success: true, text: 'A follow-up answer.', language: 'hi', context: {}, queryId: 'q11' });
    const navigation = await renderScreen();
    await waitFor(() => expect(listHistory).toHaveBeenCalled());

    await openSidebar(navigation);
    await fireEvent.press(screen.getByLabelText('How do I teach fractions?'));

    await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'A follow-up question');
    await fireEvent.press(screen.getByTestId('coach-composer-send'));

    await waitFor(() => expect(askCoach).toHaveBeenCalledWith(
      'A follow-up question',
      'hi',
      expect.objectContaining({ grade: 'Class 3-5', subject: 'Mathematics' })
    ));
  });

  describe('voice input (mic button)', () => {
    beforeEach(() => {
      useSpeechRecognitionEvent.mockClear();
      ExpoSpeechRecognitionModule.requestPermissionsAsync.mockReset();
      ExpoSpeechRecognitionModule.start.mockReset();
      ExpoSpeechRecognitionModule.stop.mockReset();
    });

    afterEach(() => {
      // Restore jest.setup.ts's default so the mic stays hidden for every
      // other describe block in this file.
      ExpoSpeechRecognitionModule.isRecognitionAvailable.mockReturnValue(false);
    });

    it('is hidden when the device has no speech recognizer available', async () => {
      ExpoSpeechRecognitionModule.isRecognitionAvailable.mockReturnValue(false);
      await act(async () => { await renderScreen(); });
      expect(screen.queryByTestId('coach-composer-voice')).toBeNull();
    });

    it('tapping the mic requests permission and starts recognition in the current language', async () => {
      ExpoSpeechRecognitionModule.isRecognitionAvailable.mockReturnValue(true);
      ExpoSpeechRecognitionModule.requestPermissionsAsync.mockResolvedValue({ granted: true });
      await act(async () => { await renderScreen(); });

      await fireEvent.press(screen.getByTestId('coach-composer-voice'));

      await waitFor(() => expect(ExpoSpeechRecognitionModule.start).toHaveBeenCalledWith(
        expect.objectContaining({ lang: 'en-US', continuous: false, interimResults: false })
      ));
    });

    it('appends a final transcript to whatever is already in the composer', async () => {
      ExpoSpeechRecognitionModule.isRecognitionAvailable.mockReturnValue(true);
      ExpoSpeechRecognitionModule.requestPermissionsAsync.mockResolvedValue({ granted: true });
      await act(async () => { await renderScreen(); });

      await fireEvent.changeText(screen.getByTestId('coach-composer-input'), 'How do I');
      await fireEvent.press(screen.getByTestId('coach-composer-voice'));
      await waitFor(() => expect(ExpoSpeechRecognitionModule.start).toHaveBeenCalled());

      await act(async () => {
        latestVoiceHandler('result')({ isFinal: true, results: [{ transcript: 'teach fractions' }] });
      });

      expect(screen.getByTestId('coach-composer-input').props.value).toBe('How do I teach fractions');
    });

    it('shows an alert and does not start recognition when permission is denied', async () => {
      ExpoSpeechRecognitionModule.isRecognitionAvailable.mockReturnValue(true);
      ExpoSpeechRecognitionModule.requestPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied' });
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await act(async () => { await renderScreen(); });

      await fireEvent.press(screen.getByTestId('coach-composer-voice'));

      await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
        'Microphone access needed',
        expect.any(String)
      ));
      expect(ExpoSpeechRecognitionModule.start).not.toHaveBeenCalled();
    });
  });

  // The server answers in a language requested in the message ("give me the answer in Hindi") and returns it; the
  // language follows so later turns keep it, unless the teacher changed it while the turn was in flight (as on the web).
  describe('follows the language the server answered in', () => {
    async function send(text: string) {
      await fireEvent.changeText(screen.getByTestId('coach-composer-input'), text);
      await fireEvent.press(screen.getByTestId('coach-composer-send'));
    }

    it('a requested language carries over to the next turn', async () => {
      askCoach.mockResolvedValueOnce({ success: true, text: 'उत्तर।', language: 'hi', context: {}, queryId: 'q1' });
      await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await send('Give me the answer in Hindi');
      await waitFor(() => expect(screen.getByText('उत्तर।')).toBeTruthy());
      expect(askCoach).toHaveBeenLastCalledWith('Give me the answer in Hindi', 'en', expect.anything());

      askCoach.mockResolvedValueOnce({ success: true, text: 'दूसरा उत्तर।', language: 'hi', context: {}, queryId: 'q2' });
      await send('And a follow-up');
      await waitFor(() => expect(askCoach).toHaveBeenLastCalledWith('And a follow-up', 'hi', expect.anything()));
    });

    it('an unknown language code is ignored', async () => {
      askCoach.mockResolvedValueOnce({ success: true, text: 'An answer.', language: 'xx', context: {}, queryId: 'q1' });
      await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await send('First');
      await waitFor(() => expect(screen.getByText('An answer.')).toBeTruthy());
      askCoach.mockResolvedValueOnce({ success: true, text: 'Another.', language: 'en', context: {}, queryId: 'q2' });
      await send('Second');
      await waitFor(() => expect(askCoach).toHaveBeenLastCalledWith('Second', 'en', expect.anything()));
    });

    it('a language change made while the turn was in flight wins', async () => {
      let resolveAsk: (v: unknown) => void = () => {};
      askCoach.mockReturnValueOnce(new Promise((resolve) => { resolveAsk = resolve; }));
      const navigation = await renderScreen();
      await waitFor(() => expect(listHistory).toHaveBeenCalled());

      await send('Give me the answer in Hindi');
      await openContextMenu(navigation);
      await fireEvent.press(screen.getByLabelText('Language'));
      await fireEvent.press(screen.getByText('বাংলা'));
      await act(async () => {
        resolveAsk({ success: true, text: 'উত্তর।', language: 'hi', context: {}, queryId: 'q1' });
      });
      await waitFor(() => expect(screen.getByText('উত্তর।')).toBeTruthy());

      askCoach.mockResolvedValueOnce({ success: true, text: 'Next.', language: 'bn', context: {}, queryId: 'q2' });
      await send('Next');
      await waitFor(() => expect(askCoach).toHaveBeenLastCalledWith('Next', 'bn', expect.anything()));
    });
  });
});

describe('HistorySidebar swipe-to-close gesture logic', () => {
  describe('shouldClaimSidebarSwipe', () => {
    it('claims a mostly-horizontal drag past the minimum distance', () => {
      expect(shouldClaimSidebarSwipe(-80, 5)).toBe(true);
    });

    it('does not claim a mostly-vertical drag (list scrolling)', () => {
      expect(shouldClaimSidebarSwipe(-10, 60)).toBe(false);
    });

    it('does not claim a drag that has barely moved yet', () => {
      expect(shouldClaimSidebarSwipe(-5, 0)).toBe(false);
    });

    it('does not claim a leftward drag that is not clearly more horizontal than vertical', () => {
      expect(shouldClaimSidebarSwipe(-20, -18)).toBe(false);
    });
  });

  describe('isSidebarCloseSwipe', () => {
    it('closes once dx passes the right-to-left threshold', () => {
      expect(isSidebarCloseSwipe(-61)).toBe(true);
      expect(isSidebarCloseSwipe(-200)).toBe(true);
    });

    it('does not close on a short drag below the threshold', () => {
      expect(isSidebarCloseSwipe(-20)).toBe(false);
      expect(isSidebarCloseSwipe(0)).toBe(false);
    });

    it('does not close on a left-to-right drag (opening direction, not closing)', () => {
      expect(isSidebarCloseSwipe(80)).toBe(false);
    });

    it('closes on a fast leftward fling even below the distance threshold', () => {
      expect(isSidebarCloseSwipe(-20, -0.6)).toBe(true);
    });

    it('does not close on a slow drag below the threshold', () => {
      expect(isSidebarCloseSwipe(-20, -0.1)).toBe(false);
    });
  });

  describe('isSidebarOpenSwipe', () => {
    it('opens once dx passes the left-to-right threshold', () => {
      expect(isSidebarOpenSwipe(61)).toBe(true);
      expect(isSidebarOpenSwipe(200)).toBe(true);
    });

    it('does not open on a short drag below the threshold', () => {
      expect(isSidebarOpenSwipe(20)).toBe(false);
      expect(isSidebarOpenSwipe(0)).toBe(false);
    });

    it('does not open on a right-to-left drag (closing direction, not opening)', () => {
      expect(isSidebarOpenSwipe(-80)).toBe(false);
    });

    it('opens on a fast rightward fling even below the distance threshold', () => {
      expect(isSidebarOpenSwipe(20, 0.6)).toBe(true);
    });

    it('does not open on a slow drag below the threshold', () => {
      expect(isSidebarOpenSwipe(20, 0.1)).toBe(false);
    });
  });

  describe('shouldClaimEdgeOpenSwipe', () => {
    it('claims a mostly-horizontal rightward drag past the minimum distance', () => {
      expect(shouldClaimEdgeOpenSwipe(80, 5)).toBe(true);
    });

    it('does not claim a mostly-vertical drag (list scrolling)', () => {
      expect(shouldClaimEdgeOpenSwipe(10, 60)).toBe(false);
    });

    it('does not claim a drag that has barely moved yet', () => {
      expect(shouldClaimEdgeOpenSwipe(5, 0)).toBe(false);
    });

    it('does not claim a leftward drag (that closes, it does not open)', () => {
      expect(shouldClaimEdgeOpenSwipe(-80, 5)).toBe(false);
    });
  });
});
