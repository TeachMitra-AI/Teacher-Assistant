import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Trash2, Pencil, Copy, Presentation, Play } from 'lucide-react';
import TopBar from '../components/TopBar';
import DeckViewer from '../components/slides/DeckViewer';
import { useToast } from '../components/Toast';
import { usePreferences } from '../hooks/usePreferences';
import { formatResponse } from '../lib/format';
import { getResource, deleteResource } from '../lib/resources';
import { duplicateDeck, parseDeck } from '../lib/slides';
import { resourceTypeMeta, SLIDES_ENABLED } from '../config';
import { ApiError } from '../api';
import type { LibraryResource } from '../types';

// Teaching Slides presenter (Slice 5a): loaded only when a teacher presents, so the viewer's chunk doesn't carry it.
const PresentMode = lazy(() => import('../components/slides/PresentMode'));

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ResourceView({ preferences }: { preferences: ReturnType<typeof usePreferences> }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { show } = useToast();

  const [resource, setResource] = useState<LibraryResource | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!id) return;
    setLoading(true);
    setError('');
    getResource(id)
      .then((r) => { if (!cancelled) setResource(r); })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError && err.status === 404 ? 'This resource no longer exists.' : 'Could not load this resource.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  async function handleDelete() {
    if (!resource) return;
    const confirmed = window.confirm(`Delete “${resource.title}”? This cannot be undone.`);
    if (!confirmed) return;
    try {
      await deleteResource(resource.id);
      show('Resource deleted', 'success');
      navigate('/library');
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not delete', 'error');
    }
  }

  const [presenting, setPresenting] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  async function handleDuplicate() {
    if (!resource || duplicating) return;
    setDuplicating(true);
    try {
      const copy = await duplicateDeck(resource);
      show('Copy saved to your library', 'success');
      navigate(`/library/${copy.id}`);
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not duplicate', 'error');
    } finally {
      setDuplicating(false);
    }
  }

  const TypeIcon = resource ? resourceTypeMeta(resource.type).icon : null;
  // A deck this build can't read (malformed, or a newer version) falls back to its server-rendered Markdown below.
  // Memoized: parseDeck returns a new object every call, and SlideView's text auto-fit restarts whenever its slide
  // object changes, so a page re-render (e.g. Duplicate in progress) would otherwise redo the fit for every slide.
  const deck = useMemo(
    () => (resource?.type === 'slides' ? parseDeck(resource.structured) : null),
    [resource],
  );

  return (
    <div className="page">
      <TopBar preferences={preferences} />

      <main className="resource-main">
        <button type="button" className="btn-text resource-back" onClick={() => navigate('/library')}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to Library
        </button>

        {loading && (
          <div className="response-loading"><div className="spinner" /><p>Loading…</p></div>
        )}

        {!loading && error && (
          <div className="resource-error">
            <p className="auth-error">{error}</p>
            <button type="button" className="btn-primary" onClick={() => navigate('/library')}>Back to Library</button>
          </div>
        )}

        {!loading && !error && resource && (
          <article className="resource-doc">
            <header className={`resource-doc-header${deck ? ' resource-doc-header-deck' : ''}`}>
              <div className="resource-doc-heading">
                {TypeIcon && (
                  <span className="resource-doc-type">
                    <TypeIcon size={15} aria-hidden="true" />
                    {resourceTypeMeta(resource.type).label}
                  </span>
                )}
                <h1 className="resource-doc-title">{resource.title}</h1>
                <p className="resource-doc-meta">
                  {[resource.grade, resource.subject].filter(Boolean).join(' · ')}
                  {(resource.grade || resource.subject) && ' • '}
                  Updated {formatDate(resource.updatedAt)}
                </p>
              </div>
              <div className="resource-doc-actions">
                {/* Present (Slice 5a) makes no request, so nothing server-side gates it; it is hidden with the feature
                    off only to match Edit and Duplicate (the flag is the feature's kill switch). */}
                {deck && SLIDES_ENABLED && (
                  <button type="button" className="btn-primary resource-doc-edit" onClick={() => setPresenting(true)}>
                    <Play size={15} aria-hidden="true" /> Present
                  </button>
                )}
                {/* A slide deck is edited through its slides in the deck editor (the Markdown workspace can't, and the
                    server rejects a text-only save of a deck). Hidden with the feature off, like Duplicate. */}
                {deck && SLIDES_ENABLED && (
                  <button
                    type="button"
                    className="btn-primary resource-doc-edit"
                    onClick={() => navigate(`/slides/${resource.id}/edit`)}
                  >
                    <Pencil size={15} aria-hidden="true" /> Edit
                  </button>
                )}
                {resource.type !== 'slides' && (
                  <button
                    type="button"
                    className="btn-primary resource-doc-edit"
                    onClick={() => navigate(`/library/${resource.id}/edit`)}
                  >
                    <Pencil size={15} aria-hidden="true" /> Edit
                  </button>
                )}
                {/* Slides from a saved lesson plan (§5.3): the generation page preselects this plan. Hidden with the
                    feature off; the server checks the plan is the teacher's own and really a lesson plan. */}
                {resource.type === 'lesson_plan' && SLIDES_ENABLED && (
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => navigate(`/slides/new?from=${encodeURIComponent(resource.id)}`)}
                  >
                    <Presentation size={15} aria-hidden="true" /> Make slides from this
                  </button>
                )}
                {/* Creating a deck is server-gated by SLIDES_ENABLED, so with the feature off Duplicate would only 503.
                    Viewing a saved deck stays available either way. */}
                {deck && SLIDES_ENABLED && (
                  <button type="button" className="btn-outline" onClick={handleDuplicate} disabled={duplicating}>
                    <Copy size={15} aria-hidden="true" /> Duplicate
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn resource-doc-delete"
                  onClick={handleDelete}
                  aria-label="Delete this resource"
                  title="Delete"
                >
                  <Trash2 size={17} aria-hidden="true" />
                </button>
              </div>
            </header>

            {deck && presenting && (
              <Suspense fallback={null}>
                <PresentMode deck={deck} title={resource.title} onExit={() => setPresenting(false)} />
              </Suspense>
            )}

            {deck ? (
              <DeckViewer key={resource.id} deck={deck} />
            ) : (
              <div
                className="response-body resource-doc-body"
                dangerouslySetInnerHTML={{ __html: formatResponse(resource.content || '') }}
              />
            )}
          </article>
        )}
      </main>
    </div>
  );
}
