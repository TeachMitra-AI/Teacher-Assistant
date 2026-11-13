// Native Coach chat screen — the mobile-native redesign of
// client/src/pages/CoachPage.tsx's core question→answer loop, over the same
// POST /api/coach contract (docs/mobile-app-plan.md §26 Phase 4). Full
// rewrite per §9 (no salvageable web JSX); reused: the request/response
// contract (api/coach.ts), the Turn/CoachResponse/QueryContext types (Phase
// 1), and RunStatus's loading copy (lib/runStatus.ts, §23).
//
// The chat-history sidebar (HistorySidebar.tsx, opened from Header's
// hamburger icon) and the teaching-context menu (TeachingContextMenu.tsx,
// opened from Header's right-side icon) — both wired the same way, via
// navigation.setOptions in the useLayoutEffect below — were ported after
// Phase 4 shipped, as was edit-in-place on a sent message (handleEditTurn
// below, mirroring the web's own CoachPage.tsx one-for-one). File/photo
// attachments (POST /coach/attachment) and Classroom Mode were ported after
// that, mirroring the web's Composer/ClassroomSet. Voice input (the
// Composer's mic button, lib/useVoiceInput.ts) was ported after that, over
// expo-speech-recognition — the native speech module Expo Go can't load, so
// it needs the custom dev client this app already builds for other native
// modules (Google Sign-In, notifications). Still deferred: LaTeX math
// rendering and copy-to-clipboard on a sent message (needs expo-clipboard,
// not currently installed).
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View, FlatList, ScrollView, KeyboardAvoidingView, Platform, StyleSheet, Alert } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CoachStackParamList } from '../../navigation/types';
import { useAuth } from '../../auth/AuthContext';
import { useTheme } from '../../theme/ThemeContext';
import { spacing } from '../../theme/tokens';
import { ApiError } from '../../api/client';
import {
  askCoach, askCoachWithAttachments, sendCoachFeedback, listHistory, deleteHistoryItem, clearHistory,
} from '../../api/coach';
import { useHistoryOverrides } from '../../lib/useHistoryOverrides';
import { useRetryCountdown } from '../../lib/useRetryCountdown';
import { retryMessage } from '../../lib/retryCountdown';
import { useAttachments, type SelectedAttachment } from '../../lib/useAttachments';
import { useVoiceInput } from '../../lib/useVoiceInput';
import { ATTACHMENTS_ENABLED, CLASSROOM_MODE_ENABLED, LANGUAGES, SPEECH_LOCALE } from '../../config';
import { Header } from '../../components/Header';
import { EmptyState } from './EmptyState';
import { MessageBubble } from './MessageBubble';
import { Composer } from './Composer';
import { HistorySidebar } from './HistorySidebar';
import { TeachingContextMenu } from './TeachingContextMenu';
import type { AttachmentMeta, HistoryItem, QueryContext, TeacherPreferences, Turn } from '../../types';

const EMPTY_CONTEXT: QueryContext = { grade: '', subject: '', classroomType: '', issueType: '' };
// The language when the teacher has saved no default — matches the web.
const DEFAULT_LANGUAGE = 'en';
const HISTORY_LIMIT = 20;

// What a fresh chat starts from: the teacher's Settings defaults, same as the
// web's CoachPage. Focus (issueType) has no default.
function defaultContext(prefs: TeacherPreferences): QueryContext {
  return {
    grade: prefs.defaultGrade ?? '',
    subject: prefs.defaultSubject ?? '',
    classroomType: prefs.defaultClassroomType ?? '',
    issueType: '',
  };
}

function newTurnId(): string {
  return `t${Date.now()}${Math.random().toString(36).slice(2)}`;
}

type Props = NativeStackScreenProps<CoachStackParamList, 'Chat'>;

