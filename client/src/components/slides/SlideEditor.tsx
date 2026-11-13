// Teaching Slides structured editor (Slice 4a, docs/features/teaching-slides/README.md §6.4, §6.6, D2): a filmstrip,
// the selected slide drawn by SlideView (the same renderer as everywhere else, D3) and a form for that slide's layout.
// The teacher edits words, layouts and order, never positions. State lives in lib/slideEditor.ts; the parent page owns
// the title and Save and hears about every change through onChange.
// No HTML is rendered here: inputs hold plain values, and slide text reaches the DOM only through SlideView.
import { useEffect, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Redo2, Sparkles, Trash2, Undo2, Wand2, X } from 'lucide-react';
import SlideView from './SlideView';
import SlideAssistDialog, { type AssistStatus } from './SlideAssistDialog';
import ConfirmDialog from '../ConfirmDialog';
import { ApiError } from '../../api';
import { SLIDE_THEMES, assistSlide, type Slide, type SlideAssistAction, type SlideDeck, type SlideTheme } from '../../lib/slides';
import {
  LAYOUT_LABELS, LAYOUT_RULES, MAX_ANSWER, MAX_BODY, MAX_BULLET, MAX_BULLETS, MAX_NOTES, MAX_OPTION, MAX_OPTIONS,
  MAX_QUESTION_PROMPT, MAX_SLIDE_TITLE, MIN_OPTIONS, QUESTION_TYPE_LABELS, SLIDE_QUESTION_TYPES, THEME_LABELS,
  canDuplicate, canRemove, initEditor, layoutsFor, slideEditorReducer, toSaveDeck, validateDeck,
  type EditorAction,
} from '../../lib/slideEditor';

interface AssistState {
  action: SlideAssistAction;
  slideId: string;
  status: AssistStatus;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const isTextTarget = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

interface SlideEditorProps {
  initialDeck: SlideDeck;
  /** Called with the current deck after every change. */
  onChange: (deck: SlideDeck) => void;
}

export default function SlideEditor({ initialDeck, onChange }: SlideEditorProps) {
  const [state, dispatch] = useReducer(slideEditorReducer, initialDeck, initEditor);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const deck = state.present;
  const index = Math.max(0, deck.slides.findIndex((s) => s.id === state.selectedId));
  const slide = deck.slides[index];
  const total = deck.slides.length;
  const deckIssues = validateDeck(deck);
  const issues = deckIssues.filter((i) => i.slideId === slide.id);

  useEffect(() => { onChange(deck); }, [deck, onChange]);

  // Per-slide AI assist. The dialog opens at once and is modal, so the slide can't change while the request runs and
  // Apply can replace it whole. The server validates the deck again (and spends one budget unit, D18); the client check
  // that disables the buttons while the deck has problems is UX only.
  const [assist, setAssist] = useState<AssistState | null>(null);
  const assistAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => assistAbortRef.current?.abort(), []);

  async function startAssist(action: SlideAssistAction) {
    if (deckIssues.length > 0 || assistAbortRef.current) return;
    const slideId = slide.id;
    const controller = new AbortController();
    assistAbortRef.current = controller;
    setAssist({ action, slideId, status: { kind: 'working' } });
    let status: AssistStatus;
    try {
      status = { kind: 'preview', slide: await assistSlide(toSaveDeck(deck), slideId, action, controller.signal) };
    } catch (err) {
      status = { kind: 'error', message: err instanceof ApiError ? err.message : 'Could not revise the slide. Please try again.' };
    }
    // A reply that arrives after Cancel (or after a newer request) is dropped.
    if (assistAbortRef.current !== controller || controller.signal.aborted) return;
    assistAbortRef.current = null;
    setAssist({ action, slideId, status });
  }

  function closeAssist() {
    assistAbortRef.current?.abort();
    assistAbortRef.current = null;
    setAssist(null);
  }

  function applyAssist(revised: Slide) {
    if (assist) dispatch({ type: 'replaceSlide', id: assist.slideId, slide: revised });
    closeAssist();
  }

  const assistSlideNow = assist ? deck.slides.find((s) => s.id === assist.slideId) : undefined;
  const assistNumber = assist ? deck.slides.findIndex((s) => s.id === assist.slideId) + 1 : 0;

  // A confirmed delete removes the button that opened the dialog, so the dialog can't hand focus back to it. Put focus
  // on the now-selected slide instead, so keyboard users keep their place (and Ctrl+Z still reaches the editor).
  const rootRef = useRef<HTMLDivElement>(null);
  const focusAfterDeleteRef = useRef(false);
  useEffect(() => {
    if (!focusAfterDeleteRef.current) return;
    focusAfterDeleteRef.current = false;
    rootRef.current?.querySelector<HTMLElement>('.slide-editor-thumb.active')?.focus();
  }, [deck]);

