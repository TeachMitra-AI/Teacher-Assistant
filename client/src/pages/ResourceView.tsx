import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Trash2, Pencil, Copy, Presentation, Play, Printer } from 'lucide-react';
import TopBar from '../components/TopBar';
import DeckViewer from '../components/slides/DeckViewer';
import DeckPrintView from '../components/slides/DeckPrintView';
import ExamHeader from '../components/ExamHeader';
import { useToast } from '../components/Toast';
import { usePreferences } from '../hooks/usePreferences';
import { stripAssessmentPreamble } from '../lib/assessment';
import { buildInitialExamMeta, parseExamMeta } from '../lib/examMeta';
import { formatResponse } from '../lib/format';
import { getResource, deleteResource } from '../lib/resources';
import { duplicateDeck, parseDeck } from '../lib/slides';
import { getDeckCopy, removeDeckCopy, saveDeckCopy } from '../lib/slidesOfflineCache';
import { resourceTypeMeta, SLIDES_ENABLED } from '../config';
import { ApiError } from '../api';
import { useAuth } from '../auth';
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
  const { user } = useAuth();
  const userId = user?.id;

  const [resource, setResource] = useState<LibraryResource | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Slice 5b: true when the network failed and the deck shown is this device's offline copy (§8.6).
  const [offline, setOffline] = useState(false);
  // Slice 5b: Save as PDF. Each request remounts the print sheet (a new key), which prints once. Reset on every load, so
  // moving to another resource on this mounted page (e.g. Duplicate) drops the sheet and the hint.
  const [printReq, setPrintReq] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!id) return;
    setLoading(true);
    setError('');
    setOffline(false);
    setPrintReq(0);
    getResource(id)
      .then((r) => { if (!cancelled) setResource(r); })
      .catch(async (err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          // Missing or not this teacher's: drop any offline copy and never fall back to it.
          if (userId) void removeDeckCopy(userId, id);
          setError('This resource no longer exists.');
          return;
        }
        // Only a network failure (status 0) opens the offline copy; a server answer (401, 403, 500…) never does.
        if (err instanceof ApiError && err.status === 0 && userId && SLIDES_ENABLED) {
          const copy = await getDeckCopy(userId, id);
          if (cancelled) return;
          if (copy && copy.id === id && copy.type === 'slides') {
            setResource(copy);
            setOffline(true);
            return;
          }
        }
        setError('Could not load this resource.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id, userId]);

  async function handleDelete() {
    if (!resource) return;
    const confirmed = window.confirm(`Delete “${resource.title}”? This cannot be undone.`);
    if (!confirmed) return;
    try {
      await deleteResource(resource.id);
      if (userId) void removeDeckCopy(userId, resource.id);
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

  // Slice 5b: keep an offline copy of every deck this build can draw, so it still opens and presents if the network drops
  // mid-lesson. Written from the loaded server copy only (never re-saving the offline copy itself). Off with the feature's
  // kill switch, like Present.
  useEffect(() => {
    if (SLIDES_ENABLED && deck && resource && userId && !offline) void saveDeckCopy(userId, resource);
  }, [deck, resource, userId, offline]);

  // A quiz or worksheet reads as the paper it prints as, with the same letterhead as the Workspace preview: the saved one,
  // else the teacher's defaults.
  let examMeta = null;
  if (resource?.type === 'assessment') {
    const saved = parseExamMeta(resource.structured);
    examMeta = Object.keys(saved).length > 0 || !user ? saved : buildInitialExamMeta(user, user.preferences.examPaperDefaults);
  }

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
                {/* Save as PDF (Slice 5b, D24): the browser's print dialog on a landscape, print-safe view of the deck.
                    No request; hidden with the feature off like Present. */}
                {deck && SLIDES_ENABLED && (
                  <button type="button" className="btn-outline" onClick={() => setPrintReq((n) => n + 1)}>
                    <Printer size={15} aria-hidden="true" /> Save as PDF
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

            {offline && (
              <p className="resource-offline-note" role="status">
                You’re offline. Showing the copy saved on this device.
              </p>
            )}

            {deck && SLIDES_ENABLED && printReq > 0 && (
              <>
                <p className="resource-print-hint" role="status">
                  Choose “Save as PDF” in the print dialog, then share the file in WhatsApp.
                </p>
                <DeckPrintView key={printReq} deck={deck} title={resource.title} />
              </>
            )}

            {deck && presenting && (
              <Suspense fallback={null}>
                <PresentMode deck={deck} title={resource.title} onExit={() => setPresenting(false)} />
              </Suspense>
            )}

            {deck ? (
              <DeckViewer key={resource.id} deck={deck} />
            ) : examMeta ? (
              <div className="response-body workspace-preview exam-paper">
                <ExamHeader meta={examMeta} fallbackTitle={resource.title} subject={resource.subject ?? undefined} grade={resource.grade ?? undefined} language={resource.language} />
                <div dangerouslySetInnerHTML={{ __html: formatResponse(stripAssessmentPreamble(resource.content || '')) }} />
              </div>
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
