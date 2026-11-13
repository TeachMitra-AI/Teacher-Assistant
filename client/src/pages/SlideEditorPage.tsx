// Teaching Slides: edit a saved deck, /slides/:id/edit (Slice 4a, docs/features/teaching-slides/README.md §5.4). Loads
// the teacher's own deck (missing or not theirs: the server's 404), edits it in SlideEditor, and saves the title and the
// whole deck with PATCH. The server re-validates the deck and derives its text, class, subject and language; client
// checks are UX only.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Save } from 'lucide-react';
import TopBar from '../components/TopBar';
import SlideEditor from '../components/slides/SlideEditor';
import { useToast } from '../components/Toast';
import { usePreferences } from '../hooks/usePreferences';
import { getResource, updateResource } from '../lib/resources';
import { parseDeck, type SlideDeck } from '../lib/slides';
import { describeIssue, toSaveDeck, validateDeck } from '../lib/slideEditor';
import { ApiError } from '../api';

const UNSAVED_CHANGES_MESSAGE = 'You have unsaved changes. Leave without saving?';

interface Loaded {
  id: string;
  deck: SlideDeck;
}

export default function SlideEditorPage({ preferences }: { preferences: ReturnType<typeof usePreferences> }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { show } = useToast();

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // A resource that exists but isn't a deck this build can edit.
  const [notEditable, setNotEditable] = useState(false);

  const [edited, setEdited] = useState<SlideDeck | null>(null);
  const [title, setTitle] = useState('');
  // What was last loaded or saved, to tell whether anything is unsaved.
  const [savedJson, setSavedJson] = useState('');
  const [savedTitle, setSavedTitle] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!id) return undefined;
    setLoading(true);
    setError('');
    setNotEditable(false);
    getResource(id)
      .then((r) => {
        if (cancelled) return;
        const deck = r.type === 'slides' ? parseDeck(r.structured) : null;
        if (!deck) {
          setNotEditable(true);
          return;
        }
        setLoaded({ id: r.id, deck });
        setEdited(deck);
        setSavedJson(JSON.stringify(deck));
        setTitle(r.title);
        setSavedTitle(r.title);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError && err.status === 404 ? 'This resource no longer exists.' : 'Could not load this resource.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  const dirty = useMemo(
    () => Boolean(edited && (JSON.stringify(edited) !== savedJson || title !== savedTitle)),
    [edited, savedJson, title, savedTitle],
  );
  const issues = useMemo(() => (edited ? validateDeck(edited) : []), [edited]);
  const onChange = useCallback((deck: SlideDeck) => setEdited(deck), []);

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
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(UNSAVED_CHANGES_MESSAGE)) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  async function handleSave() {
    if (!loaded || !edited || saving) return;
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
      const structured = JSON.stringify(toSaveDeck(edited));
      const saved = await updateResource(loaded.id, { title: title.trim(), structured });
      // What the server stored is now the baseline; the editor keeps its undo history.
      setSavedJson(JSON.stringify(edited));
      setSavedTitle(title);
      if (saved.title !== title) {
        setTitle(saved.title);
        setSavedTitle(saved.title);
      }
      show('Changes saved', 'success');
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <TopBar preferences={preferences} />

      <main className="generator-main">
        <button type="button" className="btn-text resource-back" onClick={() => navigate(id ? `/library/${id}` : '/library')}>
          <ArrowLeft size={16} aria-hidden="true" /> Done
        </button>

        {loading && <div className="response-loading"><div className="spinner" /><p>Loading…</p></div>}

        {!loading && error && (
          <div className="resource-error">
            <p className="auth-error">{error}</p>
            <button type="button" className="btn-primary" onClick={() => navigate('/library')}>Back to Library</button>
          </div>
        )}

        {!loading && !error && notEditable && (
          <div className="resource-error">
            <p className="auth-error">This can&apos;t be edited as slides.</p>
            <Link className="btn-primary" to={`/library/${id}`}>Open it in the Library</Link>
          </div>
        )}

        {!loading && !error && loaded && edited && (
          <section className="slides-result" aria-label="Edit slides">
            <h1 className="generator-title">Edit slides</h1>
            <div className="slides-save-row">
              <label className="ws-field slides-title-field">
                <span className="ws-label">Title</span>
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} aria-label="Deck title" />
              </label>
              <button type="button" className="btn-primary" onClick={handleSave} disabled={saving || !dirty || issues.length > 0}>
                {saving ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
                Save
              </button>
            </div>
            {issues.length > 0 && (
              <p className="slides-hint" role="status">Fix before saving: {describeIssue(edited, issues[0])}</p>
            )}
            <SlideEditor key={loaded.id} initialDeck={loaded.deck} onChange={onChange} />
          </section>
        )}
      </main>
    </div>
  );
}
