import { useCallback, useRef, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import TopBar from '../components/TopBar';
import AdminTabs from '../components/AdminTabs';
import TablePager from '../components/TablePager';
import ConfirmDialog from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { useAuth } from '../auth';
import { ApiError } from '../api';
import { usePreferences } from '../hooks/usePreferences';
import { usePagedList } from '../hooks/usePagedList';
import {
  changeUserRole,
  setAccountStatus,
  createSchool as createSchoolApi,
  updateSchool,
  deleteSchool,
  decidePendingUser,
  listAdminSchools,
  listAdminUsers,
  listPendingUsers,
  type LastLoginFilter,
} from '../lib/admin';
import { roleChangeConfirmation } from '../lib/roleChange';
import { SCHOOL_CODE_ERROR, SCHOOL_CODE_PATTERN } from '../lib/schoolCode';
import { ROLE_LABELS } from '../config';
import type { AdminSchool, AdminUser, Role, UserStatus } from '../types';

const ROLES: Role[] = ['teacher', 'school_admin', 'resource_person', 'super_admin'];
const STATUSES: UserStatus[] = ['active', 'pending', 'rejected', 'suspended'];

const LAST_LOGIN_OPTIONS: [LastLoginFilter, string][] = [
  ['24h', 'Last 24 hours'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['inactive30', 'Inactive 30+ days'],
  ['never', 'Never'],
];

const STATUS_LABELS: Record<UserStatus, string> = {
  active: 'Active',
  pending: 'Pending',
  rejected: 'Rejected',
  suspended: 'Suspended',
};

export default function ManagePage({ preferences }: { preferences: ReturnType<typeof usePreferences> }) {
  const { user } = useAuth();
  const { show } = useToast();
  const isSuperAdmin = user?.role === 'super_admin';
  // Every admin role can see the pending queue; only these two may decide on it, matching the server's approve/reject gate (a resource_person is read-only).
  const canDecide = user?.role === 'school_admin' || user?.role === 'super_admin';

  // --- Users table: server-side search + role/status filters + pagination ---
  const [roleFilter, setRoleFilter] = useState<Role | ''>('');
  const [statusFilter, setStatusFilter] = useState<UserStatus | ''>('');
  const [lastLoginFilter, setLastLoginFilter] = useState<LastLoginFilter | ''>('');

  const fetchUsers = useCallback(
    ({ page, limit, q }: { page: number; limit: number; q: string }) =>
      listAdminUsers({ page, limit, q, role: roleFilter, status: statusFilter, lastLogin: lastLoginFilter }),
    [roleFilter, statusFilter, lastLoginFilter]
  );
  // Any change to this key resets the table to page 1 (see usePagedList).
  const users = usePagedList<AdminUser>(fetchUsers, `${roleFilter}|${statusFilter}|${lastLoginFilter}`);

  // --- Pending queue ---
  const fetchPending = useCallback(
    ({ page, limit, q }: { page: number; limit: number; q: string }) =>
      listPendingUsers({ page, limit, q }),
    []
  );
  const pending = usePagedList<AdminUser>(fetchPending, '');

  // --- Schools table (super_admin only) ---
  const fetchSchools = useCallback(
    ({ page, limit, q }: { page: number; limit: number; q: string }) =>
      isSuperAdmin ? listAdminSchools({ page, limit, q }) : Promise.resolve({ items: [], total: 0, page: 1, limit }),
    [isSuperAdmin]
  );
  const schools = usePagedList<AdminSchool>(fetchSchools, '');

  // School form state. The one form adds a school, or edits `editing` when set.
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [district, setDistrict] = useState('');
  const [state, setState] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<AdminSchool | null>(null);
  const [codeError, setCodeError] = useState('');
  const nameInputRef = useRef<HTMLInputElement>(null);

  function resetSchoolForm() {
    setEditing(null);
    setCodeError('');
    setName(''); setCode(''); setDistrict(''); setState('');
  }

  function startEdit(school: AdminSchool) {
    setEditing(school);
    setCodeError('');
    setName(school.name);
    setCode(school.code);
    setDistrict(school.district ?? '');
    setState(school.state ?? '');
    // Focusing also scrolls the form, which sits above the table, into view.
    nameInputRef.current?.focus();
  }

  async function saveSchool(e: FormEvent) {
    e.preventDefault();
    const normalizedCode = code.trim().toUpperCase();
    // An unchanged code is not checked: a school may keep an older code that breaks the format.
    const invalidCode = normalizedCode !== editing?.code && !SCHOOL_CODE_PATTERN.test(normalizedCode);
    setCodeError(invalidCode ? SCHOOL_CODE_ERROR : '');
    if (!name.trim()) show('Enter a name and a code of at least 3 characters', 'error');
    if (!name.trim() || invalidCode) return;
    setSaving(true);
    const input = {
      name: name.trim(),
      code: normalizedCode,
      district: district.trim() || undefined,
      state: state.trim() || undefined,
    };
    try {
      if (editing) await updateSchool(editing.id, input);
      else await createSchoolApi(input);
      resetSchoolForm();
      show(editing ? 'School updated' : 'School created', 'success');
      // Refetch rather than unshift: with server-side paging the school belongs where the sort and search put it, and `total` moves with it.
      // The user tables show each school's name and code, so an edit reloads them too.
      await Promise.all(editing ? [schools.refetch(), users.refetch(), pending.refetch()] : [schools.refetch()]);
    } catch (err) {
      show(err instanceof ApiError ? err.message : `Could not ${editing ? 'update' : 'create'} school`, 'error');
      // The school was deleted elsewhere: leave edit mode and reload the list.
      if (editing && err instanceof ApiError && err.status === 404) {
        resetSchoolForm();
        await schools.refetch();
      }
    } finally {
      setSaving(false);
    }
  }

  const [pendingDelete, setPendingDelete] = useState<AdminSchool | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  function closeDeleteDialog() {
    setPendingDelete(null);
    setDeleteError('');
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteSchool(target.id);
      closeDeleteDialog();
      if (editing?.id === target.id) resetSchoolForm();
      show('School deleted', 'success');
      // Removing the only row of a later page would leave it empty; changing the page fetches by itself.
      if (schools.items.length === 1 && schools.page > 1) schools.setPage(schools.page - 1);
      else await schools.refetch();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Could not delete school';
      if (err instanceof ApiError && err.status === 404) {
        closeDeleteDialog();
        if (editing?.id === target.id) resetSchoolForm();
        show(message, 'error');
        await schools.refetch();
      } else {
        // The dialog stays open so the reason (what is still linked) can be read.
        setDeleteError(message);
      }
    } finally {
      setDeleting(false);
    }
  }

  // Approve/reject: the row is patched for instant feedback, then both lists refetch, since an approved teacher leaves the
  // pending queue and joins the users table, changing both totals and page boundaries. Local array surgery can't express that once paginated.
  async function decide(target: AdminUser, action: 'approve' | 'reject') {
    pending.patchItem(
      (u) => u.id === target.id,
      (u) => ({ ...u, status: action === 'approve' ? 'active' : 'rejected' })
    );
    try {
      await decidePendingUser(target.id, action);
      show(action === 'approve' ? `${target.name} approved` : `${target.name} rejected`, 'success');
    } catch (err) {
      show(err instanceof ApiError ? err.message : `Could not ${action} this teacher`, 'error');
    } finally {
      // Runs on success and failure; on failure it restores the row's true server-side state.
      await Promise.all([pending.refetch(), users.refetch()]);
    }
  }

  // A role change is never applied straight from the <select>: picking an option only stages it and the dialog commits it. The
  // row isn't patched optimistically like approve/reject; the select shows the real role until the server confirms, so Cancel is a no-op.
  const [pendingRole, setPendingRole] = useState<{ target: AdminUser; role: Role } | null>(null);
  const [applyingRole, setApplyingRole] = useState(false);

  // Suspend and reactivate are staged in a confirmation dialog, like a role change, since suspending signs the teacher out everywhere.
  const [pendingStatus, setPendingStatus] = useState<{ target: AdminUser; action: 'suspend' | 'reactivate' } | null>(null);
  const [applyingStatus, setApplyingStatus] = useState(false);

  // Mirrors the server's rule (routes/admin.js setAccountStatus): nobody changes their own status, and a school_admin doesn't
  // act on another admin. The server enforces this too; the control is only offered where it would be accepted.
  function canChangeStatus(target: AdminUser): boolean {
    if (!canDecide || !user || target.id === user.id) return false;
    if (user.role === 'school_admin' && (target.role === 'school_admin' || target.role === 'super_admin')) return false;
    return target.status === 'active' || target.status === 'suspended';
  }

  async function confirmStatusChange() {
    if (!pendingStatus) return;
    const { target, action } = pendingStatus;
    setApplyingStatus(true);
    try {
      await setAccountStatus(target.id, action);
      show(action === 'suspend' ? 'Account suspended' : 'Account reactivated', 'success');
      setPendingStatus(null);
      await users.refetch();
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not update account', 'error');
      setPendingStatus(null);
    } finally {
      setApplyingStatus(false);
    }
  }

  function requestRoleChange(target: AdminUser, role: Role) {
    // Re-selecting the current role isn't worth confirming (the server would reject it as a no-op).
    if (role === target.role) return;
    setPendingRole({ target, role });
  }

  async function confirmRoleChange() {
    if (!pendingRole) return;
    const { target, role } = pendingRole;
    setApplyingRole(true);
    try {
      await changeUserRole(target.id, role);
      show('Role updated', 'success');
      setPendingRole(null);
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not update role', 'error');
      // The dialog closes on failure too: the message is in the toast, and a modal left over a table the user must re-read is worse.
      setPendingRole(null);
    } finally {
      setApplyingRole(false);
      // Runs either way: a role change can move the row out of view under a role filter, and on failure it shows the select still has the true role.
      await users.refetch();
    }
  }

  const roleConfirm = pendingRole
    ? roleChangeConfirmation(pendingRole.target.role, pendingRole.role, pendingRole.target.name)
    : null;

  return (
    <div className="page">
      <TopBar preferences={preferences} />

      <main className="admin-main">
        <h1 className="admin-title">Manage</h1>
        <AdminTabs />

        {isSuperAdmin && (
          <section className="manage-section">
            <h2>Schools</h2>
            {editing && (
              <p role="status">
                Editing <strong>{editing.name}</strong>
                {editing.isDefault && '. This is the default sign-up school, so its code cannot be changed.'}
              </p>
            )}
            <form className="school-form" onSubmit={saveSchool}>
              <input ref={nameInputRef} value={name} onChange={(e) => setName(e.target.value)} placeholder="School name" />
              <div className="school-code-field">
                <input
                  value={code}
                  onChange={(e) => { setCode(e.target.value); setCodeError(''); }}
                  placeholder="Code (e.g. RAMPUR03)"
                  autoCapitalize="characters"
                  readOnly={editing?.isDefault}
                  aria-invalid={!!codeError}
                  aria-describedby={codeError ? 'school-code-error' : undefined}
                />
                {codeError && <span className="auth-field-error" id="school-code-error" role="alert">{codeError}</span>}
              </div>
              <input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="District (optional)" />
              <input value={state} onChange={(e) => setState(e.target.value)} placeholder="State (optional)" />
              <button type="submit" className="btn-primary" disabled={saving}>
                {editing ? (saving ? 'Saving…' : 'Save changes') : (saving ? 'Adding…' : 'Add school')}
              </button>
              {editing && (
                <button type="button" className="btn-text" onClick={resetSchoolForm} disabled={saving}>
                  Cancel
                </button>
              )}
            </form>

            <div className="table-controls">
              <div className="library-search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  value={schools.search}
                  onChange={(e) => schools.setSearch(e.target.value)}
                  placeholder="Search name, code, or district"
                  aria-label="Search schools"
                />
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Name</th><th>Code</th><th>District</th><th>Teachers</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {schools.loading && (
                    <tr><td colSpan={5} className="table-empty">Loading…</td></tr>
                  )}
                  {!schools.loading && schools.error && (
                    <tr><td colSpan={5} className="table-empty">{schools.error}</td></tr>
                  )}
                  {!schools.loading && !schools.error && schools.items.length === 0 && (
                    <tr>
                      <td colSpan={5} className="table-empty">
                        {schools.isFiltering ? 'No schools match your search.' : 'No schools yet.'}
                      </td>
                    </tr>
                  )}
                  {!schools.loading && !schools.error && schools.items.map((s) => (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td><code>{s.code}</code></td>
                      <td>{s.district || '—'}</td>
                      <td>{s.users}</td>
                      <td>
                        <button type="button" className="btn-text" onClick={() => startEdit(s)} aria-label={`Edit ${s.name}`}>
                          Edit
                        </button>
                        {!s.isDefault && (
                          <button type="button" className="btn-text" onClick={() => setPendingDelete(s)} aria-label={`Delete ${s.name}`}>
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <TablePager
              noun={{ one: 'school', many: 'schools' }}
              page={schools.page}
              totalPages={schools.totalPages}
              total={schools.total}
              rangeStart={schools.rangeStart}
              rangeEnd={schools.rangeEnd}
              hasPrev={schools.hasPrev}
              hasNext={schools.hasNext}
              onPageChange={schools.setPage}
              busy={schools.loading}
            />
          </section>
        )}

        {/* Approval queue for new sign-ups. Shown to every admin role; Approve/Reject appear only for the two roles the server lets act. */}
        <section className="manage-section">
          <h2>Pending teachers</h2>

          <div className="table-controls">
            <div className="library-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={pending.search}
                onChange={(e) => pending.setSearch(e.target.value)}
                placeholder="Search name or email"
                aria-label="Search pending teachers"
              />
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th><th>Email</th><th>School</th><th>Requested</th>
                  {canDecide && <th>Decision</th>}
                </tr>
              </thead>
              <tbody>
                {pending.loading && (
                  <tr><td colSpan={canDecide ? 5 : 4} className="table-empty">Loading…</td></tr>
                )}
                {!pending.loading && pending.error && (
                  <tr><td colSpan={canDecide ? 5 : 4} className="table-empty">{pending.error}</td></tr>
                )}
                {!pending.loading && !pending.error && pending.items.length === 0 && (
                  <tr>
                    <td colSpan={canDecide ? 5 : 4} className="table-empty">
                      {pending.isFiltering
                        ? 'No pending sign-ups match your search.'
                        : 'No sign-ups waiting for approval.'}
                    </td>
                  </tr>
                )}
                {!pending.loading && !pending.error && pending.items.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    <td>{u.email}</td>
                    <td>{u.school || '—'}{u.schoolCode ? ` (${u.schoolCode})` : ''}</td>
                    <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                    {canDecide && (
                      <td>
                        <button className="btn-primary" onClick={() => decide(u, 'approve')}>Approve</button>{' '}
                        <button className="btn-text" onClick={() => decide(u, 'reject')}>Reject</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <TablePager
            noun={{ one: 'pending sign-up', many: 'pending sign-ups' }}
            page={pending.page}
            totalPages={pending.totalPages}
            total={pending.total}
            rangeStart={pending.rangeStart}
            rangeEnd={pending.rangeEnd}
            hasPrev={pending.hasPrev}
            hasNext={pending.hasNext}
            onPageChange={pending.setPage}
            busy={pending.loading}
          />
        </section>

        <section className="manage-section">
          <h2>Users</h2>

          <div className="table-controls">
            <div className="library-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={users.search}
                onChange={(e) => users.setSearch(e.target.value)}
                placeholder="Search name or email"
                aria-label="Search users"
              />
            </div>
            <div className="table-filters">
              <label className="table-filter">
                <span>Role</span>
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as Role | '')}
                  aria-label="Filter users by role"
                >
                  <option value="">All roles</option>
                  {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </select>
              </label>
              <label className="table-filter">
                <span>Status</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as UserStatus | '')}
                  aria-label="Filter users by status"
                >
                  <option value="">All statuses</option>
                  {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                </select>
              </label>
              <label className="table-filter">
                <span>Last login</span>
                <select
                  value={lastLoginFilter}
                  onChange={(e) => setLastLoginFilter(e.target.value as LastLoginFilter | '')}
                  aria-label="Filter users by last login"
                >
                  <option value="">Any time</option>
                  {LAST_LOGIN_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Name</th><th>Email</th><th>School</th><th>Role</th><th>Status</th><th>Last login</th></tr>
              </thead>
              <tbody>
                {users.loading && (
                  <tr><td colSpan={6} className="table-empty">Loading…</td></tr>
                )}
                {!users.loading && users.error && (
                  <tr><td colSpan={6} className="table-empty">{users.error}</td></tr>
                )}
                {!users.loading && !users.error && users.items.length === 0 && (
                  <tr>
                    <td colSpan={6} className="table-empty">
                      {users.isFiltering ? 'No users match your search or filters.' : 'No users yet.'}
                    </td>
                  </tr>
                )}
                {!users.loading && !users.error && users.items.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    {/* Email is shown because `name` isn't unique within a school. */}
                    <td>{u.email}</td>
                    <td>{u.school || '—'}{u.schoolCode ? ` (${u.schoolCode})` : ''}</td>
                    <td>
                      {isSuperAdmin ? (
                        <select
                          value={u.role}
                          onChange={(e) => requestRoleChange(u, e.target.value as Role)}
                          aria-label={`Role for ${u.name}`}
                        >
                          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                        </select>
                      ) : (
                        ROLE_LABELS[u.role]
                      )}
                    </td>
                    <td>
                      <span className={`status-pill status-${u.status}`}>{STATUS_LABELS[u.status]}</span>
                      {canChangeStatus(u) && (
                        <button
                          type="button"
                          className="btn-text"
                          onClick={() => setPendingStatus({ target: u, action: u.status === 'active' ? 'suspend' : 'reactivate' })}
                          aria-label={`${u.status === 'active' ? 'Suspend' : 'Reactivate'} ${u.name}`}
                        >
                          {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                        </button>
                      )}
                    </td>
                    <td className="last-login-cell">
                      {u.lastLogin ? (
                        <>
                          <div>{new Date(u.lastLogin).toLocaleDateString()}</div>
                          <div>{new Date(u.lastLogin).toLocaleTimeString()}</div>
                        </>
                      ) : (
                        <div>Never</div>
                      )}
                      {typeof u.lastLoginLat === 'number' && typeof u.lastLoginLng === 'number' ? (
                        <div className="last-login-place">
                          <a
                            href={`https://www.google.com/maps?q=${u.lastLoginLat},${u.lastLoginLng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            View on map
                          </a>
                        </div>
                      ) : (
                        <div className="last-login-place">
                          <span aria-hidden="true">—</span>
                          <span className="visually-hidden">No location</span>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <TablePager
            noun={{ one: 'user', many: 'users' }}
            page={users.page}
            totalPages={users.totalPages}
            total={users.total}
            rangeStart={users.rangeStart}
            rangeEnd={users.rangeEnd}
            hasPrev={users.hasPrev}
            hasNext={users.hasNext}
            onPageChange={users.setPage}
            busy={users.loading}
          />
        </section>
      </main>

      {pendingDelete && (
        <ConfirmDialog
          open
          title={`Delete ${pendingDelete.name}?`}
          body="Only a school with no users or other records can be deleted, and this cannot be undone. If this school has any, nothing is removed."
          confirmLabel="Delete school"
          tone="danger"
          busy={deleting}
          error={deleteError}
          onConfirm={confirmDelete}
          onCancel={closeDeleteDialog}
        />
      )}

      {pendingStatus && (
        <ConfirmDialog
          open
          title={pendingStatus.action === 'suspend'
            ? `Suspend ${pendingStatus.target.name}?`
            : `Reactivate ${pendingStatus.target.name}?`}
          body={pendingStatus.action === 'suspend'
            ? 'They will be signed out on every device and cannot sign in until the account is reactivated.'
            : 'They can sign in again with their existing password.'}
          confirmLabel={pendingStatus.action === 'suspend' ? 'Suspend account' : 'Reactivate account'}
          tone={pendingStatus.action === 'suspend' ? 'danger' : 'default'}
          busy={applyingStatus}
          onConfirm={confirmStatusChange}
          onCancel={() => setPendingStatus(null)}
        />
      )}

      {roleConfirm && (
        <ConfirmDialog
          open
          title={roleConfirm.title}
          body={roleConfirm.body}
          confirmLabel={roleConfirm.confirmLabel}
          tone={roleConfirm.tone}
          busy={applyingRole}
          onConfirm={confirmRoleChange}
          onCancel={() => setPendingRole(null)}
        />
      )}
    </div>
  );
}