  // Undo / redo keys work while focus is in the editor but not in a text field, whose own native undo they'd override.
  // React bubbles events out of portals, so keys pressed in the (portalled) delete dialog would reach this handler too:
  // only keys from elements actually inside the editor count.
  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextTarget(e.target)) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      dispatch({ type: 'undo' });
    } else if ((key === 'z' && e.shiftKey) || key === 'y') {
      e.preventDefault();
      dispatch({ type: 'redo' });
    }
  }

  const deleteIndex = pendingDelete ? deck.slides.findIndex((s) => s.id === pendingDelete) : -1;

  return (
    <div ref={rootRef} className="slide-editor" role="group" aria-label="Slide editor" tabIndex={-1} onKeyDown={handleKeyDown}>
      <div className="slide-editor-toolbar">
        <button type="button" className="btn-outline" onClick={() => dispatch({ type: 'undo' })} disabled={state.past.length === 0}>
          <Undo2 size={16} aria-hidden="true" /> Undo
        </button>
        <button type="button" className="btn-outline" onClick={() => dispatch({ type: 'redo' })} disabled={state.future.length === 0}>
          <Redo2 size={16} aria-hidden="true" /> Redo
        </button>
        <label>
          <span className="ws-label">Theme</span>
          <select value={deck.theme} onChange={(e) => dispatch({ type: 'setTheme', theme: e.target.value as SlideTheme })}>
            {SLIDE_THEMES.map((t) => <option key={t} value={t}>{THEME_LABELS[t]}</option>)}
          </select>
        </label>
      </div>

      <ol className="slide-editor-strip" aria-label="Slides">
        {deck.slides.map((s, i) => (
          <li key={s.id} className="slide-editor-item">
            <button
              type="button"
              className={`slide-editor-thumb${i === index ? ' active' : ''}`}
              onClick={() => dispatch({ type: 'select', id: s.id })}
              aria-label={`Edit slide ${i + 1}: ${s.title || 'Untitled'}`}
              aria-current={i === index ? 'true' : undefined}
            >
              <SlideView slide={s} theme={deck.theme} thumbnail />
              <span className="deck-viewer-thumb-number" aria-hidden="true">{i + 1}</span>
            </button>
            <span className="slide-editor-item-title" aria-hidden="true">{i + 1}. {s.title || 'Untitled'}</span>
            <div className="slide-editor-item-actions">
              <button type="button" className="icon-btn" aria-label={`Move slide ${i + 1} up`} disabled={i === 0}
                onClick={() => dispatch({ type: 'move', id: s.id, delta: -1 })}>
                <ArrowUp size={16} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn" aria-label={`Move slide ${i + 1} down`} disabled={i === total - 1}
                onClick={() => dispatch({ type: 'move', id: s.id, delta: 1 })}>
                <ArrowDown size={16} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn" aria-label={`Duplicate slide ${i + 1}`} disabled={!canDuplicate(deck, s.id)}
                onClick={() => dispatch({ type: 'duplicate', id: s.id })}>
                <Copy size={16} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn" aria-label={`Delete slide ${i + 1}`} disabled={!canRemove(deck)}
                onClick={() => setPendingDelete(s.id)}>
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ol>

      <div className="slide-editor-canvas">
        {/* The answer is shown while editing, so the teacher can check it. */}
        <SlideView slide={slide} theme={deck.theme} revealed label={`Slide ${index + 1} of ${total}`} />
      </div>

      <SlideFields
        key={slide.id}
        slide={slide}
        number={index + 1}
        dispatch={dispatch}
        issues={issues.map((i) => i.message)}
        assistBlocked={deckIssues.length > 0}
        onAssist={(action) => void startAssist(action)}
      />

      {assist && assistSlideNow && (
        <SlideAssistDialog
          action={assist.action}
          number={assistNumber}
          current={assistSlideNow}
          theme={deck.theme}
          status={assist.status}
          onApply={applyAssist}
          onCancel={closeAssist}
        />
      )}

      <ConfirmDialog
        open={deleteIndex >= 0}
        title={`Delete slide ${deleteIndex + 1}?`}
        body="You can bring it back with Undo until you leave this page."
        confirmLabel="Delete slide"
        tone="danger"
        onConfirm={() => {
          if (pendingDelete) {
            focusAfterDeleteRef.current = true;
            dispatch({ type: 'remove', id: pendingDelete });
          }
          setPendingDelete(null);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}

interface SlideFieldsProps {
  slide: Slide;
  number: number;
  dispatch: (action: EditorAction) => void;
  issues: string[];
  /** The deck has problems; the server would reject it, so assist waits until they're fixed. */
  assistBlocked: boolean;
  onAssist: (action: SlideAssistAction) => void;
}

function SlideFields({ slide, number, dispatch, issues, assistBlocked, onAssist }: SlideFieldsProps) {
  const allowed = LAYOUT_RULES[slide.layout].allowed;
  const id = slide.id;
  const bullets = slide.bullets ?? [];
  const q = slide.question;

  return (
    <section className="slide-editor-panel" aria-label={`Slide ${number} details`}>
      <label className="ws-field">
        <span className="ws-label">Layout</span>
        <select value={slide.layout} onChange={(e) => dispatch({ type: 'setLayout', id, layout: e.target.value as Slide['layout'] })}>
          {layoutsFor(slide).map((l) => <option key={l} value={l}>{LAYOUT_LABELS[l]}</option>)}
        </select>
      </label>
      <p className="slide-editor-note">Changing the layout can remove text this layout can&apos;t show. Undo brings it back.</p>

      <label className="ws-field">
        <span className="ws-label">Title</span>
        <input type="text" value={slide.title} maxLength={MAX_SLIDE_TITLE} aria-label="Slide title"
          onChange={(e) => dispatch({ type: 'setText', id, field: 'title', value: e.target.value })} />
      </label>

      {allowed.includes('body') && (
        <label className="ws-field">
          <span className="ws-label">{slide.layout === 'worked_example' ? 'Worked example' : 'Text'}</span>
          <textarea rows={3} value={slide.body ?? ''} maxLength={MAX_BODY} aria-label="Slide text"
            onChange={(e) => dispatch({ type: 'setText', id, field: 'body', value: e.target.value })} />
        </label>
      )}

      {allowed.includes('bullets') && (
        <fieldset className="ws-field slide-editor-list">
          <legend className="ws-label">{slide.layout === 'worked_example' ? 'Steps' : 'Points'}</legend>
          {bullets.map((b, i) => (
            <div key={i} className="slide-editor-list-row">
              <input type="text" value={b} maxLength={MAX_BULLET} aria-label={`Point ${i + 1}`}
                onChange={(e) => dispatch({ type: 'setBullet', id, index: i, value: e.target.value })} />
              <button type="button" className="icon-btn" aria-label={`Remove point ${i + 1}`}
                onClick={() => dispatch({ type: 'removeBullet', id, index: i })}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ))}
          {bullets.length < MAX_BULLETS && (
            <button type="button" className="btn-outline slide-editor-add" onClick={() => dispatch({ type: 'addBullet', id })}>
              <Plus size={15} aria-hidden="true" /> Add point
            </button>
          )}
        </fieldset>
      )}

      {allowed.includes('question') && q && (
        <fieldset className="ws-field slide-editor-list">
          <legend className="ws-label">Question</legend>
          <select value={q.type} aria-label="Question type"
            onChange={(e) => dispatch({ type: 'setQuestionType', id, questionType: e.target.value as typeof q.type })}>
            {SLIDE_QUESTION_TYPES.map((t) => <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>)}
          </select>
          <textarea rows={2} value={q.prompt} maxLength={MAX_QUESTION_PROMPT} aria-label="Question"
            onChange={(e) => dispatch({ type: 'setQuestionText', id, field: 'prompt', value: e.target.value })} />
          {q.options && q.options.map((o, i) => (
            <div key={i} className="slide-editor-list-row">
              <input type="text" value={o} maxLength={MAX_OPTION} aria-label={`Option ${OPTION_LETTERS[i]}`}
                onChange={(e) => dispatch({ type: 'setOption', id, index: i, value: e.target.value })} />
              <button type="button" className="icon-btn" aria-label={`Remove option ${OPTION_LETTERS[i]}`}
                disabled={q.options!.length <= MIN_OPTIONS} onClick={() => dispatch({ type: 'removeOption', id, index: i })}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ))}
          {q.options && q.options.length < MAX_OPTIONS && (
            <button type="button" className="btn-outline slide-editor-add" onClick={() => dispatch({ type: 'addOption', id })}>
              <Plus size={15} aria-hidden="true" /> Add option
            </button>
          )}
          <input type="text" value={q.answer} maxLength={MAX_ANSWER} aria-label="Answer"
            onChange={(e) => dispatch({ type: 'setQuestionText', id, field: 'answer', value: e.target.value })} />
        </fieldset>
      )}

      {slide.diagram && (
        <p className="slide-editor-note">This slide has a diagram, kept as it was generated.</p>
      )}

      <label className="ws-field">
        <span className="ws-label">Speaker notes</span>
        <textarea rows={3} value={slide.notes ?? ''} maxLength={MAX_NOTES} aria-label="Speaker notes"
          onChange={(e) => dispatch({ type: 'setText', id, field: 'notes', value: e.target.value })} />
      </label>

      <div className="slide-assist-group" role="group" aria-label={`AI help for slide ${number}`}>
        <span className="ws-label">AI help</span>
        <div className="slide-assist-buttons">
          <button type="button" className="btn-outline" disabled={assistBlocked} onClick={() => onAssist('simplify')}>
            <Wand2 size={15} aria-hidden="true" /> Simplify
          </button>
          <button type="button" className="btn-outline" disabled={assistBlocked} onClick={() => onAssist('regenerate')}>
            <Sparkles size={15} aria-hidden="true" /> Regenerate
          </button>
        </div>
        <p className="slide-editor-note">
          {assistBlocked ? 'Fix the problems in your slides first.' : 'Each uses 1 of your daily slide generations, even if you cancel.'}
        </p>
      </div>

      {issues.length > 0 && (
        <ul className="slide-editor-issues" aria-label={`Problems on slide ${number}`}>
          {issues.map((m) => <li key={m}>{m}</li>)}
        </ul>
      )}
    </section>
  );
}
