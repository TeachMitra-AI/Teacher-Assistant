// Typed client for the Help & Support API (bug reports + feedback) — mobile
// port of client/src/lib/support.ts, same POST /support/tickets contract,
// plus the optional screenshot upload on a bug report.
import { File } from 'expo-file-system';
import { api } from './client';

export type SupportTicketType = 'bug' | 'feedback';

// Auto-captured, non-sensitive context (server/src/routes/support.js's
// contextSchema — every field optional and independently bounded). No
// mobile equivalent of the web's route/userAgent/viewport (browser-only
// concepts), so those are simply omitted rather than filled with a
// meaningless placeholder.
export interface SupportTicketContext {
  buildId?: string;
  theme?: 'light' | 'dark';
  language?: string;
  grade?: string;
  subject?: string;
  classroomType?: string;
}

export interface CreateSupportTicketInput {
  type: SupportTicketType;
  category: string;
  description?: string;
  context?: SupportTicketContext;
}

export interface SupportTicketResult {
  id: string;
  status: string;
}

export async function createSupportTicket(input: CreateSupportTicketInput): Promise<SupportTicketResult> {
  const data = await api<{ success: boolean; id: string; status: string }>('/support/tickets', {
    method: 'POST',
    body: input,
  });
  return { id: data.id, status: data.status };
}

/**
 * Attaches up to 10 screenshots to an already-created bug report, in one call. A separate call from
 * createSupportTicket, same split as the web version and as useProfilePicture.ts's avatar upload. `localUris` are
 * the picked assets' local file URIs (ImagePicker.ImagePickerAsset.uri); expo-file-system's `File` wraps each as a
 * multipart part, same reasoning as that hook's comment on Expo SDK 57's WinterCG fetch needing a real Blob-like
 * value, not RN's classic file shape.
 */
export async function uploadSupportTicketScreenshots(ticketId: string, localUris: string[]): Promise<void> {
  const form = new FormData();
  localUris.forEach((uri, i) => {
    const file = new File(uri);
    form.append('screenshots', file as unknown as Blob, `screenshot${i}.jpg`);
  });
  await api(`/support/tickets/${ticketId}/screenshot`, { method: 'POST', body: form });
}

// Builds the auto-captured context object — the mobile analogue of the
// web's captureAutoContext (same `extra` fold-in shape), without the
// browser-only fields it also sets.
export function captureAutoContext(
  theme: 'light' | 'dark',
  language?: string,
  extra: Partial<SupportTicketContext> = {}
): SupportTicketContext {
  return {
    buildId: 'mobile',
    theme,
    language,
    ...extra,
  };
}
