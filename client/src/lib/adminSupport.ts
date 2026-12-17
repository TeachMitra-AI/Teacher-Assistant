// Typed client for the Admin Support Inbox: thin wrappers over api(), like lib/admin.ts. Listings are paginated server-side
// and role enforcement (super_admin only) is server-side too.
import { api, apiDownload } from '../api';
import type { Paged } from './admin';
import type {
  SupportNote, SupportTicketDetail, SupportTicketScreenshotMeta, SupportTicketStats, SupportTicketStatus,
  SupportTicketSummary, SupportTicketType,
} from '../types';

export interface SupportTicketQuery {
  page?: number;
  limit?: number;
  q?: string;
  status?: SupportTicketStatus | '';
  type?: SupportTicketType | '';
  category?: string;
  schoolId?: string;
  from?: string;
  to?: string;
}

// Mirrors lib/admin.ts's listParams: empty filters are dropped and `page=1` is omitted for a clean URL.
function listParams(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    if (key === 'page' && value === 1) continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export async function listSupportTickets(query: SupportTicketQuery = {}): Promise<Paged<SupportTicketSummary>> {
  const page = query.page ?? 1;
  const qs = listParams({
    page,
    limit: query.limit,
    q: query.q,
    status: query.status,
    type: query.type,
    category: query.category,
    schoolId: query.schoolId,
    from: query.from,
    to: query.to,
  });
  const data = await api<{ tickets: SupportTicketSummary[]; total?: number; page?: number; limit?: number }>(
    `/admin/support/tickets${qs}`
  );
  return {
    items: data.tickets,
    total: typeof data.total === 'number' ? data.total : data.tickets.length,
    page: typeof data.page === 'number' ? data.page : page,
    limit: typeof data.limit === 'number' ? data.limit : data.tickets.length,
  };
}

export async function getSupportTicketStats(): Promise<SupportTicketStats> {
  return api<SupportTicketStats>('/admin/support/tickets/stats');
}

export async function getSupportTicket(id: string): Promise<SupportTicketDetail> {
  const data = await api<{ ticket: SupportTicketDetail }>(`/admin/support/tickets/${id}`);
  return data.ticket;
}

export async function updateSupportTicketStatus(id: string, status: SupportTicketStatus): Promise<void> {
  await api(`/admin/support/tickets/${id}/status`, { method: 'PATCH', body: { status } });
}

export async function addSupportTicketNote(id: string, body: string): Promise<SupportNote> {
  const data = await api<{ note: SupportNote }>(`/admin/support/tickets/${id}/notes`, { method: 'POST', body: { body } });
  return data.note;
}

/** Metadata (never the bytes) for every screenshot on a ticket, oldest-first. */
export async function listSupportTicketScreenshots(ticketId: string): Promise<SupportTicketScreenshotMeta[]> {
  const data = await api<{ screenshots: SupportTicketScreenshotMeta[] }>(`/admin/support/tickets/${ticketId}/screenshots`);
  return data.screenshots;
}

/**
 * Fetches one screenshot's bytes through the existing authenticated apiDownload() helper (not a bare <img src>,
 * which would send no Authorization header) and returns an object URL for it. The caller owns and must revoke the
 * URL.
 */
export async function getSupportTicketScreenshotUrl(ticketId: string, screenshotId: string): Promise<string> {
  const { blob } = await apiDownload(`/admin/support/tickets/${ticketId}/screenshots/${screenshotId}`);
  return URL.createObjectURL(blob);
}
