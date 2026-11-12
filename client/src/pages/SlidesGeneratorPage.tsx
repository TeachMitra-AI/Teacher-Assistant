// Teaching Slides generation page, /slides/new (docs/features/teaching-slides/README.md §6.3, Slice 3). One form for
// the three sources (a topic, one of the teacher's saved lesson plans, or textbook pages), then the deck in the slide
// editor (Slice 4a), a title and Save. Nothing is persisted until Save. `?from=<lessonPlanId>` opens with that plan
// chosen (the entry point for "Make slides from this").
// Every value here is re-validated by the server (generateSlides.js, slideDeckSchema.js); hiding a control is UX only.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker, useNavigate, useSearchParams } from 'react-router-dom';
import { Presentation, Sparkles, Loader2, Save, Camera, FileText, X, RotateCcw, ClipboardList } from 'lucide-react';
import TopBar from '../components/TopBar';
import SlideEditor from '../components/slides/SlideEditor';
import { useToast } from '../components/Toast';
import { useAuth } from '../auth';
import { usePreferences } from '../hooks/usePreferences';
import { listResources, MAX_LIST_LIMIT } from '../lib/resources';
import {
  SLIDE_LENGTHS, SLIDE_LENGTH_LABELS, SLIDE_INCLUDE_KEYS, SLIDE_INCLUDE_LABELS, DEFAULT_SLIDE_INCLUDE,
  generateSlides, generateSlidesFromPlan, generateSlidesFromPages, parseDeck, saveDeck, defaultDeckTitle,
  type SlideDeck, type SlideInclude, type SlideLength,
} from '../lib/slides';
import { describeIssue, toSaveDeck, validateDeck } from '../lib/slideEditor';
import { validateNewAttachments } from '../lib/attachmentValidation';
import { downscaleImage } from '../lib/imageDownscale';
import { ATTACHMENTS_ENABLED, ATTACHMENT_ACCEPT, GRADES, LANGUAGES, MAX_SOURCE_FILES, SUBJECTS } from '../config';
import { ApiError } from '../api';
import type { LibraryResource } from '../types';

type Source = 'topic' | 'lesson_plan' | 'pages';

// The pages source needs the server's attachment pipeline (ATTACHMENTS_ENABLED + SLIDES_ENABLED, D17); its client
// twin hides the choice when attachments are off.
const SOURCES: { value: Source; label: string; hint: string }[] = [
  { value: 'topic', label: 'Topic', hint: 'Type a topic and class' },
  { value: 'lesson_plan', label: 'Lesson plan', hint: 'From one of your saved plans' },
  ...(ATTACHMENTS_ENABLED ? [{ value: 'pages' as Source, label: 'Textbook pages', hint: 'Photos or a short PDF' }] : []),
];

const MAX_TOPIC = 200;
const UNSAVED_DECK_MESSAGE = 'Your edited slides are not saved. Leave without saving?';

interface GeneratedDeck {
  structured: string;
  deck: SlideDeck;
  requestId: string;
  /** The title suggested for this deck, so a title-only edit also counts as unsaved. */
  title: string;
}

