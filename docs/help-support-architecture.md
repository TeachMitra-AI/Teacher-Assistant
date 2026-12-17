# Help & Support — Architecture

**Status:** Phase 1 (bug reports + feedback), Phase 2 (the admin Support Inbox), and the bug-report
screenshot attachment all implemented · **Owner:** Teacher Assistant engineering

## 1. What this is

Replaces the lone 👍/👎 after an AI response with a real way for a teacher to report a bug, reach
support, or send feedback without leaving the app — a "Need Help?" entry point in the profile menu,
the Settings page, and next to specific error states (see §5).

Three flows, one entry point:

- **Report a Bug** — category + description, auto-captured context, tracked to resolution (`status`).
- **Contact Support** — a WhatsApp deep link (mirrors `ResponseCard.tsx`'s existing `shareWhatsApp`)
  as the primary channel, with an in-app message as the fallback.
- **Send Feedback** — a lighter flow: a type (feature request / suggestion / praise) and an optional
  message. Not tracked to resolution.

Phase 1 deliberately excludes: attachment/screenshot upload, the AI-conversation opt-in, the admin
inbox, and deeper error-surface integration (upload-failure / AI-timeout). The admin inbox and the
screenshot attachment have since shipped — see §7 and §9.

## 2. Data model

One model with a `type` discriminator (`bug | feedback`), not a model per flow and not a fully generic
`Interaction` table — see the design discussion this shipped from for the full reasoning. The short
version: bug reports and feedback share every column and differ only in which ones are required
(a bug needs a category and a description; feedback needs neither strictly), which is a `type`-field
case, not a separate-model case. Contact Support's WhatsApp path creates no row at all; its in-app
fallback is stored as `type: 'feedback', category: 'other'` — there is no third ticket type for it.

```prisma
model SupportTicket {
  id          String   @id @default(cuid())
  type        String   // bug | feedback
  category    String?  // closed vocabulary, different per type — see routes/support.js
  description String   @default("")
  status      String   @default("open") // open | triaged | resolved | wont_fix
  user        User?    @relation(fields: [userId], references: [id])
  userId      String?
  school      School?  @relation(fields: [schoolId], references: [id])
  schoolId    String?
  context     String?  // JSON string — auto-captured, non-sensitive diagnostics
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
}
```

`context` is a loose JSON string, the same convention as `User.preferences` and `Query.context` — a
future field (a diagnostics export, Phase 3) never needs a migration to add. SQLite throughout, per
the project's existing constraint to stay on SQLite until Postgres is set up.

## 3. Server

`POST /api/support/tickets` (`server/src/routes/support.js`) is the one Phase 1 endpoint — a sibling
route, same shape as `routes/attachments.js`: its own feature-flag gate, its own rate limiter mounted
in `index.js`, no dependency on either feature's code. Unlike the assistant/attachment routes it makes
no LLM call, so it carries no per-user daily budget — the shared per-IP `SUPPORT_RATE_LIMIT_MAX_REQUESTS`
limiter is what bounds it, the same way `routes/queries.js`'s `POST /feedback` has none either.

```
CLIENT                                          SERVER
"Need Help?" (profile menu / Settings /
 error surfaces)
  │ pick a flow → fill category/description
  │ auto-context captured client-side
  ▼
POST /api/support/tickets ──────────────►   1. authRequired
                                              2. HELP_SUPPORT_ENABLED gate (+ school allow-list)
                                              3. zod validation (category valid for `type`,
                                                 description required for bug, optional for feedback)
                                              4. prisma.supportTicket.create(...)
                                              5. respond { success, id, status }
```

Feature flags (`server/src/lib/flags.js`'s `readHelpSupportFlags`), same shape and same
default-OFF discipline as `readAttachmentFlags`:

| Env var | Default | Meaning |
|---|---|---|
| `HELP_SUPPORT_ENABLED` | `false` | Master kill switch. `false` → 503 for everyone. |
| `HELP_SUPPORT_ALLOWED_SCHOOL_CODES` | empty (= all schools) | Staged rollout filter, not a gate. |
| `SUPPORT_RATE_LIMIT_MAX_REQUESTS` | 20 (prod) / 300 (dev) | Per-IP request cap. |

Client mirror: `VITE_HELP_SUPPORT_ENABLED` (default `false`) hides every entry point — same
"zero new UI, not a button that errors" default as `VITE_ATTACHMENTS_ENABLED`. **Not an incident
control** (PWA + service-worker caching) — the server flag is what takes effect immediately.

## 4. Client

`components/HelpSupport.tsx` is a single globally-mounted provider (`HelpSupportProvider`, mounted in
`App.tsx` next to `ToastProvider`), not a component instantiated at each entry point. TopBar's profile
menu and the Settings card both just call `useHelpSupport().openMenu()`; error surfaces call
`openBugReport({ category })` to jump straight to the bug form with a category pre-selected (not
locked — a teacher can still change it or go back to the menu).

The panel itself is a bottom-sheet-on-mobile / centered-card-on-desktop overlay (`.help-overlay` /
`.help-sheet` in `index.css`) — a new, always-overlay pair of classes rather than reusing
`Sidebar.tsx`'s backdrop classes directly, because the Sidebar is docked in-flow on desktop and only
becomes a fixed overlay under the mobile breakpoint. Same visual language (surface/border/shadow
tokens), same backdrop-dismiss interaction, just working from anywhere in the app on every screen
size. Category pickers reuse the existing `.style-grid` / `.style-option` classes from the Settings
page's response-style picker rather than inventing new ones.

`lib/support.ts` holds the typed API client (`createSupportTicket`) and `captureAutoContext`, which
builds the auto-captured context object described in §6.

## 5. Error integration (Phase 1 scope)

Only the network-error case is wired in Phase 1 — everything else (upload-failure, AI-timeout) is
Phase 2, once the category vocabulary and admin inbox exist to make "selective, not everywhere" a
real distinction rather than a promise.

`CoachPage.tsx`'s two turn-submission paths (`runTurn`, `runTurnWithAttachments`) tag a failed turn
with `errorIsNetwork: true` when the underlying `ApiError` has `status === 0` (see `api.ts`'s
`rawRequest` — a `fetch` throw, not a server response). `MessageBubble.tsx` shows a "Report" button
next to "Try again" only for that case, pre-filling category `connection_issue`.

## 6. Auto-captured context vs. opt-in (privacy)

**Always auto-attached** (`captureAutoContext` in `lib/support.ts`): current route, a client build id
(`VITE_BUILD_ID`), a truncated `navigator.userAgent`, viewport size, theme, and the teacher's default
response language if set. None of this is new exposure — the server already receives User-Agent on
every request, and none of it is free text a teacher wrote.

**Never included, full stop:** the AI prompt/answer, passwords or tokens, other users'/schools' data,
precise geolocation, session replay. The screenshot attachment (§9) is the one addition since Phase 1,
and it stays an explicit, visible teacher action — a separate upload call the teacher triggers by
tapping "Attach screenshot" — never folded into this auto-captured object. The AI-conversation opt-in
is still unbuilt and would follow the same rule.

## 7. What's deliberately not in Phase 1

- **Attachment/screenshot upload** — shipped since; see §9.
- **AI-conversation opt-in** — the last question + answer, shown in full before sending, never silent.
- **Admin inbox** (`/admin/support`) — `super_admin` only, deliberately *not* extended to
  `school_admin`/`resource_person`: a bug report is a product-team concern, not school-management data.
- **Upload-failure / AI-timeout "Report" actions** — selective, not on teacher-actionable validation
  errors (wrong file type, too large).
- **FAQ/Knowledge Base, ticket tracking, diagnostics export, status page** — Phase 3, additive to the
  schema in §2 without a redesign (a `SupportMessage` child table for threads, the existing `status`
  field surfaced to the teacher, the existing `context` blob extended for diagnostics).

## 8. Phase 2: the admin Support Inbox

Where a `super_admin` reads and works every ticket Phase 1 collects. Full design in the Phase 2 review
doc; this section records what actually shipped.

**Data model.** One addition: `SupportNote` (an admin's internal note on a ticket — author, body,
timestamp). Never exposed to the ticket's submitter, enforced by omission (no teacher-facing route
returns these rows) rather than a per-field permission check. Two new indexes on the existing
`SupportTicket` (`category`, `userId`) — Phase 1 never filtered or searched on either; the admin inbox
does both.

**Routes** (`server/src/routes/adminSupport.js`, all `requireRole('super_admin')`):
`GET /api/admin/support/tickets` (filter by status/type/category/school/date range, search by
description text, reporter name/email, or the short reference a teacher was shown), `GET .../stats`
(the inbox's KPI numbers), `GET .../:id` (full detail incl. notes), `PATCH .../:id/status`,
`POST .../:id/notes`. Kept in a file separate from `routes/admin.js` on purpose — every route here is
`super_admin`-only, full stop, unlike the rest of that file's three-way `school_admin`/
`resource_person`/`super_admin` scoping.

**Client** (`client/src/pages/AdminSupportPage.tsx` list, `AdminSupportTicketPage.tsx` detail):
list → detail, the same two-tier shape as Library → Resource View, not a modal. Built entirely from
existing pieces — `usePagedList`, `TablePager`, `.data-table`, `AdminTabs` (+ a `super_admin`-only
"Support" tab), the welcome screen's admin shortcuts (+ a `super_admin`-only "Support Inbox" card) —
no new list/pagination/table infrastructure. Status is changed via one-tap buttons (only the *other*
three statuses are shown as buttons; the current one is the pill), matching the Approve/Reject button
convention `ManagePage.tsx` already uses rather than a dropdown.

**Still not built**: the AI-conversation opt-in, ticket assignment, bulk actions, SLA timers, CSV
export. Every one of these is additive to what Phase 2 shipped — see the Phase 2 design doc's "Future
scalability" section for exactly where each seam sits. Attachment/screenshot display shipped since;
see §9.

## 9. Screenshot attachment on a bug report

An "Attach screenshot" step on the Report a Bug form, on both web and mobile, visible to a
`super_admin` in the admin ticket detail page. Deliberately scoped to bug reports only (not Feedback
or Contact Support). Shipped first as a single screenshot per ticket; a follow-up raised that to up to
10, since a single screen often can't show everything about a bug.

**Data model.** A child table, `SupportTicketScreenshot` (`id`, `ticketId` FK, `data` (`Bytes`),
`mimeType`, `sizeBytes`, `createdAt`), not inline columns on `SupportTicket` — this is now a many
relation, so the earlier single-screenshot design (three nullable columns, the same reasoning
`ProfilePicture` uses for being 1:1 with `User`) no longer fit. Ordered by `createdAt, id` (attach
order) wherever shown, the same convention `SupportNote` already uses for its own ordering; no separate
position column. List/detail queries select a cheap relation `_count` to compute a `screenshotCount`;
the blobs are never pulled in except by the one route that serves a single image's bytes.

**Server.** `POST /api/support/tickets/:id/screenshot` (`server/src/routes/support.js`) — a second,
separate call after ticket creation, same split as `POST/DELETE /auth/me/avatar` being its own route
apart from the user-update route (`routes/avatar.js`). Takes up to 10 files per call
(`multer.array('screenshots', 10)`) and can be called more than once for the same ticket; the
cumulative count across every call is what's capped at 10, not just one request's file count. Owner-
scoped: a missing ticket and someone else's ticket both 404. Gated by the same `HELP_SUPPORT_ENABLED`
flag as ticket creation — no new flag. A hardcoded 5MB-per-file cap and a `JPEG/PNG/WEBP`-only
allowlist (not env-configurable: a core capability, not a cost-tunable AI feature, same reasoning as
`AVATAR_MAX_FILE_SIZE_MB`), re-validated server-side by magic-byte sniffing
(`lib/fileValidation.js`'s `sniffMimeType`) regardless of the client's declared type — atomically: if
any file in a batch fails, nothing from that request is persisted. Exceeding the count, in one request
or across calls, is a plain 400 (`TOO_MANY_SCREENSHOTS`), the same shape Coach's own multi-file
attachment cap already uses (`attachments/uploadGate.js`'s identical `LIMIT_FILE_COUNT` case).
`GET /api/admin/support/tickets/:id/screenshots` (`server/src/routes/adminSupport.js`) lists metadata
only; `GET .../screenshots/:screenshotId` serves one image's bytes, checking the screenshot's own
`ticketId` matches the `:id` in the URL. Both stay `requireRole('super_admin')` — not public like
`GET /users/:userId/avatar`, since this is sensitive internal data, not a public profile photo.

**Client.** Each screenshot is downscaled before upload with the existing Snap-to-Lesson helper,
`lib/imageDownscale.ts`'s `downscaleImage` (1600px long edge, never upscaled, best-effort — reused
rather than duplicated), batched the same way `GeneratorPage.tsx`/`SlidesGeneratorPage.tsx` already
batch their own picks (`Promise.all(files.map(downscaleImage))`). `components/HelpSupport.tsx`'s
`BugView` holds up to 10 as an array; the file input allows multi-select, picking is additive across
several selections up to the cap, and the "Attach screenshot" control hides once at 10 — the same
proactive-disable-plus-reactive-message pattern Coach's own attachment cap already uses
(`hooks/useAttachments.ts`, `lib/attachmentValidation.ts`'s `validateNewAttachments`): a batch that
would exceed the cap accepts what fits and reports the rest in one message, styled with the same
`.attachment-error` treatment `Composer.tsx` uses for its own cap message (not a toast, not a native
alert). Submitting creates the ticket first (the JSON contract is unchanged) and, if any screenshots
were attached, uploads the whole batch as one second call. A failed batch upload never fails the
ticket — the success view still shows, with a non-blocking warning. The admin ticket page fetches each
screenshot through the existing authenticated `apiDownload()` helper (`client/src/api.ts`) and renders
a small gallery from object URLs, not bare `<img src>` tags, since these routes need auth a plain image
tag can't send.

**Mobile.** The same flow, ported to `mobile/src/screens/HelpSupportScreen.tsx`'s `BugView`, using
`expo-image-picker` (already a dependency, already used by the mobile avatar upload) — gallery pick
only, no `allowsEditing`/square crop (unlike the avatar picker, a screenshot must not be force-cropped).
`allowsMultipleSelection` + `selectionLimit` (both supported by the installed `expo-image-picker`
version) let the native picker itself enforce the remaining slots within one pick; a second pick adding
on top of an earlier one is re-checked the same "accept what fits, report the rest" way as web. Mobile
has no toast system, so both the cap message and a screenshot-upload failure are shown as inline text
(the cap message in the form itself, the upload failure as a note on the success screen) rather than a
toast or a native `Alert.alert` — `Alert.alert` is an established pattern elsewhere in this app, but
only for permission prompts and destructive-action confirmations, never for this class of message. The
existing mobile admin Support Inbox screens do not yet show screenshots at all — out of scope for this
change, a possible follow-up.
