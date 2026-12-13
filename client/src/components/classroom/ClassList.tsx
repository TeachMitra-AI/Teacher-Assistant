import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Pencil, Archive, RotateCcw, Check, X, GraduationCap, CircleAlert, CircleCheck } from 'lucide-react';
import ConfirmDialog from '../ConfirmDialog';
import { GRADES } from '../../config';
import type { SchoolClass } from '../../types';
import type { CreateClassInput, UpdateClassInput } from '../../lib/classroomApi';

/** Why a class action was rejected; the list decides where to show it. */
export interface SaveFailure {
  status: number;
  message: string;
}

interface ClassListProps {
  classes: SchoolClass[];
  loading: boolean;
  error: string;
  selectedId: string | null;
  showArchived: boolean;
  creating: boolean;
  onToggleShowArchived: () => void;
  onSelect: (id: string) => void;
  onCreate: (input: CreateClassInput) => Promise<SaveFailure | null>;
  onUpdate: (id: string, input: UpdateClassInput) => Promise<SaveFailure | null>;
  onArchiveToggle: (cls: SchoolClass) => Promise<SaveFailure | null>;
  onRetry: () => void;
}

const FORM_DEFAULTS = { name: '', grade: '', section: '', feeAmount: '' };

// Mirrors the server's limit and messages (server/src/routes/classroom.js).
const MAX_FEE_AMOUNT = 1000000;
const MAX_FEE_LABEL = `₹${MAX_FEE_AMOUNT.toLocaleString('en-IN')}`;

function feeError(value: string): string {
  if (!value.trim()) return '';
  const amount = Number(value);
  if (amount < 0) return "Monthly fee can't be negative";
  if (amount > MAX_FEE_AMOUNT) return `Monthly fee can be at most ${MAX_FEE_LABEL}`;
  return Number.isInteger(amount) ? '' : 'Monthly fee must be a whole number of rupees';
}

// How long a success message stays; the fade-out in index.css runs for the same time.
const SUCCESS_MS = 3000;

function InlineError({ id, className = '', children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <span className={`auth-field-error classroom-error ${className}`.trim()} id={id} role="alert">
      <CircleAlert size={13} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

function SuccessPill({ children }: { children: ReactNode }) {
  return (
    <span className="classroom-success">
      <CircleCheck size={12} aria-hidden="true" />
      {children}
    </span>
  );
}

// Hidden from assistive technology: the card's status region announces the same word.
function CardNotice({ children }: { children: ReactNode }) {
  return (
    <span className="classroom-card-notice" aria-hidden="true">
      <SuccessPill>{children}</SuccessPill>
    </span>
  );
}

interface SaveError {
  field: 'name' | 'fee' | 'form';
  message: string;
}

// The class endpoints answer 409 only for a duplicate name + grade + section, and their fee messages start "Monthly fee".
function placeError({ status, message }: SaveFailure): SaveError {
  if (status === 409) return { field: 'name', message };
  return { field: message.startsWith('Monthly fee') ? 'fee' : 'form', message };
}

// What is left of a save error after `changed` is edited. Grade and section also clear a duplicate, being part of it.
function errorAfterEdit(error: SaveError | null, changed: keyof typeof FORM_DEFAULTS): SaveError | null {
  if (!error || error.field === 'form') return null;
  return (error.field === 'fee') === (changed === 'feeAmount') ? null : error;
}

interface NameFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  error?: string;
}

function NameField({ id, value, onChange, placeholder, label, error }: NameFieldProps) {
  return (
    <div className={`classroom-name-field${error ? ' has-error' : ''}`}>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={200}
        aria-label={label}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && <InlineError id={`${id}-error`}>{error}</InlineError>}
    </div>
  );
}

interface FeeFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  saveError?: string;
}

