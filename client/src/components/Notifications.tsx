import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Loader2, Trash2, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { useAuth } from '../auth';
import { useToast } from './Toast';
import ConfirmDialog from './ConfirmDialog';
import { useDismissable } from '../hooks/useDismissable';
import { getToken } from '../api';
import { connectNotificationSocket } from '../lib/socket';
import {
  listNotifications, getUnreadCount, markNotificationRead, markAllNotificationsRead, mergeNewNotification,
  dismissNotification, clearAllNotifications, appendNotifications,
} from '../lib/notifications';
import { formatTimestamp } from '../lib/historyTime';
import { NOTIFICATIONS_ENABLED, NOTIFICATION_TYPE_META } from '../config';
import type { AppNotification } from '../types';

// Notification System (docs/notification-system-plan.md). One globally mounted provider (like ToastProvider) so the unread
// badge and realtime socket live for the whole authenticated session, not just while the dropdown is open. NotificationBell
// (in TopBar.tsx) is the only consumer of useNotifications().

const PAGE_SIZE = 20;

/** Puts rows back after a failed dismiss or clear, without repeating any, in the server's newest-first order. */
function restoreRows(list: AppNotification[], rows: AppNotification[]): AppNotification[] {
  return appendNotifications(list, rows)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

interface NotificationContextValue {
  unreadCount: number;
  notifications: AppNotification[];
  loadingList: boolean;
  hasMore: boolean;
  loadFirstPage: () => void;
  loadMore: () => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  dismiss: (id: string) => void;
  clearAll: () => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationProvider');
  return ctx;
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { show } = useToast();

  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const socketRef = useRef<Socket | null>(null);
  // Dismissed this session: a page fetched before the server applied the dismissal must not bring the row back.
  const dismissedRef = useRef(new Set<string>());
  // Bumped by clearAll: a list response requested before it must not bring the cleared rows back.
  const clearCountRef = useRef(0);

  const refreshUnreadCount = useCallback(async () => {
    try {
      setUnreadCount(await getUnreadCount());
    } catch {
      // A failed count refresh leaves the badge at its last value; not worth surfacing as an error.
    }
  }, []);

  const loadFirstPage = useCallback(async () => {
    setLoadingList(true);
    refreshUnreadCount();
    const clears = clearCountRef.current;
    try {
      const result = await listNotifications(1, PAGE_SIZE);
      if (clears !== clearCountRef.current) return;
      setNotifications(result.notifications.filter((n) => !dismissedRef.current.has(n.id)));
      setHasMore(result.notifications.length < result.total);
    } catch {
      show('Could not load notifications. Please try again.', 'error');
    } finally {
      setLoadingList(false);
    }
  }, [show, refreshUnreadCount]);

  const loadMore = useCallback(async () => {
    // Derived from what is listed, not counted up: dismissals shift the server's pages, so a counter would skip rows.
    const nextPage = Math.floor(notifications.length / PAGE_SIZE) + 1;
    setLoadingList(true);
    const clears = clearCountRef.current;
    try {
      const result = await listNotifications(nextPage, PAGE_SIZE);
      if (clears !== clearCountRef.current) return;
      const fetched = result.notifications.filter((n) => !dismissedRef.current.has(n.id));
      setNotifications((prev) => appendNotifications(prev, fetched));
      setHasMore(nextPage * PAGE_SIZE < result.total);
    } catch {
      show('Could not load more notifications. Please try again.', 'error');
    } finally {
      setLoadingList(false);
    }
  }, [notifications.length, show]);

  const markRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
    markNotificationRead(id).catch(() => {
      // Best-effort: the next loadFirstPage()/refreshUnreadCount() (e.g. the panel reopening) reconciles any drift.
    });
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    markAllNotificationsRead().catch(() => {
      show('Could not mark all as read. Please try again.', 'error');
    });
  }, [show]);

  const dismiss = useCallback((id: string) => {
    const target = notifications.find((n) => n.id === id);
    if (!target) return;
    const refill = notifications.length === 1 && hasMore;
    dismissedRef.current.add(id);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (!target.read) setUnreadCount((c) => Math.max(0, c - 1));
    // Older rows remain on the server: show the loading state, not "all caught up", until they arrive.
    if (refill) setLoadingList(true);
    dismissNotification(id)
      .then(() => {
        if (refill) loadFirstPage();
      })
      .catch(() => {
        dismissedRef.current.delete(id);
        // Put the row back here: the reload below fails too when offline.
        setNotifications((prev) => restoreRows(prev, [target]));
        if (!target.read) setUnreadCount((c) => c + 1);
        show('Could not dismiss the notification. Please try again.', 'error');
        loadFirstPage();
      });
  }, [notifications, hasMore, loadFirstPage, show]);

  const clearAll = useCallback(() => {
    const previous = { notifications, hasMore, unreadCount };
    clearCountRef.current += 1;
    setNotifications([]);
    setHasMore(false);
    setUnreadCount(0);
    clearAllNotifications()
      // Something may have arrived while the request was in flight.
      .then(refreshUnreadCount)
      .catch(() => {
        setNotifications((prev) => restoreRows(prev, previous.notifications));
        setHasMore(previous.hasMore);
        setUnreadCount((c) => c + previous.unreadCount);
        show('Could not clear notifications. Please try again.', 'error');
        loadFirstPage();
      });
  }, [notifications, hasMore, unreadCount, loadFirstPage, refreshUnreadCount, show]);

  // One socket per signed-in session, opened when a user is present and the feature is on, closed on logout.
  useEffect(() => {
    if (!NOTIFICATIONS_ENABLED || !user) return undefined;

    const socket = connectNotificationSocket(getToken);
    socketRef.current = socket;

    // On every (re)connect, re-fetch the authoritative unread count so a notification created while this tab was offline or
    // backgrounded isn't lost. Sockets are the fast path; this is the correctness backstop (docs/notification-system-plan.md).
    socket.on('connect', refreshUnreadCount);

    socket.on('notification:new', (incoming: AppNotification) => {
      setNotifications((prev) => mergeNewNotification(prev, incoming));
      setUnreadCount((c) => c + 1);
      show(incoming.title, 'info');
    });

    refreshUnreadCount();

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const value = useMemo(
    () => ({
      unreadCount, notifications, loadingList, hasMore, loadFirstPage, loadMore, markRead, markAllRead, dismiss, clearAll,
    }),
    [unreadCount, notifications, loadingList, hasMore, loadFirstPage, loadMore, markRead, markAllRead, dismiss, clearAll]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

// ---- Bell + panel -----------------------------------------------------------

export default function NotificationBell() {
  const {
    unreadCount, notifications, loadingList, hasMore, loadFirstPage, loadMore, markRead, markAllRead, dismiss, clearAll,
  } = useNotifications();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // The confirm dialog is portalled outside the wrap and handles Escape itself, so the panel ignores both while it's up.
  useDismissable(open && !confirmingClear, wrapRef, () => setOpen(false));

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next) loadFirstPage();
  }

  function handleRowClick(n: AppNotification) {
    if (!n.read) markRead(n.id);
    setOpen(false);
    if (n.link) navigate(n.link);
  }

  function handleDismiss(e: MouseEvent<HTMLButtonElement>, id: string) {
    // Keyboard activation only (detail 0): the focused button is about to be removed, so move focus first.
    if (e.detail === 0) {
      const item = e.currentTarget.closest('li');
      const neighbour = item?.nextElementSibling ?? item?.previousElementSibling;
      (neighbour?.querySelector<HTMLElement>('.notif-dismiss') ?? panelRef.current)?.focus();
    }
    dismiss(id);
  }

  const badgeLabel = unreadCount > 9 ? '9+' : String(unreadCount);

  return (
    <div className="notif-bell-wrap" ref={wrapRef}>
      <button
        type="button"
        className="icon-btn notif-bell-btn"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
      >
        <Bell size={18} aria-hidden="true" />
        {unreadCount > 0 && <span className="notif-badge" aria-hidden="true">{badgeLabel}</span>}
      </button>

      {open && (
        <div className="notif-overlay show" onClick={() => setOpen(false)} aria-hidden="true">
          <div
            ref={panelRef}
            tabIndex={-1}
            className="notif-panel"
            role="dialog"
            aria-label="Notifications"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="notif-panel-head">
              <h2 className="notif-panel-title">Notifications</h2>
              <div className="notif-panel-actions">
                {unreadCount > 0 && (
                  <button type="button" className="notif-head-action" onClick={markAllRead}>
                    <CheckCheck size={14} aria-hidden="true" /> Mark all read
                  </button>
                )}
                {notifications.length > 0 && (
                  <button type="button" className="notif-head-action" onClick={() => setConfirmingClear(true)}>
                    <Trash2 size={14} aria-hidden="true" /> Clear all
                  </button>
                )}
              </div>
            </div>

            {loadingList && notifications.length === 0 && (
              <div className="notif-loading">
                <div className="sk-line" />
                <div className="sk-line" />
                <div className="sk-line" />
              </div>
            )}

            {!loadingList && notifications.length === 0 && (
              <div className="notif-empty">
                <Bell size={28} aria-hidden="true" />
                <p>You&rsquo;re all caught up</p>
              </div>
            )}

            {notifications.length > 0 && (
              <ul className="notif-list">
                {notifications.map((n) => {
                  const meta = NOTIFICATION_TYPE_META[n.type];
                  const Icon = meta?.icon || Bell;
                  return (
                    <li key={n.id} className="notif-item">
                      <button
                        type="button"
                        className={`notif-row${n.read ? '' : ' notif-row-unread'}`}
                        onClick={() => handleRowClick(n)}
                      >
                        <span className="notif-row-icon" aria-hidden="true"><Icon size={16} /></span>
                        <span className="notif-row-body">
                          <span className="notif-row-title">{n.title}</span>
                          <span className="notif-row-message">{n.message}</span>
                          <span className="notif-row-time">{formatTimestamp(n.createdAt)}</span>
                        </span>
                        {!n.read && <span className="notif-row-dot" aria-hidden="true" />}
                      </button>
                      <button
                        type="button"
                        className="notif-dismiss"
                        onClick={(e) => handleDismiss(e, n.id)}
                        aria-label={`Dismiss ${n.title}`}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {hasMore && notifications.length > 0 && (
              <button type="button" className="notif-load-more" onClick={loadMore} disabled={loadingList}>
                {loadingList ? <Loader2 size={14} className="spin" aria-hidden="true" /> : 'Load more'}
              </button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmingClear}
        title="Clear all notifications?"
        body="This removes every notification from your list, including older ones not shown here."
        confirmLabel="Clear all"
        tone="danger"
        onConfirm={() => {
          // The "Clear all" button goes away with the list, so the dialog has nothing to hand focus back to.
          panelRef.current?.focus();
          setConfirmingClear(false);
          clearAll();
        }}
        onCancel={() => setConfirmingClear(false)}
      />
    </div>
  );
}