export default function SlidesGeneratorPage({ preferences }: { preferences: ReturnType<typeof usePreferences> }) {
  const navigate = useNavigate();
  const { show } = useToast();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const fromPlanId = searchParams.get('from') ?? '';
  const defaults = user?.preferences ?? {};

  const [source, setSource] = useState<Source>(fromPlanId ? 'lesson_plan' : 'topic');
  const [topic, setTopic] = useState('');
  // Class and subject sent in a request override a lesson plan's own, so for that source they start blank ("use the
  // plan's"); the other sources start from the profile defaults.
  const [grade, setGrade] = useState(fromPlanId ? '' : defaults.defaultGrade ?? '');
  const [subject, setSubject] = useState(fromPlanId ? '' : defaults.defaultSubject ?? '');
  const [language, setLanguage] = useState(defaults.defaultLanguage ?? 'en');
  const [length, setLength] = useState<SlideLength>(10);
  const [include, setInclude] = useState<SlideInclude>(DEFAULT_SLIDE_INCLUDE);
  const [instructions, setInstructions] = useState('');

  // Lesson-plan source: the teacher's own plans, loaded the first time that source is chosen.
  const [plans, setPlans] = useState<LibraryResource[] | null>(null);
  const [plansError, setPlansError] = useState('');
  const [planId, setPlanId] = useState(fromPlanId);

  // Pages source: kept in memory only (for Regenerate), never saved. Same advisory checks as the Generator's picker.
  const [files, setFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickingRef = useRef(false);
  const [picking, setPicking] = useState(false);

  const [generating, setGenerating] = useState(false);
  // Synchronous twin of `generating`, so a double click can't send two requests (same reason as GeneratorPage).
  const generatingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const [error, setError] = useState('');

  const [result, setResult] = useState<GeneratedDeck | null>(null);
  // The deck as the teacher has edited it (starts as the generated one).
  const [edited, setEdited] = useState<SlideDeck | null>(null);
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  // Set just before navigating to the saved deck, so the unsaved-changes guard doesn't stop that navigation.
  const leavingRef = useRef(false);

  const dirty = useMemo(
    () => Boolean(result && edited && (title !== result.title || JSON.stringify(edited) !== JSON.stringify(result.deck))),
    [result, edited, title],
  );
  const issues = useMemo(() => (edited ? validateDeck(edited) : []), [edited]);

  // Leaving the page cancels a generation in flight; the server then stops its Gemini call.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Edited slides exist only in this page until Save: warn before a reload/close, and ask before in-app navigation
  // (the ResourceWorkspace pattern).
  useEffect(() => {
    if (!dirty) return undefined;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && !leavingRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(UNSAVED_DECK_MESSAGE)) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  useEffect(() => {
    if (source !== 'lesson_plan' || plans !== null) return undefined;
    let cancelled = false;
    // The server's maximum, not its default of 50, so a teacher with many plans can still reach older ones.
    listResources({ type: 'lesson_plan', limit: MAX_LIST_LIMIT })
      .then((list) => { if (!cancelled) setPlans(list); })
      .catch(() => {
        if (!cancelled) {
          setPlans([]);
          setPlansError('Could not load your lesson plans.');
        }
      });
    return () => { cancelled = true; };
  }, [source, plans]);

  function selectSource(next: Source) {
    if (next === source) return;
    if (next === 'lesson_plan') {
      setGrade('');
      setSubject('');
    } else if (source === 'lesson_plan') {
      setGrade((g) => g || defaults.defaultGrade || '');
      setSubject((s) => s || defaults.defaultSubject || '');
    }
    setSource(next);
  }

  async function handleFilesPicked(picked: File[]) {
    if (picked.length === 0 || pickingRef.current) return;
    pickingRef.current = true;
    setPicking(true);
    try {
      const processed = await Promise.all(picked.map(downscaleImage));
      const { accepted, error: batchError } = validateNewAttachments(files.map((f) => f.size), processed);
      const room = Math.max(0, MAX_SOURCE_FILES - files.length);
      const kept = accepted.slice(0, room);
      const messages = batchError ? [batchError] : [];
      if (accepted.length > kept.length) messages.push(`Only up to ${MAX_SOURCE_FILES} pages can be used at once.`);
      if (messages.length > 0) show(messages.join(' '), 'error');
      if (kept.length > 0) setFiles((prev) => [...prev, ...kept]);
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  }

  function validate(): string | null {
    if (source === 'lesson_plan' && !planId) return 'Choose a lesson plan';
    if (source === 'pages' && files.length === 0) return 'Add at least one textbook page';
    if (source !== 'lesson_plan' && !topic.trim()) {
      return source === 'pages' ? 'Please enter the chapter or topic name' : 'Please enter a topic';
    }
    return null;
  }

  async function handleGenerate(e?: FormEvent) {
    e?.preventDefault();
    if (generatingRef.current) return;
    const problem = validate();
    if (problem) {
      show(problem, 'error');
      return;
    }
    if (dirty && !window.confirm('Regenerating will replace your edited slides. Continue?')) return;

    generatingRef.current = true;
    setGenerating(true);
    setError('');
    const controller = new AbortController();
    abortRef.current = controller;

    const common = {
      grade: grade.trim() || undefined,
      subject: subject.trim() || undefined,
      language,
      length,
      include,
      instructions: instructions.trim() || undefined,
    };
    try {
      let response;
      if (source === 'lesson_plan') {
        response = await generateSlidesFromPlan(
          { ...common, resourceId: planId, ...(topic.trim() ? { topic: topic.trim() } : {}) },
          controller.signal,
        );
      } else if (source === 'pages') {
        response = await generateSlidesFromPages({ ...common, topic: topic.trim() }, files, controller.signal);
      } else {
        response = await generateSlides({ ...common, topic: topic.trim() }, controller.signal);
      }
      const deck = parseDeck(response.structured);
      if (!deck) {
        setError('The slides could not be shown. Please try again.');
        return;
      }
      const suggestedTitle = defaultDeckTitle(deck.meta.topic, deck.meta.grade);
      setResult({ structured: response.structured, deck, requestId: response.requestId, title: suggestedTitle });
      setEdited(deck);
      setTitle(suggestedTitle);
    } catch (err) {
      if (controller.signal.aborted) {
        show('Generation cancelled', 'info');
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not generate the slides. Please try again.');
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      generatingRef.current = false;
      setGenerating(false);
    }
  }

  async function handleSave() {
    if (!result || !edited || saving) return;
    if (!title.trim()) {
      show('Please enter a title', 'error');
      return;
    }
    if (issues.length > 0) {
      show(describeIssue(edited, issues[0]), 'error');
      return;
    }
    setSaving(true);
    try {
      const saved = await saveDeck(title, JSON.stringify(toSaveDeck(edited)));
      show('Saved to your library', 'success');
      leavingRef.current = true;
      navigate(`/library/${saved.id}`);
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  }

  const topicLabel = source === 'pages' ? 'Chapter / topic name' : source === 'lesson_plan' ? 'Topic (optional)' : 'Topic';
  const topicRequired = source !== 'lesson_plan';

  return (
    <div className="page">
      <TopBar preferences={preferences} />

      <main className="generator-main">
        <nav className="generator-mode-switch" aria-label="What to create">
          <Link to="/generator" className="generator-mode-link">
            <ClipboardList size={16} aria-hidden="true" /> Quiz &amp; Worksheet
          </Link>
          <span className="generator-mode-link active" aria-current="page">
            <Presentation size={16} aria-hidden="true" /> Teaching Slides
          </span>
        </nav>

        <header className="generator-header">
          <h1 className="generator-title">
            <Presentation size={22} aria-hidden="true" /> Teaching Slides
          </h1>
          <p className="generator-subtitle">
            Make a short, classroom-ready slide deck, review it, then save it to your Library.
          </p>
        </header>

        <form className="generator-form" onSubmit={handleGenerate}>
          <fieldset className="generator-fieldset">
            <legend className="ws-label">Make slides from</legend>
            <div className="generator-format-row" role="radiogroup" aria-label="Make slides from">
              {SOURCES.map((s) => (
                <button
                  type="button"
                  key={s.value}
                  role="radio"
                  aria-checked={source === s.value}
                  className={`generator-format-card${source === s.value ? ' active' : ''}`}
                  onClick={() => selectSource(s.value)}
                  disabled={generating}
                >
                  <span className="generator-format-label">{s.label}</span>
                  <span className="generator-format-hint">{s.hint}</span>
                </button>
              ))}
            </div>
          </fieldset>

          {source === 'lesson_plan' && (
            <label className="ws-field generator-instructions">
              <span className="ws-label">Lesson plan <span className="generator-req" aria-hidden="true">*</span></span>
              {plans === null ? (
                <span className="slides-hint">Loading your lesson plans…</span>
              ) : plans.length === 0 ? (
                <span className="slides-hint">
                  {plansError || 'You have no saved lesson plans yet. Save one from Classroom Mode, or make slides from a topic.'}
                </span>
              ) : (
                <>
                  <select value={planId} onChange={(e) => setPlanId(e.target.value)} aria-label="Lesson plan (required)">
                    <option value="">Choose a lesson plan</option>
                    {/* A ?from= id that isn't in the list (older, deleted, or not this teacher's) stays selectable; the server answers 404 if needed. */}
                    {planId && !plans.some((p) => p.id === planId) && <option value={planId}>Selected lesson plan</option>}
                    {plans.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                  {plans.length >= MAX_LIST_LIMIT && (
                    <span className="slides-hint">
                      Showing your {MAX_LIST_LIMIT} most recently updated plans.
                    </span>
                  )}
                </>
              )}
            </label>
          )}

          {source === 'pages' && (
            <div className="ws-field generator-source">
              <span className="ws-label">Textbook pages <span className="generator-req" aria-hidden="true">*</span></span>
              <p className="generator-source-hint">
                Add up to {MAX_SOURCE_FILES} photos of your textbook pages, or a short PDF. Every slide will come from these pages.
              </p>
              {files.length > 0 && (
                <ul className="attachment-tray-chips generator-source-chips" aria-label="Textbook pages">
                  {files.map((file, i) => (
                    <li key={`${file.name}-${i}`} className="attachment-chip" title={file.name}>
                      {file.type === 'application/pdf'
                        ? <FileText size={14} className="attachment-chip-icon" aria-hidden="true" />
                        : <Camera size={14} className="attachment-chip-icon" aria-hidden="true" />}
                      <span className="attachment-chip-name">{file.name}</span>
                      <button
                        type="button"
                        className="attachment-chip-remove"
                        aria-label={`Remove ${file.name}`}
                        disabled={generating}
                        onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {files.length < MAX_SOURCE_FILES && (
                <button
                  type="button"
                  className="btn-outline generator-source-add"
                  disabled={generating || picking}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={16} aria-hidden="true" />
                  {files.length === 0 ? 'Add textbook pages' : 'Add another page'}
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept={ATTACHMENT_ACCEPT}
                multiple
                hidden
                aria-hidden="true"
                tabIndex={-1}
                data-testid="slides-file-input"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  void handleFilesPicked(picked);
                }}
              />
            </div>
          )}

          <div className="generator-grid">
            <label className="ws-field">
              <span className="ws-label">
                {topicLabel} {topicRequired && <span className="generator-req" aria-hidden="true">*</span>}
              </span>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                maxLength={MAX_TOPIC}
                required={topicRequired}
                placeholder={source === 'pages' ? 'e.g. Chapter 4: Fractions' : source === 'lesson_plan' ? "Leave blank to use the plan's title" : 'e.g. Photosynthesis, Fractions'}
                aria-label={topicRequired ? `${topicLabel} (required)` : topicLabel}
              />
            </label>
            <label className="ws-field">
              <span className="ws-label">Class</span>
              <select value={grade} onChange={(e) => setGrade(e.target.value)}>
                <option value="">{source === 'lesson_plan' ? "Use the plan's class" : 'Select class'}</option>
                {grade && !GRADES.includes(grade) && <option value={grade}>{grade}</option>}
                {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            <label className="ws-field">
              <span className="ws-label">Subject</span>
              <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                <option value="">{source === 'lesson_plan' ? "Use the plan's subject" : 'Select subject'}</option>
                {subject && !SUBJECTS.includes(subject) && <option value={subject}>{subject}</option>}
                {SUBJECTS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="ws-field">
              <span className="ws-label">Language</span>
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </label>
            <label className="ws-field">
              <span className="ws-label">Length</span>
              <select value={length} onChange={(e) => setLength(Number(e.target.value) as SlideLength)}>
                {SLIDE_LENGTHS.map((n) => <option key={n} value={n}>{SLIDE_LENGTH_LABELS[n]}</option>)}
              </select>
            </label>
          </div>

          <fieldset className="generator-fieldset slides-include">
            <legend className="ws-label">Include</legend>
            <div className="slides-include-grid">
              {SLIDE_INCLUDE_KEYS.map((key) => (
                <label key={key} className="slides-include-option">
                  <input
                    type="checkbox"
                    checked={include[key]}
                    onChange={(e) => setInclude((prev) => ({ ...prev, [key]: e.target.checked }))}
                  />
                  {SLIDE_INCLUDE_LABELS[key]}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="ws-field generator-instructions">
            <span className="ws-label">Extra instructions (optional)</span>
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              maxLength={1000}
              rows={2}
              placeholder="e.g. Use examples from village life"
            />
          </label>

          <div className="slides-generate-row">
            <button type="submit" className="btn-primary" disabled={generating || picking}>
              {generating
                ? <><Loader2 size={16} className="spin" aria-hidden="true" /> Making slides…</>
                : <><Sparkles size={16} aria-hidden="true" /> {result ? 'Regenerate' : 'Make slides'}</>}
            </button>
            {generating && (
              <button type="button" className="btn-outline" onClick={() => abortRef.current?.abort()}>
                <X size={16} aria-hidden="true" /> Cancel
              </button>
            )}
          </div>
          {generating && <p className="slides-hint" role="status">This usually takes 15–30 seconds.</p>}
        </form>

        {error && <div className="auth-error" role="alert">{error}</div>}

        {result && (
          // Hidden, not unmounted, while a new deck is being made: if that generation is cancelled or fails, the editor
          // (and the teacher's unsaved edits and undo history) is still here.
          <section className="slides-result" aria-label="Generated slides" hidden={generating}>
            {/* Keyed by the generation, so each new deck starts at slide 1 with a fresh undo history. */}
            <SlideEditor key={result.requestId} initialDeck={result.deck} onChange={setEdited} />
            {edited && issues.length > 0 && (
              <p className="slides-hint" role="status">Fix before saving: {describeIssue(edited, issues[0])}</p>
            )}
            <div className="slides-save-row">
              <label className="ws-field slides-title-field">
                <span className="ws-label">Title</span>
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} aria-label="Deck title" />
              </label>
              <button type="button" className="btn-primary" onClick={handleSave} disabled={saving || issues.length > 0}>
                {saving ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
                Save to Library
              </button>
              <button type="button" className="btn-outline" onClick={() => void handleGenerate()} disabled={saving}>
                <RotateCcw size={16} aria-hidden="true" /> Regenerate
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