export function CoachScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const displayName = user?.displayName || user?.name || '';
  const { defaultLanguage, defaultGrade, defaultSubject, defaultClassroomType } = user?.preferences ?? {};

  const [turns, setTurns] = useState<Turn[]>([]);
  const [query, setQuery] = useState('');
  const listRef = useRef<FlatList<Turn>>(null);
  const isSubmitting = turns.some((t) => t.status === 'pending');

  // Every Gemini API key exhausted (see api/client.ts's ApiError.retryAt) —
  // blocks sending until the soonest key recovers, then clears itself
  // automatically (no auto-resend of what was typed; mirrors the web's
  // CoachPage.tsx aiCooldownUntil exactly).
  const [aiCooldownUntil, setAiCooldownUntil] = useState<number | null>(null);
  const { remainingMs: aiCooldownRemainingMs, ready: aiCooldownReady } = useRetryCountdown(aiCooldownUntil);
  useEffect(() => {
    // Synchronizing local state with the countdown hook's own ticking clock
    // reaching zero, not the synchronous-setState-during-render anti-pattern
    // this rule targets — see the fetch-on-mount effect below for the same
    // justification.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (aiCooldownUntil != null && aiCooldownReady) setAiCooldownUntil(null);
  }, [aiCooldownUntil, aiCooldownReady]);

  const attachments = useAttachments();
  // Classroom Mode (docs/classroom-mode.md) — plain component state,
  // deliberately NOT persisted, mirroring the web's CoachPage: resets to OFF
  // on a reload since this is the one mode where a single question costs
  // several model calls instead of one.
  const [classroomMode, setClassroomMode] = useState(false);

  const [language, setLanguage] = useState(defaultLanguage || DEFAULT_LANGUAGE);
  const voice = useVoiceInput(SPEECH_LOCALE[language] || 'en-US', (text) => {
    setQuery((q) => (q ? `${q} ${text}` : text));
  });
  const [context, setContext] = useState<QueryContext>(() => defaultContext({ defaultGrade, defaultSubject, defaultClassroomType }));
  const [contextMenuOpen, setContextMenuOpen] = useState(false);

  // Settings is a stack screen above this one, so this screen stays mounted
  // while it's open and the initial state above never re-reads a new save.
  // The context defaults and the language default are tracked separately, so
  // a change to one never overwrites the teacher's current choice of the
  // other. Each applies once the chat is empty: right away for an empty chat,
  // or at the next New chat for one with turns, which keeps its own context.
  // Unset and '' both mean "no default", so the keys treat them alike.
  const contextDefaultsKey = JSON.stringify([defaultGrade, defaultSubject, defaultClassroomType].map((v) => v ?? ''));
  const languageDefaultKey = defaultLanguage ?? '';
  const seenContextDefaultsRef = useRef(contextDefaultsKey);
  const seenLanguageDefaultRef = useRef(languageDefaultKey);
  const hasTurns = turns.length > 0;
  useEffect(() => {
    if (hasTurns) return;
    if (contextDefaultsKey !== seenContextDefaultsRef.current) {
      seenContextDefaultsRef.current = contextDefaultsKey;
      // Synchronizing with a save made on another screen, which can't be
      // derived during render: the teacher may also edit these values here.
      setContext(defaultContext({ defaultGrade, defaultSubject, defaultClassroomType }));
    }
    if (languageDefaultKey !== seenLanguageDefaultRef.current) {
      seenLanguageDefaultRef.current = languageDefaultKey;
      setLanguage(defaultLanguage || DEFAULT_LANGUAGE);
    }
  }, [contextDefaultsKey, languageDefaultKey, defaultLanguage, defaultGrade, defaultSubject, defaultClassroomType, hasTurns]);

  // Language isn't counted: it always has a value (defaults to English), so
  // it can never distinguish "set" from "unset" the way the other four can
  // — same reasoning as the web's TeachingContextMenu.
  const contextActiveCount = [context.grade, context.subject, context.classroomType, context.issueType].filter(Boolean).length;

  function setCtx(key: keyof QueryContext, value: string) {
    setContext((c) => ({ ...c, [key]: value }));
  }

  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const {
    isPinned, titleFor, pinnedIds, togglePin,
    rename: renameHistoryItem, forget: forgetHistoryItem,
  } = useHistoryOverrides(history);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const queries = await listHistory(HISTORY_LIMIT);
      // Defensive against a response shape that doesn't include `queries`
      // (listHistory would then resolve to undefined rather than throw) —
      // this array is handed straight to a .filter()/.map() below.
      setHistory(Array.isArray(queries) ? queries : []);
    } catch {
      // History is non-critical; fail quietly — same as the web sidebar's
      // loadHistory.
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    // Standard fetch-on-mount pattern — see useClassListScreen.ts's
    // identical, already-documented case.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadHistory();
  }, [loadHistory]);

  const openSidebar = useCallback(() => setSidebarOpen(true), []);
  const openContextMenu = useCallback(() => setContextMenuOpen(true), []);

  // Header is rendered by the navigator (CoachStack's `header` option), not
  // as this screen's child, so the sidebar-open/context-menu-open handlers
  // have to reach it via setOptions — same pattern StudentsScreen.tsx uses
  // for its dynamic headerRight.
  useLayoutEffect(() => {
    navigation.setOptions({
      header: () => (
        <Header
          variant="coach"
          onMenuPress={openSidebar}
          onContextPress={openContextMenu}
          contextActiveCount={contextActiveCount}
        />
      ),
    });
  }, [navigation, openSidebar, openContextMenu, contextActiveCount]);

  function scrollToEnd() {
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
  }

  async function runTurn(id: string, queryText: string, lang: string, ctx: QueryContext, classroom = false) {
    try {
      // Only passed as a 4th argument when actually on — an ordinary turn
      // calls askCoach exactly as it always has (mirrors the web's runTurn,
      // which only adds `classroomMode` to the request body when true).
      const res = classroom ? await askCoach(queryText, lang, ctx, true) : await askCoach(queryText, lang, ctx);
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, status: 'done', response: res, rating: null } : t)));
      // The server answers in a language the teacher asked for in the message ("give me the answer in Hindi") and returns
      // it; follow it so the next turns keep it (mirrors the web's runTurn). Not if the teacher changed the language while
      // this turn was in flight.
      if (res.language !== lang && LANGUAGES.some((l) => l.value === res.language)) {
        setLanguage((current) => (current === lang ? res.language : current));
      }
      void loadHistory();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Failed to get a response. Please try again.';
      const errorIsNetwork = err instanceof ApiError && err.status === 0;
      const retryAt = err instanceof ApiError && err.code === 'RATE_LIMITED' ? err.retryAt : undefined;
      if (retryAt != null) setAiCooldownUntil(retryAt);
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, status: 'error', error: message, errorIsNetwork, retryAt } : t)));
    } finally {
      scrollToEnd();
    }
  }

  function submitTurn(queryText: string, lang: string, ctx: QueryContext) {
    const id = newTurnId();
    const classroom = CLASSROOM_MODE_ENABLED && classroomMode;
    setTurns((ts) => [
      ...ts,
      {
        id,
        query: queryText,
        language: lang,
        context: ctx,
        status: 'pending',
        rating: null,
        classroomMode: classroom,
        startedAt: Date.now(),
      },
    ]);
    scrollToEnd();
    void runTurn(id, queryText, lang, ctx, classroom);
  }

  // The multimodal-attachment sibling of runTurn/submitTurn — a SEPARATE path
  // (POST /api/coach/attachment) rather than a branch inside the two
  // functions above, mirroring the web's runTurnWithAttachments/
  // submitTurnWithAttachments (see docs/multimodal-attachments-architecture.md).
  // ALL files go in ONE request, not one per file.
  async function runTurnWithAttachments(
    id: string,
    queryText: string,
    lang: string,
    files: { uri: string; name: string; mimeType: string }[]
  ) {
    try {
      const res = await askCoachWithAttachments(queryText, lang, files);
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, status: 'done', response: res, rating: null } : t)));
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Failed to get a response. Please try again.';
      const errorIsNetwork = err instanceof ApiError && err.status === 0;
      const retryAt = err instanceof ApiError && err.code === 'RATE_LIMITED' ? err.retryAt : undefined;
      if (retryAt != null) setAiCooldownUntil(retryAt);
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, status: 'error', error: message, errorIsNetwork, retryAt } : t)));
    } finally {
      scrollToEnd();
    }
  }

  function submitTurnWithAttachments(queryText: string, lang: string, selected: SelectedAttachment[]) {
    const id = newTurnId();
    const meta: AttachmentMeta[] = selected.map((a) => ({ name: a.name, kind: a.kind }));
    // No `context` is sent — the attachment endpoint has no grade/subject
    // fields (unlike /coach); EMPTY_CONTEXT here only satisfies Turn's type.
    setTurns((ts) => [
      ...ts,
      { id, query: queryText, language: lang, context: EMPTY_CONTEXT, status: 'pending', rating: null, attachments: meta, startedAt: Date.now() },
    ]);
    scrollToEnd();
    void runTurnWithAttachments(
      id,
      queryText,
      lang,
      selected.map((a) => ({ uri: a.uri, name: a.name, mimeType: a.mimeType }))
    );
  }

  function handleSubmit() {
    const trimmed = query.trim();
    if (!trimmed) return;
    const pendingAttachments = attachments.attachments;
    setQuery('');

    // An attachment-bearing message goes straight to the attachment endpoint
    // — mirrors the web's handleSubmit (see runTurnWithAttachments's comment
    // for why this skips the ordinary /coach path entirely).
    if (ATTACHMENTS_ENABLED && pendingAttachments.length > 0) {
      attachments.clear();
      submitTurnWithAttachments(trimmed, language, pendingAttachments);
      return;
    }

    submitTurn(trimmed, language, context);
  }

  function handleRetry(turn: Turn) {
    // The files themselves are never kept once a turn is submitted (mirrors
    // the web's handleRetry) — a blind retry would silently ask about "these
    // files" with nothing attached, so ask the teacher to re-attach instead.
    if (turn.attachments && turn.attachments.length > 0) {
      Alert.alert('Attachments needed', 'To retry, please re-attach the file(s) and ask again.');
      return;
    }
    setTurns((ts) => ts.map((t) => (t.id === turn.id ? { ...t, status: 'pending', error: undefined, startedAt: Date.now() } : t)));
    // A retry repeats the request exactly as it was first submitted — the
    // turn's own snapshotted language/context/classroomMode, not whatever
    // the teaching-context menu or the mode selector currently hold (mirrors
    // the web's handleRetry).
    void runTurn(turn.id, turn.query, turn.language, turn.context, turn.classroomMode ?? false);
  }

  // Edit-and-resubmit a sent prompt (MessageBubble's Edit action). Updates
  // the SAME turn in place — same id, same snapshotted language/context/
  // classroomMode it was first submitted with — rather than appending a new
  // one, so the thread never grows a duplicate message. Mirrors handleRetry
  // above, just with the query text also changing (mirrors the web's
  // handleEditTurn).
  function handleEditTurn(turnId: string, newQuery: string) {
    const turn = turns.find((t) => t.id === turnId);
    if (!turn) return;
    setTurns((ts) => ts.map((t) => (t.id === turnId
      ? { ...t, query: newQuery, status: 'pending', error: undefined, response: undefined, rating: null, restored: false, startedAt: Date.now() }
      : t)));
    scrollToEnd();
    void runTurn(turnId, newQuery, turn.language, turn.context, turn.classroomMode ?? false);
  }

  async function handleFeedback(turnId: string, rating: 'helpful' | 'not_helpful') {
    const turn = turns.find((t) => t.id === turnId);
    const queryId = turn?.response?.queryId;
    if (!queryId) return;
    setTurns((ts) => ts.map((t) => (t.id === turnId ? { ...t, rating } : t)));
    try {
      await sendCoachFeedback(queryId, rating);
    } catch {
      // Rollback on failure — no toast system exists on mobile yet (that's a
      // web-only affordance, client/src/components/Toast.tsx); silently
      // reverting the optimistic state is the honest fallback.
      setTurns((ts) => ts.map((t) => (t.id === turnId ? { ...t, rating: null } : t)));
    }
  }

  function handleNewChat() {
    setTurns([]);
    setQuery('');
    // A new conversation must not inherit the previous one's remembered
    // grade/subject/classroom/focus — a stale slot produces a confident,
    // wrong answer — so it starts from the teacher's saved defaults (mirrors
    // the web's handleNewChat). Language is left alone, same as the web,
    // unless the language default changed during the chat, which the sync
    // effect above applies once — and so is `classroomMode`: the web's own
    // handleNewChat does not reset it either, since it is a conversation-
    // level tool choice, not part of the previous chat's remembered state.
    setContext(defaultContext({ defaultGrade, defaultSubject, defaultClassroomType }));
    attachments.clear();
    setSidebarOpen(false);
  }

  function selectHistory(item: HistoryItem) {
    const mergedContext = { ...EMPTY_CONTEXT, ...item.context };
    setTurns([{
      id: item.id,
      query: item.query,
      language: item.language,
      context: mergedContext,
      status: 'done',
      rating: item.rating,
      // Reopening a chat must not spend model calls — the answer is restored
      // as-is (D24's `restored` flag, mirrored from the web).
      restored: true,
      response: {
        success: true,
        text: item.text,
        language: item.language,
        context: item.context,
        queryId: item.id,
        ...(item.classroom ? { classroom: item.classroom } : {}),
      },
    }]);
    // The reopened chat's own language/context become the live state too,
    // so a NEW question asked right after continues in the same language/
    // context rather than silently reverting to the default (mirrors the
    // web's selectHistory).
    setLanguage(item.language);
    setContext(mergedContext);
    setQuery('');
    setSidebarOpen(false);
    scrollToEnd();
  }

  async function handleDeleteHistory(item: HistoryItem) {
    const previous = history;
    setHistory((h) => h.filter((x) => x.id !== item.id));
    try {
      await deleteHistoryItem(item.id);
      forgetHistoryItem(item.id);
    } catch {
      setHistory(previous); // rollback on failure
    }
  }

  async function handleClearHistory() {
    if (history.length === 0) return;
    const previous = history;
    setHistory([]);
    try {
      await clearHistory();
    } catch {
      setHistory(previous); // rollback on failure
    }
  }

  const activeHistoryId = turns.length === 1 ? turns[0].response?.queryId ?? null : null;

  return (
    <>
      <KeyboardAvoidingView
        style={[styles.flex, { backgroundColor: colors.bg }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {turns.length === 0 ? (
          <ScrollView contentContainerStyle={styles.emptyContainer} testID="coach-empty-state" keyboardShouldPersistTaps="handled">
            <EmptyState name={displayName} onPickPrompt={setQuery} />
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            data={turns}
            keyExtractor={(t) => t.id}
            renderItem={({ item }) => (
              <MessageBubble turn={item} onRetry={handleRetry} onFeedback={handleFeedback} onEdit={handleEditTurn} />
            )}
            contentContainerStyle={styles.list}
            onContentSizeChange={scrollToEnd}
            testID="coach-message-list"
          />
        )}
        <View style={{ paddingBottom: insets.bottom }}>
          <Composer
            value={query}
            onChange={setQuery}
            onSubmit={handleSubmit}
            loading={isSubmitting || (aiCooldownUntil != null && !aiCooldownReady)}
            cooldownMessage={aiCooldownUntil != null && !aiCooldownReady ? retryMessage(aiCooldownRemainingMs) : undefined}
            attachments={attachments}
            voice={voice}
            classroomMode={classroomMode}
            onClassroomModeChange={setClassroomMode}
          />
        </View>
      </KeyboardAvoidingView>

      <HistorySidebar
        visible={sidebarOpen}
        items={history}
        loading={historyLoading}
        activeId={activeHistoryId}
        isPinned={isPinned}
        titleFor={titleFor}
        pinnedIds={pinnedIds}
        onTogglePin={togglePin}
        onRename={renameHistoryItem}
        onClose={() => setSidebarOpen(false)}
        onOpen={openSidebar}
        onNewChat={handleNewChat}
        onSelect={selectHistory}
        onDelete={handleDeleteHistory}
        onClearAll={handleClearHistory}
      />

      <TeachingContextMenu
        visible={contextMenuOpen}
        onClose={() => setContextMenuOpen(false)}
        language={language}
        onLanguageChange={setLanguage}
        context={context}
        onContextChange={setCtx}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: spacing.lg, gap: spacing.lg },
  emptyContainer: { flexGrow: 1 },
});