function FeeField({ id, value, onChange, placeholder, label, saveError }: FeeFieldProps) {
  const message = feeError(value) || saveError;
  return (
    <div className="classroom-fee-field">
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={!!message}
        aria-describedby={message ? `${id}-hint ${id}-error` : `${id}-hint`}
      />
      <span className="classroom-fee-hint" id={`${id}-hint`}>Maximum {MAX_FEE_LABEL}</span>
      {message && <InlineError id={`${id}-error`}>{message}</InlineError>}
    </div>
  );
}

export default function ClassList({
  classes,
  loading,
  error,
  selectedId,
  showArchived,
  creating,
  onToggleShowArchived,
  onSelect,
  onCreate,
  onUpdate,
  onArchiveToggle,
  onRetry,
}: ClassListProps) {
  const [form, setForm] = useState(FORM_DEFAULTS);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState(FORM_DEFAULTS);
  const [savingEdit, setSavingEdit] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<SchoolClass | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [createError, setCreateError] = useState<SaveError | null>(null);
  const [editError, setEditError] = useState<SaveError | null>(null);
  const [created, setCreated] = useState(false);
  // The confirmation shown on one card after it is saved, archived or restored.
  const [notice, setNotice] = useState<{ id: string; label: 'Saved' | 'Archived' | 'Restored' } | null>(null);
  const [restoreError, setRestoreError] = useState<{ id: string; message: string } | null>(null);
  const [archiveError, setArchiveError] = useState('');
  const [restoringIds, setRestoringIds] = useState<string[]>([]);
  const createFeeInvalid = !!feeError(form.feeAmount);
  const editFeeInvalid = !!feeError(editForm.feeAmount);

  useEffect(() => {
    if (!created) return;
    const timer = setTimeout(() => setCreated(false), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [created]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // Feedback from the previous action goes away as soon as the next one starts.
  function clearFeedback() {
    setCreated(false);
    setNotice(null);
    setRestoreError(null);
  }

  function changeForm(key: keyof typeof FORM_DEFAULTS, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    setCreateError((current) => errorAfterEdit(current, key));
  }

  function changeEditForm(key: keyof typeof FORM_DEFAULTS, value: string) {
    setEditForm((f) => ({ ...f, [key]: value }));
    setEditError((current) => errorAfterEdit(current, key));
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || createFeeInvalid) return;
    setCreateError(null);
    clearFeedback();
    const failure = await onCreate({
      name: form.name.trim(),
      grade: form.grade.trim() || undefined,
      section: form.section.trim() || undefined,
      feeAmount: form.feeAmount.trim() ? Number(form.feeAmount) : undefined,
    });
    if (failure) {
      setCreateError(placeError(failure));
      return;
    }
    setForm(FORM_DEFAULTS);
    setCreated(true);
  }

  function startEdit(cls: SchoolClass) {
    setEditingId(cls.id);
    setEditError(null);
    clearFeedback();
    setEditForm({ name: cls.name, grade: cls.grade || '', section: cls.section || '', feeAmount: cls.feeAmount != null ? String(cls.feeAmount) : '' });
  }

  async function saveEdit(id: string) {
    if (!editForm.name.trim() || editFeeInvalid) return;
    setSavingEdit(true);
    setEditError(null);
    clearFeedback();
    const failure = await onUpdate(id, {
      name: editForm.name.trim(),
      grade: editForm.grade.trim() || undefined,
      section: editForm.section.trim() || undefined,
      feeAmount: editForm.feeAmount.trim() ? Number(editForm.feeAmount) : null,
    });
    setSavingEdit(false);
    if (failure) {
      setEditError(placeError(failure));
      return;
    }
    setEditingId(null);
    setNotice({ id, label: 'Saved' });
  }

  function openArchive(cls: SchoolClass) {
    clearFeedback();
    setArchiveError('');
    setArchiveTarget(cls);
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    setArchiving(true);
    setArchiveError('');
    const failure = await onArchiveToggle(archiveTarget);
    setArchiving(false);
    if (failure) {
      setArchiveError(failure.message);
      return;
    }
    setNotice({ id: archiveTarget.id, label: 'Archived' });
    setArchiveTarget(null);
  }

  async function restore(id: string) {
    setRestoringIds((ids) => [...ids, id]);
    clearFeedback();
    const failure = await onUpdate(id, { archived: false });
    setRestoringIds((ids) => ids.filter((other) => other !== id));
    if (failure) setRestoreError({ id, message: failure.message });
    else setNotice({ id, label: 'Restored' });
  }

  // A just-archived card stays while there is something to show on it: its confirmation, a running restore or its failure.
  const visible = showArchived ? classes : classes.filter((c) => !c.archived
    || (notice?.label === 'Archived' && notice.id === c.id)
    || restoringIds.includes(c.id)
    || restoreError?.id === c.id);

  return (
    <div className="classroom-classlist">
      <form className="school-form" onSubmit={handleCreate}>
        <NameField
          id="new-class-name"
          value={form.name}
          onChange={(name) => changeForm('name', name)}
          placeholder="Class name (e.g. Class 5-A)"
          label="New class name"
          error={createError?.field === 'name' ? createError.message : undefined}
        />
        <input
          list="classroom-grades"
          value={form.grade}
          onChange={(e) => changeForm('grade', e.target.value)}
          placeholder="Grade (optional)"
          maxLength={60}
          aria-label="New class grade"
        />
        <input
          value={form.section}
          onChange={(e) => changeForm('section', e.target.value)}
          placeholder="Section (optional)"
          maxLength={60}
          aria-label="New class section"
        />
        <FeeField
          id="new-class-fee"
          value={form.feeAmount}
          onChange={(feeAmount) => changeForm('feeAmount', feeAmount)}
          placeholder="Monthly fee ₹ (optional)"
          label="New class monthly fee amount"
          saveError={createError?.field === 'fee' ? createError.message : undefined}
        />
        {createError?.field === 'form' && <InlineError className="classroom-form-error">{createError.message}</InlineError>}
        <div className="classroom-submit">
          <button type="submit" className="btn-primary" disabled={creating || !form.name.trim() || createFeeInvalid}>
            {creating ? 'Adding…' : 'Add class'}
          </button>
          <span className="classroom-created-slot" role="status">{created && <SuccessPill>Class created</SuccessPill>}</span>
        </div>
        <datalist id="classroom-grades">{GRADES.map((g) => <option key={g} value={g} />)}</datalist>
      </form>

      <label className="classroom-show-archived">
        <input type="checkbox" checked={showArchived} onChange={onToggleShowArchived} />
        Show archived classes
      </label>

      {loading && <p className="classroom-hint">Loading your classes…</p>}
      {!loading && error && (
        <div className="auth-error" role="alert">
          {error}
          <button type="button" className="btn-text" onClick={onRetry}>Try again</button>
        </div>
      )}

      {!loading && !error && visible.length === 0 && (
        <div className="classroom-empty">
          <span className="classroom-empty-icon" aria-hidden="true"><GraduationCap size={22} strokeWidth={1.8} /></span>
          {classes.length === 0 ? (
            <>
              <p className="library-empty-title">No classes yet</p>
              <p className="library-empty-hint">Add your first class above to get started.</p>
            </>
          ) : (
            // Reached only when every class is archived and showArchived is off, not when no class was ever created.
            <>
              <p className="library-empty-title">No active classes</p>
              <p className="library-empty-hint">Toggle "Show archived classes" above to see your archived ones.</p>
            </>
          )}
        </div>
      )}

      {!loading && !error && visible.length > 0 && (
        <ul className="classroom-class-list">
          {visible.map((cls) => {
            const isEditing = editingId === cls.id;
            const label = notice?.id === cls.id ? notice.label : null;
            const leaving = label === 'Archived' && !showArchived;
            // A card that stays listed after archiving has a badge line, which is where its confirmation goes.
            const badgeNotice = label === 'Archived' && !leaving;
            const restoring = restoringIds.includes(cls.id);
            // Listed only for its message; renaming it would take it out of the list, edit row and all.
            const temporary = cls.archived && !showArchived;
            return (
              <li key={cls.id} className={`classroom-class-item${selectedId === cls.id ? ' active' : ''}${cls.archived ? ' archived' : ''}${leaving ? ' leaving' : ''}`}>
                {isEditing ? (
                  <div className="classroom-class-edit">
                    <NameField
                      id="edit-class-name"
                      value={editForm.name}
                      onChange={(name) => changeEditForm('name', name)}
                      placeholder="Class name"
                      label="Edit class name"
                      error={editError?.field === 'name' ? editError.message : undefined}
                    />
                    <input
                      list="classroom-grades"
                      value={editForm.grade}
                      onChange={(e) => changeEditForm('grade', e.target.value)}
                      placeholder="Grade"
                      maxLength={60}
                      aria-label="Edit class grade"
                    />
                    <input
                      value={editForm.section}
                      onChange={(e) => changeEditForm('section', e.target.value)}
                      placeholder="Section"
                      maxLength={60}
                      aria-label="Edit class section"
                    />
                    <FeeField
                      id="edit-class-fee"
                      value={editForm.feeAmount}
                      onChange={(feeAmount) => changeEditForm('feeAmount', feeAmount)}
                      placeholder="Monthly fee ₹"
                      label="Edit class monthly fee amount"
                      saveError={editError?.field === 'fee' ? editError.message : undefined}
                    />
                    {editError?.field === 'form' && <InlineError className="classroom-form-error">{editError.message}</InlineError>}
                    <div className="classroom-class-edit-actions">
                      <button type="button" className="icon-btn" title="Save" aria-label="Save" disabled={savingEdit || editFeeInvalid} onClick={() => saveEdit(cls.id)}>
                        <Check size={15} aria-hidden="true" />
                      </button>
                      <button type="button" className="icon-btn" title="Cancel" aria-label="Cancel" disabled={savingEdit} onClick={() => setEditingId(null)}>
                        <X size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button type="button" className="classroom-class-item-main" onClick={() => onSelect(cls.id)}>
                      <span className="classroom-class-name">{cls.name}</span>
                      {/* A confirmation is drawn over a line that stays in place but invisible, so the card keeps its height. */}
                      <span className="classroom-notice-row">
                        <span className="classroom-class-meta">
                          {[cls.grade, cls.section].filter(Boolean).join(' · ') || 'No grade/section set'}
                          {cls.feeAmount != null && ` · ₹${cls.feeAmount}/month`}
                        </span>
                        {label && !badgeNotice && <CardNotice>{label}</CardNotice>}
                      </span>
                      {cls.archived && !leaving && !(temporary && restoring) && (
                        <span className="classroom-notice-row">
                          <span className="classroom-badge-archived">Archived</span>
                          {badgeNotice && <CardNotice>Archived</CardNotice>}
                        </span>
                      )}
                    </button>
                    <div className="classroom-class-actions">
                      <button type="button" className="icon-btn" title="Rename" aria-label={`Rename ${cls.name}`} disabled={temporary || savingEdit} onClick={() => startEdit(cls)}>
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                      {cls.archived ? (
                        <button
                          type="button"
                          className="icon-btn"
                          title="Restore"
                          aria-label={`Restore ${cls.name}`}
                          disabled={restoring}
                          onClick={() => restore(cls.id)}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="icon-btn"
                          title="Archive"
                          aria-label={`Archive ${cls.name}`}
                          onClick={() => openArchive(cls)}
                        >
                          <Archive size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </>
                )}
                {restoreError?.id === cls.id && <InlineError className="classroom-card-error">{restoreError.message}</InlineError>}
                {/* Outside the branches so the live region already exists when an edit closes. */}
                <span className="visually-hidden" role="status">{label}</span>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={archiveTarget !== null}
        title="Archive this class?"
        body={`"${archiveTarget?.name}" will move out of your active classes. Its students, attendance, and fee history are kept, and you can restore it any time.`}
        confirmLabel="Archive"
        busy={archiving}
        error={archiveError}
        onConfirm={confirmArchive}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
