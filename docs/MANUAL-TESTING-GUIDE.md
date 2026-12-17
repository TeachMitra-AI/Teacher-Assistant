# Teacher Assistant — Manual Testing Guide

> **Status: Current.** Covers the React (`client/`) + Node/Express (`server/`) application as
> implemented today, including My Library, the Lesson Plan Workspace, Workspace AI Assist,
> Print/Export, and the Quiz & Worksheet Generator — structured/schema-validated AI generation,
> the exam-paper letterhead ("Paper details"), and KaTeX math rendering. Every test case below was
> written against verified source behavior.
>
> **Mobile/responsive:** this guide keeps a concise mobile **regression** section (area P).
> Detailed mobile coverage — the bottom navigation, essentials-only top bar, adaptive Coach
> scrolling, safe-area handling, and the breakpoint/theme matrix — lives in
> **[`MOBILE-RESPONSIVE-TESTING-GUIDE.md`](./MOBILE-RESPONSIVE-TESTING-GUIDE.md)**.

## 1. Purpose

This guide lets a developer or QA engineer manually verify the current application **without
reading the source code**. It covers authentication, role-based access, the AI Coach, history,
response actions, My Library, resource ownership/isolation, the Lesson Plan Workspace, Workspace
AI Assist, Print/Export, the Admin Dashboard and Management, theming, responsiveness,
accessibility, error handling, persistence, and safe security checks.

Mark each case using the checklist in [Section 25](#25-test-execution-checklist):
⬜ Not Run · ✅ Pass · ❌ Fail · ⚠️ Blocked.

## 2. Prerequisites

- **Node.js 18+** (20 recommended) and npm.
- A valid **Google Gemini API key** (AI test cases need this; UI-only cases do not).
- Two modern browsers or one browser + a private/incognito window (for two-user isolation tests).
- Chrome or Edge recommended for voice input (Web Speech API).

> **Windows / PowerShell:** if `npm`/`npx` are blocked (`running scripts is disabled on this
> system`), either run `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`
> once, or use the `.cmd` forms (`npm.cmd`, `npx.cmd`) shown below.

## 3. Test Environment Setup

Run from the repository root. Use placeholders — never paste real secrets into tracked files.

```bash
# 1. Install dependencies
cd server && npm install          # Windows: npm.cmd install
cd ../client && npm install       # Windows: npm.cmd install

# 2. Configure environment
cd ../server
cp .env.example .env              # Windows PowerShell: Copy-Item .env.example .env
#   Edit server/.env and set:
#     GEMINI_API_KEY=<your-gemini-api-key>
#     JWT_SECRET=<a-long-random-secret>
cd ../client
cp .env.example .env              # Windows PowerShell: Copy-Item .env.example .env
#   (VITE_API_BASE defaults to http://localhost:3000/api)

# 3. Database: apply migrations, generate client, seed demo data
cd ../server
npx prisma migrate dev            # Windows: npx.cmd prisma migrate dev
npx prisma generate               # Windows: npx.cmd prisma generate
npm run seed                      # demo schools + accounts (all password demo1234)

# 4. Start the backend (terminal A)
npm run dev                       # or: npm start

# 5. Start the frontend (terminal B)
cd ../client
npm run dev                       # default http://localhost:5173

# 6. Verify backend health
curl http://localhost:3000/api/health   # -> {"status":"ok","timestamp":"..."}
```

Open the URL Vite prints (default **http://localhost:5173**).

**Optional — inspect the database (persistence tests):**
```bash
cd server
npx prisma studio                 # opens a local GUI at http://localhost:5555
```

## 4. Test Accounts / Roles

All seeded demo accounts use the password **`demo1234`** and are **development-only**. Sign in
with **email + password** — no school code. A school code is required only when *creating* an
account, to pick the tenant.

| Email | School | Role | Sees |
| --- | --- | --- | --- |
| `teacher@example.com` | `RAMPUR01` | Teacher | Only their own history & library; Coach, Library, Settings |
| `admin.rampur01@example.com` | `RAMPUR01` | School Admin | + Dashboard/Manage for their **own school** |
| `rp.rampur01@example.com` | `RAMPUR01` | Resource Person | + Dashboard/Manage for their **whole district** |
| `superadmin@example.com` | `RAMPUR01` | Super Admin | + Dashboard/Manage for **all schools**, create schools, change roles |
| `sunita@example.com` | `RAMPUR02` | Teacher | Own data only (second school — useful for isolation tests) |
| `ravi@example.com` | `DELHI01` | Teacher | Own data only (third school) |

Seeded accounts are created `active` so they sign in immediately. **Accounts created through the
Register tab start `pending`** and cannot sign in until an approver acts — see TC-AUTH-006.

**Role visibility summary**
- **Teacher:** Coach, Library, Settings. No Dashboard/Manage links or access.
- **School Admin / Resource Person / Super Admin:** all of the above **plus** the Dashboard link
  and `/admin`, `/admin/manage`.
- **Super Admin only:** create schools, change user roles.
- **Approving/rejecting sign-ups:** `school_admin` (own school) and `super_admin` (any school)
  only. A `resource_person` sees the pending queue but gets no Approve/Reject buttons.

**Optional integrations.** Two features need external credentials and are simply switched off
without them — neither blocks any other test:

| Feature | Env vars | Unset behaviour |
| --- | --- | --- |
| Google Sign-In | `GOOGLE_CLIENT_ID` + client `VITE_GOOGLE_CLIENT_ID` | Google buttons hidden; `POST /auth/google` returns 503 |
| Password-reset email | `BREVO_API_KEY`, `EMAIL_FROM`, `APP_URL` | "Forgot password" responds normally, but no email is sent |

---

## Manual Test Case Format

Each case has a unique ID, preconditions, steps, and an expected result. Terms:
- **"Log in as X"** = go to `/login`, enter that account's email + password, submit.
- **App URL** = `http://localhost:5173` (adjust if Vite prints a different port).

---

## 5. A — Authentication

### TC-AUTH-001 — Valid teacher login
**Preconditions:** Demo data seeded; app open at `/login`.
**Steps:**
1. On the **Sign in** tab, enter email `teacher@example.com` and password `demo1234`.
   Note there is **no school code field** on this tab.
2. Click the submit button.
**Expected:** Authenticated; redirected to the Coach page (`/`). Primary nav shows **Coach**,
**Library**, and **Generator** with a profile chip; **no** Dashboard link. (On desktop these are
top-bar links; at ≤640px they appear in the fixed bottom navigation instead — see the
[Mobile & Responsive Testing Guide](./MOBILE-RESPONSIVE-TESTING-GUIDE.md).)

### TC-AUTH-002 — Unknown email
**Preconditions:** At `/login`.
**Steps:** Enter `ghost@example.com` / `demo1234`; submit.
**Expected:** Rejected with "Incorrect email or password." — the **same** message a wrong password
gives, so the response never reveals whether an account exists. Stays on `/login`.

### TC-AUTH-003 — Wrong password
**Steps:** `teacher@example.com` / `wrong-password`; submit.
**Expected:** Rejected with the identical "Incorrect email or password." message as TC-AUTH-002.

### TC-AUTH-004 — Malformed email
**Steps:** Enter `not-an-email` / `demo1234`; submit.
**Expected:** Rejected as a validation error (400), *not* a credentials error — a bad address
format says nothing about who exists.

### TC-AUTH-005 — Account lockout after repeated failures
**Steps:** With `teacher@example.com`, submit a wrong password 5 times in a row.
**Expected:** After the 5th failure the account is locked; a "Too many attempts. Try again in N
minute(s)." message appears (HTTP 423). The **correct** password is also refused until the lockout
expires.
> Note: default lockout is 15 minutes. Use a **different** account for later tests, or wait it out.
> A successful password reset (TC-AUTH-013) clears the lockout immediately.

### TC-AUTH-006 — Self-registration creates a PENDING account
**Preconditions:** At `/login`, **Register** tab.
**Steps:** Enter school code `RAMPUR01`, name `QA Tester 1`, email `qa1@example.com`,
password `qa-pass-1234`; submit.
**Expected:** A "your registration needs approval" screen appears. **No session is issued** — you
are *not* taken to Coach. Signing in with those credentials now is refused with a
`pending_approval` message.

### TC-AUTH-007 — Approve a pending sign-up
**Preconditions:** TC-AUTH-006 done. Logged in as `admin.rampur01@example.com` (or
`superadmin@example.com`).
**Steps:** Go to **Manage → Pending teachers**, find `qa1@example.com`, click **Approve**.
**Expected:** The row disappears from the queue. `QA Tester 1` can now sign in normally and lands
on Coach as a **teacher**. An audit `Event` of type `user_approved` is written, naming the
acting admin.

### TC-AUTH-008 — Reject a pending sign-up
**Preconditions:** Register a second account, e.g. `qa2@example.com`. Logged in as a
`school_admin`/`super_admin`.
**Steps:** In **Manage → Pending teachers**, click **Reject** on that row.
**Expected:** Row disappears; an `user_rejected` Event is written. Signing in as that user is
refused with a `registration_rejected` message.
> Known limitation: rejection is **final**. The same email cannot re-register at that school (409),
> and the account cannot be re-approved — it no longer appears in the pending queue.

### TC-AUTH-009 — resource_person can see the queue but not act
**Preconditions:** Logged in as `rp.rampur01@example.com`, with at least one pending sign-up.
**Expected:** **Manage → Pending teachers** lists the pending rows, but **no** Approve/Reject
buttons and no "Decision" column are rendered.

### TC-AUTH-010 — Register duplicate email at same school
**Steps:** On **Register**, use `RAMPUR01` + any name + `teacher@example.com` + any password.
**Expected:** Rejected (409) with "An account with this email already exists at this school."

### TC-AUTH-011 — The same NAME twice is now allowed
**Steps:** Register `RAMPUR01` + name `Demo Teacher` + a **new** email + a password.
**Expected:** Accepted (pending). Name is display-only and no longer the identity key — this is
the collision problem the email migration was built to fix.

### TC-AUTH-012 — Forgot password (needs `BREVO_API_KEY`)
**Preconditions:** An **active** account that has a password (not Google-only).
**Steps:** `/login` → **Forgot your password?** → enter the address → submit.
**Expected:** A generic "check your inbox" response — **identical** whether or not the address
exists. If email is configured, a reset message arrives with a link to
`/reset-password/<token>`.
> Requesting a second reset invalidates the first link.
> Google-only accounts and pending/rejected accounts get the same generic response but **no** email.

### TC-AUTH-013 — Reset password
**Preconditions:** A valid link from TC-AUTH-012.
**Steps:** Open the link, set a new password of at least 8 characters, submit.
**Expected:** Success. The **old password no longer works**, the new one does, and **every existing
session for that user is revoked** (other logged-in devices are signed out). Any account lockout is
cleared.

### TC-AUTH-014 — Reset link is single-use and expiring
**Steps:** Re-open the same link from TC-AUTH-013 and submit again.
**Expected:** "This reset link is invalid or has expired. Please request a new one." The **same**
message is shown for an unknown, expired, or malformed token — no schema text or internal detail
is ever exposed.

### TC-AUTH-015 — Google sign-up (needs `GOOGLE_CLIENT_ID`)
**Preconditions:** Both `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID` set to the same value, and
the app's origin (e.g. `http://localhost:5173`) added to **Authorized JavaScript origins** in the
Google Cloud Console.
**Steps:** **Register** tab → note the Google button is **greyed out and unclickable** until a
school code is entered → type `RAMPUR01` → the button activates → continue with Google.
**Expected:** Same approval path as TC-AUTH-006 — a pending account, no session. After an admin
approves, Google sign-in works.

### TC-AUTH-016 — Google sign-in without an account
**Steps:** **Sign in** tab → continue with Google using an account that has never registered here.
**Expected:** "No account here uses that Google address yet. Switch to Register and enter your
school code to sign up." No account is created.
> Note: sign-in matches on Google's stable `sub`, **not** on email. An address registered with a
> *password* will therefore report not-registered on the Google button — that is deliberate, so a
> Google token can never take over a password account.

### TC-AUTH-017 — One email, accounts at two schools
**Preconditions:** The same email registered and approved at two different school codes.
**Steps:** Sign in with that email and password.
**Expected:** Instead of a session, a **"which school?"** picker lists both. Choosing one issues a
session scoped to that school.

### TC-AUTH-018 — Logout
**Preconditions:** Logged in.
**Steps:** Open the profile menu (top-right) → **Sign out**.
**Expected:** Session cleared; redirected to `/login`. Navigating to `/` redirects back to `/login`.

### TC-AUTH-019 — Session persistence across reload
**Preconditions:** Logged in.
**Steps:** Refresh the browser (F5).
**Expected:** Still logged in (session restored via `/api/auth/me`); the same page loads without
returning to `/login`.

### TC-AUTH-020 — Silent token refresh (long session)
**Preconditions:** Logged in. (Access token TTL is short, default 15m.)
**Steps:** Leave the app idle past the access-token TTL, then perform an action (e.g. open Library).
**Expected:** The action succeeds without a forced re-login — the client silently refreshes the
token once (`POST /api/auth/refresh`). *(Optional/observational; may require waiting.)*

### TC-AUTH-021 — Protected route requires auth
**Preconditions:** Logged out.
**Steps:** Manually visit `http://localhost:5173/library`.
**Expected:** Redirected to `/login` (client route guard); no protected content shown.

---

## 6. B — Role-Based Access Control

### TC-RBAC-001 — Teacher navigation
**Preconditions:** Logged in as `Demo Teacher`.
**Expected:** Primary nav shows **Coach**, **Library**, **Generator** only. No **Dashboard** link
(desktop: top bar; ≤640px: bottom navigation).

### TC-RBAC-002 — Teacher cannot reach admin routes
**Steps:** As `Demo Teacher`, visit `http://localhost:5173/admin` then `/admin/manage`.
**Expected:** Redirected to `/` (Coach); no dashboard/management UI shown.

### TC-RBAC-003 — School Admin navigation & scope
**Preconditions:** Logged in as `Rampur Admin`.
**Expected:** **Dashboard** link visible. `/admin` and `/admin/manage` load. Analytics/users are
scoped to **their own school** only.

### TC-RBAC-004 — Resource Person district scope
**Preconditions:** Logged in as `Rampur RP`.
**Expected:** Dashboard loads with data for **all schools in the same district** (RAMPUR01 +
RAMPUR02 share the "Rampur" district).

### TC-RBAC-005 — Super Admin full scope
**Preconditions:** Logged in as `Super Admin`.
**Expected:** Dashboard shows **all schools**; the Manage page shows the **Create school** form
and the ability to change user roles.

### TC-RBAC-006 — Non-super-admin cannot create schools / change roles
**Preconditions:** Logged in as `Rampur Admin`.
**Steps:** Open `/admin/manage`.
**Expected:** No "Create school" form (super-admin only) and no role-change control. The user list
is limited to their scope.

### TC-RBAC-007 — Server-side enforcement (defense in depth)
**Preconditions:** Logged in as `Demo Teacher`; browser dev tools open.
**Steps:** From the console, call the admin analytics endpoint with the teacher's token:
`fetch('/api/admin/analytics',{headers:{Authorization:'Bearer '+localStorage.getItem('auth_token')}}).then(r=>console.log(r.status))` (adjust base URL to `http://localhost:3000/api`).
**Expected:** HTTP **403** (role enforced server-side, not just hidden in the UI).

---

## 7. C — Coach / AI

> AI cases require a valid `GEMINI_API_KEY`.

### TC-COACH-001 — Ask a normal question
**Preconditions:** Logged in as a teacher; Coach page.
**Steps:** Type "How do I keep a large class engaged?"; submit.
**Expected:** A loading indicator appears, then a structured AI answer renders in the thread. A new
history entry appears in the sidebar.

### TC-COACH-002 — Grade / Subject context
**Steps:** Set **Grade** = `Class 3-5` and **Subject** = `Mathematics` in the context bar, then ask
"Explain borrowing in subtraction with zeros."
**Expected:** The answer references the chosen grade/subject; context is applied.

### TC-COACH-003 — More Context (classroom type / issue type)
**Steps:** Open **More context**, set Classroom type and Issue type, then submit a question.
**Expected:** The popover applies without layout overflow; the request succeeds and history records
the context.

### TC-COACH-004 — Language selection
**Steps:** Change the language selector to **हिंदी (hi)**; ask a question.
**Expected:** The AI answer is returned in Hindi.

### TC-COACH-005 — Hinglish
**Steps:** Set language to **Hinglish**; ask a question.
**Expected:** Answer is a natural Hindi+English mix in Roman script.

### TC-COACH-006 — Empty submission guard
**Steps:** Leave the composer empty; try to submit.
**Expected:** Blocked with a "Please enter a question" toast; no request sent.

### TC-COACH-007 — Retry after an error
**Preconditions:** Force a failure (see TC-ERR-002) or use a transient failure.
**Steps:** After an errored turn, click **Retry**.
**Expected:** The turn re-runs; on success the answer replaces the error state.

### TC-COACH-008 — Long prompt limit
**Steps:** Paste a very long question (>500 characters) and submit.
**Expected:** Rejected client- or server-side (max query length is 500 chars); a clear error is
shown, not a crash.

---

## 8. D — Quick Actions (Welcome screen)

### TC-QA-001 — Quick action seeds the composer
**Preconditions:** Logged in; a fresh Coach page (no turns) shows the welcome screen.
**Steps:** Click **Create a Lesson Plan**.
**Expected:** The composer is pre-filled with a starter prompt (e.g. "Create a lesson plan for ")
and focused; it is **not** auto-submitted.

### TC-QA-002 — Each quick action
**Preconditions:** Run at tablet/desktop width (≥641px), where the welcome screen shows all 5 quick
actions. On mobile (≤640px) only the top 3 are shown — _Create Assessment_ and _Manage Classroom_
are hidden there (presentation-only; both remain available on tablet/desktop and via the Generator).
See TC-MOB-021/026 in the mobile guide.
**Steps:** Repeat for **Create Classroom Activity**, **Explain a Concept**, **Create Assessment**,
**Manage Classroom**.
**Expected:** Each seeds its corresponding starter prompt into the composer.

### TC-QA-003 — Admin shortcuts on welcome screen
**Preconditions:** Logged in as an admin; fresh Coach page.
**Expected:** Admin shortcut cards (**Dashboard**, **Manage**) are shown and navigate to `/admin`
and `/admin/manage`. Teachers do not see these.

---

## 8A. D — Onboarding (welcome intro & contextual tips)

First-run onboarding state persists per account in `preferences.onboarding`
(`seenWelcomeIntro`, `dismissedTips[]`), so it follows the user across devices and survives a
browser-data wipe. To re-test a first-run state, clear it in Prisma Studio (see TC-DB-005): set the
user's `preferences` to `null`. Reopening the intro via **Getting started** is view-only and never
resets the stored state.

### TC-ONB-001 — First-run welcome intro
**Preconditions:** A user who has never dismissed the intro (fresh account, or `preferences` cleared); fresh Coach page.
**Expected:** Below the greeting, a "Getting started — Here's what you can do" card lists the app's
features (Coach, My Library, Generator, Workspace, AI Assist). Teachers see 5; admins also see a
**Manage & Dashboard** card.

### TC-ONB-002 — The intro is shown only once
**Steps:** Either click **Got it — let's start** / the ×, **or** just start using the app (submit a
question) without dismissing. Reload the page (or log out and back in).
**Expected:** The card disappears and does **not** reappear on the next session. The "seen" gate
(`preferences.onboarding.seenWelcomeIntro = true`) is persisted on **either** an explicit dismissal
**or** first engagement — so a teacher who starts using the app without clicking "Got it" is not
re-onboarded next login. (Contextual tips, by contrast, persist only when closed with their own ×.)

### TC-ONB-003 — "Getting started" re-entry
**Steps:** Open the account menu (top-right) → **Getting started**.
**Expected:** Navigates to Coach and re-shows the intro. Closing it again does not reset anything —
reopening is view-only (the stored `seenWelcomeIntro` stays `true`).

### TC-ONB-004 — Contextual tips on first visit
**Preconditions:** A user who hasn't dismissed the tips (fresh, or `dismissedTips` cleared).
**Expected:** An inline tip appears on first visit at the top of **My Library** and the **Generator**,
at the top of the **Workspace** (open any saved resource to edit), and inside the Workspace
**AI Assist** section. Each sits in normal flow and covers no controls.

### TC-ONB-005 — Tips dismiss independently and persist
**Steps:** Dismiss one tip (×). Reload the page, then visit the other features.
**Expected:** Only the dismissed tip stays hidden; the others still appear on their first visit. Each
dismissed id is appended to `preferences.onboarding.dismissedTips` (siblings and `seenWelcomeIntro`
are preserved).

### TC-ONB-006 — Theme / mobile
**Expected:** Intro and tips render correctly in light and dark themes and at mobile width
(single-column intro grid, full-width CTA, tips wrap with no horizontal scroll). See the mobile guide.

---

## 9. E — Conversation History

### TC-HIST-001 — History entry is created
**Steps:** Ask a question; check the sidebar.
**Expected:** A new entry with the question text appears at the top of the history list.

### TC-HIST-002 — Open a past answer (no new API call)
**Steps:** Click a history entry.
**Expected:** The saved answer loads instantly into the thread without a new AI request.

### TC-HIST-003 — New chat
**Steps:** Click **New chat**.
**Expected:** The thread clears; the welcome screen returns; context resets.

### TC-HIST-004 — Delete a single history entry
**Steps:** Use the delete control on one history item; confirm if prompted.
**Expected:** That entry is removed (optimistically) and stays gone after reload.

### TC-HIST-005 — Clear all history
**Steps:** Use **Clear all** and press **Cancel**. Use **Clear all** again, type `DELETE`, then press **Delete all**.
**Expected:** **Delete all** is disabled until `DELETE` is typed (capitals don't matter); Cancel deletes nothing. After confirming, all history entries are removed and the empty state is shown.

### TC-HIST-006 — Empty state
**Preconditions:** A teacher with no history (e.g. a freshly registered account).
**Expected:** The sidebar shows an empty-history state rather than an error.

---

## 10. F — Response Actions

### TC-RESP-001 — Read aloud
**Steps:** On an answer, click **🔊 Read aloud**.
**Expected:** Text-to-speech begins; the control toggles to **Stop**; clicking again stops playback.
*(Requires a browser with SpeechSynthesis and audio output.)*

### TC-RESP-002 — Copy
**Steps:** Click **📋 Copy** on an answer.
**Expected:** A success toast; the answer text is on the clipboard (paste to verify).

### TC-RESP-003 — Share to WhatsApp
**Steps:** Click **💬 WhatsApp**.
**Expected:** A WhatsApp share URL opens (new tab / app) pre-filled with the answer text.

### TC-RESP-004 — Feedback helpful / not helpful
**Steps:** Click 👍 then (on another answer) 👎.
**Expected:** The choice is highlighted and a "Thanks for your feedback" toast appears; the rating
persists on that turn. (Feeds the admin analytics helpful ratio.)

---

## 11. G — AI Follow-Up Actions

> These resubmit a new, self-contained request based on the original question.

### TC-FUP-001 — Make it simpler
**Steps:** Under an answer, click **Make it simpler**.
**Expected:** A new turn is submitted and a simpler answer is returned.

### TC-FUP-002 — Create a worksheet
**Expected:** A new turn asks for a printable worksheet and returns one.

### TC-FUP-003 — 5-minute activity
**Expected:** A new turn returns a quick 5-minute classroom activity.

### TC-FUP-004 — Translate to Hindi
**Steps:** Click **Translate to Hindi**.
**Expected:** The language switches to Hindi and a Hindi answer is produced.

### TC-FUP-005 — Translate to English
**Expected:** Produces an English answer (language switches to English).

---

## 12. H — My Library

### TC-LIB-001 — Save an answer to Library
**Preconditions:** An AI answer is on screen.
**Steps:** Click **Save to Library**; review the auto-filled **Title** and suggested **Type**; click **Save**.
**Expected:** A "Saved to your library" toast; the button shows a **Saved** state.

### TC-LIB-002 — Auto-filled title & suggested type
**Steps:** Ask "Create a lesson plan for fractions" then open **Save to Library**.
**Expected:** Title is pre-filled from the question; Type defaults sensibly (e.g. **Lesson Plan**).

### TC-LIB-003 — Empty title guard
**Steps:** In the Save popover, clear the Title; click Save.
**Expected:** Blocked with a "Please enter a title" error.

### TC-LIB-004 — Library listing
**Steps:** Go to **Library** (top nav).
**Expected:** Saved resources appear as cards (type, title, snippet, grade/subject, date), newest first.

### TC-LIB-005 — Search
**Steps:** Type a keyword present in a saved title/content into the search box.
**Expected:** The list filters (debounced) to matching resources.

### TC-LIB-006 — Type filter
**Steps:** Click a type filter (e.g. **Lesson Plan**), then **All**.
**Expected:** The list narrows to that type, then shows everything again.

### TC-LIB-007 — Empty state (no resources)
**Preconditions:** A teacher with no saved resources.
**Expected:** An empty-library message with a "Go to Coach" action.

### TC-LIB-008 — No-results state (filtered)
**Steps:** Search for a string that matches nothing.
**Expected:** A "No matching resources" message (distinct from the empty-library state).

### TC-LIB-009 — Resource detail view
**Steps:** Click a resource card.
**Expected:** The detail page (`/library/:id`) renders the title, type, grade/subject, updated date,
rendered Markdown content, and **Edit** + **Delete** controls.

### TC-LIB-010 — Delete a resource
**Steps:** From the detail page or a card, click **Delete**; confirm.
**Expected:** A "Resource deleted" toast; the resource is removed and stays gone after reload.

---

## 13. I — Resource Ownership / Isolation

### TC-ISO-001 — Teacher B cannot see Teacher A's resources in the list
**Preconditions:** Two teachers in different browsers/windows: A = `RAMPUR01 / Demo Teacher`,
B = `RAMPUR02 / Sunita Devi`.
**Steps:** As A, save a resource. As B, open **Library**.
**Expected:** B's library does **not** include A's resource.

### TC-ISO-002 — Direct URL access is blocked
**Steps:** Note the ID of A's resource (URL `/library/<id>`). As B, visit `/library/<id>`.
**Expected:** B sees a "This resource no longer exists" style 404 state — existence is not leaked.

### TC-ISO-003 — Direct API access is blocked
**Steps:** As B (console), `GET http://localhost:3000/api/resources/<A's id>` with B's bearer token.
**Expected:** HTTP **404** (same response as a non-existent id).

### TC-ISO-004 — Cross-user edit blocked
**Steps:** As B (console), `PATCH /api/resources/<A's id>` with `{ "title": "hacked" }`.
**Expected:** HTTP **404**; A's resource is unchanged (verify as A or in Prisma Studio).

---

## 14. J — Resource Workspace (Edit)

### TC-WS-001 — Open the workspace
**Steps:** Open a saved resource → click **Edit**.
**Expected:** Route `/library/:id/edit` loads; a document-style editor with a sticky toolbar
(**Back**, workspace title, **Print / Export**, **Save Changes**). A lesson-plan resource shows
"Lesson Plan Workspace"; other types show "Resource Workspace".

### TC-WS-002 — Save button disabled when unchanged
**Expected:** On first load with no edits, **Save Changes** is disabled.

### TC-WS-003 — Edit the title
**Steps:** Change the title field.
**Expected:** Save Changes becomes enabled.

### TC-WS-004 — Edit type / grade / subject / language
**Steps:** Change the **Type** select, **Grade** (datalist input), **Subject** (datalist input),
and **Language** select.
**Expected:** Each edit marks the form dirty; values persist in the fields.

### TC-WS-005 — Edit content
**Steps:** Modify the Markdown content in the editor textarea.
**Expected:** Dirty state set; text updates.

### TC-WS-006 — Edit ⇄ Preview toggle
**Steps:** Click **Preview**, then **Edit**.
**Expected:** Preview renders the current Markdown as formatted HTML; Edit returns to the raw
textarea with edits intact.

### TC-WS-007 — Save changes
**Steps:** With edits made, click **Save Changes**.
**Expected:** A "Saving…" state (button disabled), then a "Changes saved" toast; Save Changes
becomes disabled again (form no longer dirty).

### TC-WS-008 — Persistence after reload
**Steps:** After saving, refresh the page.
**Expected:** The saved values (title/type/grade/subject/language/content) are shown.

### TC-WS-009 — "No changes to save"
**Steps:** Make an edit, revert it manually to the original value, click Save (if enabled) — or make
a whitespace-only title change and save.
**Expected:** An informational "No changes to save" toast (no needless PATCH); no error.

### TC-WS-010 — Unsaved-changes warning on Back/Cancel
**Steps:** Make an edit, then click **Back**.
**Expected:** A confirm dialog warns about unsaved changes; **Cancel** stays on the page, **OK**
navigates away discarding edits.

### TC-WS-011 — Unsaved-changes warning on refresh/close
**Steps:** Make an edit, then refresh or close the tab.
**Expected:** The browser's native "Leave site?" prompt appears (beforeunload guard active only
while dirty).

### TC-WS-012 — Empty title blocked on save
**Steps:** Clear the title; click Save Changes.
**Expected:** Blocked with a "Please enter a title" error; nothing saved.

### TC-WS-013 — Long title does not break layout
**Steps:** Enter a very long title.
**Expected:** No horizontal overflow; the toolbar and document remain usable.

---

## 15. K — Workspace AI Assist

> Requires a valid `GEMINI_API_KEY`. Suggestions are **never** auto-applied or auto-saved.

### TC-WSAI-001 — Make it simpler (generate + preview)
**Preconditions:** In the workspace for a resource with content.
**Steps:** In **AI Assist**, click **Make it simpler**.
**Expected:** A loading spinner on the action; then a **Suggested revision** dialog opens showing a
rendered preview and **Apply / Cancel**.

### TC-WSAI-002 — Cancel a suggestion
**Steps:** In the preview dialog, click **Cancel** (or the ✕).
**Expected:** The dialog closes; the editor content is **unchanged**.

### TC-WSAI-003 — Apply does not auto-persist
**Steps:** Generate a suggestion → **Apply to editor**.
**Expected:** The editor content is replaced with the suggestion; a "Suggestion applied — review and
Save" toast; the form is now **dirty** but **not saved**. Reloading **without** saving discards it.

### TC-WSAI-004 — Apply then Save then reload
**Steps:** Apply a suggestion → **Save Changes** → refresh.
**Expected:** The applied content persists after reload.

### TC-WSAI-005 — Add classroom activities
**Steps:** Click **Add classroom activities** → preview.
**Expected:** The suggestion keeps the original document and appends a "Classroom Activities" section.

### TC-WSAI-006 — Add assessment questions
**Expected:** The suggestion appends an "Assessment Questions" section (5–8 questions).

### TC-WSAI-007 — Adapt for another grade (requires target grade)
**Steps:** Click **Adapt for another grade**. Without choosing a grade, click Generate.
**Expected:** Blocked with a "Choose a target grade first" error. After selecting a grade and
clicking **Generate**, a suggestion adapted to that grade is produced.

### TC-WSAI-008 — Buttons disabled while one action runs
**Steps:** Start an action and watch the other AI buttons.
**Expected:** Other AI Assist actions are disabled until the running one completes.

---

## 16. L — Print / Export PDF

### TC-PRINT-001 — Open print preview
**Preconditions:** In the workspace for a resource with content.
**Steps:** Click **Print / Export**.
**Expected:** The browser print dialog opens showing a clean document.

### TC-PRINT-002 — App chrome is hidden
**Expected:** The print preview shows **no** top navigation, sidebar, toolbar, editor controls,
AI Assist buttons, or toasts.

### TC-PRINT-003 — Content & metadata present
**Preconditions:** A non-assessment resource (e.g. a lesson plan).
**Expected:** The printed page includes subtle "Teacher Assistant" branding, the title, and the
metadata line (type, grade, subject, language) plus the updated date, followed by the content.
> **Exception — assessments:** a Quiz/Worksheet prints as a clean exam paper using the letterhead
> (school name, exam name, Class/Subject, Name/Roll No., etc.) instead of the generic branding/
> title/metadata block above. See TC-GEN-019/020/031 in Section 24.

### TC-PRINT-004 — White background & dark text
**Expected:** The sheet has a white background with dark text.

### TC-PRINT-005 — Print from dark mode
**Steps:** Enable dark theme, then click **Print / Export**.
**Expected:** The print output is **still** white background / dark text (theme does not bleed into print).

### TC-PRINT-006 — Save as PDF
**Steps:** In the print dialog, choose "Save as PDF" and save.
**Expected:** A readable PDF is produced matching the preview.

### TC-PRINT-007 — Long content pagination
**Preconditions:** A long resource (multiple sections/pages).
**Expected:** Content flows across pages; headings are not orphaned at the bottom of a page where
avoidable (page-break rules applied).

### TC-PRINT-008 — Print does not affect normal styles
**Steps:** After closing the print dialog, interact with the app.
**Expected:** The on-screen UI is unchanged (print styles are print-only).

---

## 17. M — Admin Dashboard

### TC-DASH-001 — Dashboard loads (admin)
**Preconditions:** Logged in as an admin; some queries exist (ask a few as a teacher first).
**Steps:** Open **Dashboard** (`/admin`).
**Expected:** Summary totals (queries, teachers, active teachers, feedback, helpful ratio) and
charts render.

### TC-DASH-002 — Charts render
**Expected:** Queries-by-day (area), by-subject (bar), by-issue-type (bar), by-language (pie), and
a top-questions list are shown, populated from real data.

### TC-DASH-003 — Empty-data handling
**Preconditions:** A scope with no queries.
**Expected:** Charts show a "No data yet." placeholder instead of erroring.

### TC-DASH-004 — Scope correctness
**Steps:** Compare the dashboard as `Rampur Admin` (own school) vs `Super Admin` (all schools).
**Expected:** Super Admin totals are ≥ School Admin totals; scoping matches the role.

### TC-DASH-005 — Overview/Manage sub-tabs
**Expected:** The admin sub-nav offers **Overview** and **Manage**, navigating to `/admin` and
`/admin/manage`.

---

## 18. N — Admin Management

### TC-MANAGE-001 — User list (scoped)
**Preconditions:** Logged in as an admin; open `/admin/manage`.
**Expected:** A list of users within scope (name, email, role, school, status, last login) — no password hashes.

### TC-MANAGE-002 — Create a school (super admin)
**Preconditions:** Logged in as `Super Admin`.
**Steps:** Fill the Create-school form (name, unique code ≥ 3 chars, optional district/state); submit.
**Expected:** The school is created and appears in the schools list; a success toast.

### TC-MANAGE-003 — Duplicate school code rejected
**Steps:** Try to create a school with an existing code (e.g. `RAMPUR01`).
**Expected:** Rejected (409) with an "already exists" message.

### TC-MANAGE-004 — Change a user's role (super admin)
**Steps:** As `Super Admin`, change a teacher's role (e.g. to School Admin).
**Expected:** The role updates in the list; that user gains/loses admin access on their next
session accordingly.

### TC-MANAGE-005 — Revoke a user's sessions
**Steps:** As an admin, use the "revoke sessions" action on a user within scope.
**Expected:** Success; the target user is forced to log in again (within one access-token TTL).

### TC-MANAGE-006 — Non-super-admin restrictions
**Preconditions:** Logged in as `Rampur Admin`.
**Expected:** No Create-school form and no role-change control; only the scoped user list.

---

## 19. O — Theme

### TC-THEME-001 — Toggle dark/light
**Steps:** Click the sun/moon toggle in the top bar.
**Expected:** The UI switches between dark and light immediately; colors, surfaces, and text remain
readable.

### TC-THEME-002 — Theme persistence
**Steps:** Set dark mode, refresh the page.
**Expected:** Dark mode is retained (stored in `localStorage`).

### TC-THEME-003 — Theme across pages
**Steps:** With a theme set, navigate Coach → Library → Workspace → Settings.
**Expected:** The chosen theme applies consistently on every page.

---

## 20. P — Responsive / Mobile (regression summary)

> This is a **concise regression pass**. Full mobile/responsive coverage — the bottom navigation,
> essentials-only top bar, adaptive Coach scrolling, safe-area handling, per-page checks, and the
> breakpoint/theme matrix — lives in
> **[`MOBILE-RESPONSIVE-TESTING-GUIDE.md`](./MOBILE-RESPONSIVE-TESTING-GUIDE.md)** (39 cases,
> TC-MOB-###). Run that guide for a full mobile sign-off; run the five checks below as a quick
> regression gate. Test at ~375px unless noted.

### TC-RWD-001 — No horizontal scrolling / no header overlap
**Steps:** Sweep 320/375/430/768/1440 across Coach, Library, Resource detail, Workspace, Generator.
**Expected:** No horizontal page scroll and no top-bar overlap at any width; wide content scrolls
within its own container. *(Full sweep: TC-MOB-060.)*

### TC-RWD-002 — Mobile navigation (bottom nav + drawer)
**Steps:** At ≤640px use the bottom nav (Coach/Library/Generator) and open/close the history drawer.
**Expected:** Bottom nav routes correctly with a clear active state and respects the safe-area; the
sidebar drawer opens/closes and does not permanently cover content. *(Detail: TC-MOB-010…016, 004.)*

### TC-RWD-003 — Coach welcome scrolls naturally
**Steps:** On a fresh Coach page (~375px), scroll the welcome content.
**Expected:** One natural page scroll (greeting → the 3 mobile quick actions → context → composer);
no nested scrollbar; the 3 cards (_Create a Lesson Plan_, _Create Classroom Activity_, _Explain a
Concept_) reachable; _Create Assessment_ and _Manage Classroom_ not shown on mobile; nothing hidden
behind composer/nav. *(Detail: TC-MOB-020…026.)*

### TC-RWD-004 — Active chat + composer
**Steps:** Send a question; scroll the thread; use response/follow-up actions.
**Expected:** Messages scroll; the latest message is fully visible above the composer; the composer
stays docked above the bottom nav and never overlaps content. *(Detail: TC-MOB-030…035.)*

### TC-RWD-005 — Workspace / dialogs / print on mobile
**Steps:** Open the Workspace at ~375px; open the AI suggestion dialog; open Print / Export.
**Expected:** Single-column workspace with toolbar collapsed to icons; Save/Print reachable; the AI
dialog fits and scrolls; the bottom nav is hidden in print. *(Detail: TC-MOB-052, 015, 016.)*

---

## 21. Q — Accessibility / Keyboard

### TC-A11Y-001 — Tab navigation
**Steps:** From page load, press Tab repeatedly through the Coach page.
**Expected:** Focus moves through interactive controls in a logical order.

### TC-A11Y-002 — Visible focus rings
**Expected:** Focused controls show a visible `:focus-visible` outline (e.g. orange ring).

### TC-A11Y-003 — Icon-only button labels
**Steps:** Inspect icon-only controls (theme toggle, sidebar toggle, delete, AI preview close).
**Expected:** Each has an `aria-label` / `title` describing its action.

### TC-A11Y-004 — Dialog keyboard behavior
**Steps:** Open the AI suggestion preview; interact via keyboard.
**Expected:** The dialog is announced (`role="dialog"`/`aria-modal`), its buttons are keyboard
operable, and it can be dismissed.

### TC-A11Y-005 — Form labels
**Steps:** Inspect Login, Settings, and Workspace fields.
**Expected:** Inputs have associated labels; the Edit/Preview tabs expose `role="tab"`/`aria-selected`.

### TC-A11Y-006 — Keyboard activation of primary flows
**Steps:** Log in, submit a question, and save a workspace edit using only the keyboard (Enter/Space).
**Expected:** Each primary action is operable without a mouse.

---

## 22. R — Error Handling

### TC-ERR-001 — Backend unavailable
**Steps:** Stop the backend (`Ctrl+C` in terminal A). In the app, submit a question or open Library.
**Expected:** A graceful error/toast ("Network error" / "Could not load"), not a blank crash. Restart
the backend and confirm recovery.

### TC-ERR-002 — AI failure handling
**Steps:** Temporarily set an invalid `GEMINI_API_KEY` (or trigger upstream failure), restart the
backend, and ask a question.
**Expected:** The coach turn shows an error state with a **Retry** option; the app remains usable.
Restore the real key afterward.

### TC-ERR-003 — 404 resource (detail)
**Steps:** Visit `/library/does-not-exist`.
**Expected:** A "This resource no longer exists" state with a link back to Library (not a crash).

### TC-ERR-004 — 404 resource (workspace)
**Steps:** Visit `/library/does-not-exist/edit`.
**Expected:** A friendly not-found state with a **Back to Library** action.

### TC-ERR-005 — Unauthorized resource
**Covered by TC-ISO-002/003** — another user's resource returns a 404 state, not an error leak.

### TC-ERR-006 — Save failure rollback
**Steps:** In the workspace, make an edit; stop the backend; click **Save Changes**.
**Expected:** An error toast ("Could not save changes"); the editor keeps the unsaved edits so no
work is lost. Restart backend and save successfully.

### TC-ERR-007 — Delete failure rollback (Library)
**Steps:** Stop the backend; delete a resource from the Library list.
**Expected:** The optimistic removal rolls back (the card reappears) and an error toast is shown.

---

## 23. S — Database Persistence & Security Checks

### TC-DB-001 — Conversations persist
**Steps:** Ask a question, then reload / re-login.
**Expected:** The history entry is still present (stored server-side).

### TC-DB-002 — Library resources persist
**Steps:** Save a resource; reload / re-login.
**Expected:** The resource remains in the Library.

### TC-DB-003 — Resource edits persist
**Steps:** Edit and save a resource in the workspace; reload.
**Expected:** The edited values persist. *(Optional: verify the `Resource` row in Prisma Studio.)*

### TC-DB-004 — Deletes persist
**Steps:** Delete a resource; reload.
**Expected:** It stays deleted. *(Optional: confirm the row is gone in Prisma Studio.)*

### TC-DB-005 — Prisma Studio verification (optional)
**Steps:** `npx prisma studio` → open `Resource` / `Query` tables.
**Expected:** Rows match the UI state; `Resource.userId` matches the owning user; no password in plaintext
anywhere (`User.pinHash` is a bcrypt hash).

### TC-SEC-001 — Unauthenticated protected endpoint
**Steps:** With no token, `GET http://localhost:3000/api/resources` and `GET /api/queries`.
**Expected:** HTTP **401** for both.

### TC-SEC-002 — Cross-user resource access
**Covered by TC-ISO-003 / TC-ISO-004** — 404 for another user's resource on GET/PATCH/DELETE.

### TC-SEC-003 — Admin route restriction
**Covered by TC-RBAC-007** — teacher token on `/api/admin/*` returns 403.

### TC-SEC-004 — No API key in the frontend
**Steps:** Open dev tools → Network. Ask a question. Inspect the request to `/api/coach` and the JS
bundle.
**Expected:** The request goes to the **backend** (`/api/coach`), not to Google directly; the Gemini
API key is **never** present in any request payload, response, or the client bundle.

### TC-SEC-005 — Sensitive fields not returned
**Steps:** Inspect responses from `/api/resources/:id` and `/api/admin/users`.
**Expected:** Resource DTOs omit `userId`/`schoolId`; user lists omit `pinHash`. No secrets leak.

### TC-SEC-006 — AI suggestion is not persisted server-side
**Steps:** In the workspace, generate an AI suggestion but do **not** apply/save. Reload.
**Expected:** The stored resource content is unchanged (the AI-action endpoint never writes to the DB).

---

## 24. U — Quiz & Worksheet Generator

> The Generator creates classroom-ready quizzes/worksheets via AI, previews them for editing, and
> saves them to My Library as **Assessment** resources (reusing the Resource model — no separate
> store). Gemini supplies question content only, as schema-validated JSON; the app deterministically
> builds numbering, option letters, and the answer-key heading. Math notation renders as real
> mathematical notation via KaTeX, and an optional exam-paper letterhead ("Paper details") prints
> above the questions. AI cases require a valid `GEMINI_API_KEY`.

### TC-GEN-001 — Navigate to the Generator
**Preconditions:** Logged in as any user.
**Steps:** Click **Generator** in the top navigation (or visit `/generator`).
**Expected:** The "Quiz & Worksheet Generator" page loads with a config form (Format, Topic, Grade,
Subject, Difficulty, Question type, Number of questions, Language, Additional instructions).

### TC-GEN-002 — Generate a quiz (MCQ)
**Steps:** Format **Quiz**, Topic `Fractions`, Grade `Class 3-5`, Subject `Mathematics`,
Difficulty **Medium**, Question type **Multiple Choice**, Count `5`, Language English → **Generate**.
**Expected:** A loading state appears; then a Preview shows the exam-style letterhead (title, a
Class/Subject row, a Name/Roll No. row) above 5 sequentially numbered MCQs (options lettered A–D)
and a separate **Answer Key** section at the end, with exactly 5 entries matching the questions
1:1. Numbering, option letters, and the answer-key heading are produced by the app itself (not the
AI), so they are consistent on every generation.

### TC-GEN-003 — Generate a worksheet
**Steps:** Format **Worksheet**, Topic `Water cycle`, Count `6` → **Generate**.
**Expected:** The preview shows the exam-style letterhead (title, Class/Subject row, Name/Roll No.
row) followed by an Instructions section, 6 numbered questions, and a **Teacher Answer Key**
section at the end. (The Student Name/Roll No. fill-in lines come from the letterhead, not
AI-generated text — see TC-GEN-031.)

### TC-GEN-004 — Difficulty options
**Steps:** Generate the same topic at **Easy**, **Medium**, and **Hard**.
**Expected:** Each generates successfully; difficulty is reflected in the questions.

### TC-GEN-005 — Question type: True / False
**Steps:** Question type **True / False** → Generate.
**Expected:** Questions are statements formatted for True/False; the answer key marks each.

### TC-GEN-006 — Question type: Short Answer
**Steps:** Question type **Short Answer** → Generate.
**Expected:** Short-answer questions with space to write; answer key present.

### TC-GEN-007 — Question type: Mixed
**Steps:** Question type **Mixed** → Generate.
**Expected:** A sensible blend of MCQ / True-False / short-answer questions.

### TC-GEN-008 — Question count validation
**Steps:** Try to set the count to `2` and to `31`.
**Expected:** The input clamps to the allowed range **3–30** (min 3, max 30). Generation uses a value
in range.

### TC-GEN-009 — Language
**Steps:** Set Language to **हिंदी** → Generate.
**Expected:** The generated quiz/worksheet is in Hindi.

### TC-GEN-010 — Additional instructions
**Steps:** Add "Focus on real-life examples" → Generate.
**Expected:** The output reflects the instruction (real-life framing) without breaking structure.

### TC-GEN-011 — Missing topic validation
**Steps:** Leave Topic empty → click Generate.
**Expected:** Blocked with a "Please enter a topic" error; no request is sent (the Generate button is
also disabled while Topic is empty).

### TC-GEN-012 — Loading state / no duplicate requests
**Steps:** Click Generate and immediately try clicking again.
**Expected:** The button shows "Generating…" and is disabled; only one request runs.

### TC-GEN-013 — Generation error handling
**Steps:** Temporarily set an invalid `GEMINI_API_KEY`, restart the backend, and Generate.
**Expected:** A clear error message appears (no crash); the form remains usable. Restore the key.
*(See also TC-GEN-041 for the app's structural-validation error path.)*

### TC-GEN-014 — Preview and edit before saving
**Steps:** After generating, use the **Edit ⇄ Preview** toggle; edit the **Title** and the **content**.
**Expected:** Edits are reflected in the preview; nothing is saved yet.

### TC-GEN-015 — Regenerate warning after editing
**Steps:** Edit the generated content, then click **Regenerate**.
**Expected:** A confirm warns that regenerating replaces the edited preview; Cancel keeps edits, OK
regenerates.

### TC-GEN-016 — Save to Library
**Steps:** Click **Save to Library**.
**Expected:** A "Saved to your library" toast; you are taken into the **Workspace**
(`/library/:id/edit`) for the new resource.

### TC-GEN-017 — Appears under the Assessment filter
**Steps:** Go to **Library** → filter by **Assessment**.
**Expected:** The saved quiz/worksheet appears (type = Assessment). Search by its title also finds it.

### TC-GEN-018 — Reopen and edit in the Workspace
**Steps:** Open the saved assessment → **Edit**; change something → **Save Changes** → reload.
**Expected:** Edits persist (standard Workspace behavior).

### TC-GEN-019 — Student print version (no answer key)
**Preconditions:** In the Workspace for a saved quiz/worksheet that has an answer key.
**Steps:** Click **Print / Export**; note the **Student version** menu item shows the hint
"Questions only — no answers"; select it.
**Expected:** The print preview shows the exam-paper letterhead followed by the questions, with
**no answer key** anywhere and **no** "Student"/"Teacher" version label printed on the page itself
(the choice only affects which content is included, not a visible badge — see the note in
TC-PRINT-003).

### TC-GEN-020 — Teacher print version (with answer key)
**Steps:** **Print / Export**; note the **Teacher version** menu item shows the hint "Includes
answer key"; select it.
**Expected:** The print preview shows the letterhead, the questions, **and** the answer key — with
no separate on-page label (same layout as the student version, just with the answer key included).

### TC-GEN-021 — Answer-key isolation is structural
**Steps:** With the **Student version** print preview open, inspect the page / use the browser's
"view source of print" or select-all.
**Expected:** The answer-key text is **not present in the document at all** for the student version
(it is omitted from the DOM, not merely hidden with CSS).

### TC-GEN-022 — AI follow-up: Make easier
**Preconditions:** Workspace for a saved assessment.
**Steps:** In **AI Assist**, click **Make easier** → preview → **Apply** → **Save Changes**.
**Expected:** A suggestion is generated; Apply stages it (dirty, not saved); Save persists it. The
answer key remains present and correct.

### TC-GEN-023 — AI follow-up: Make harder
**Steps:** Click **Make harder** → preview → Apply/Cancel.
**Expected:** A harder version is suggested; preview→apply flow works; nothing auto-saves.

### TC-GEN-024 — AI follow-up: Generate more questions
**Steps:** Click **Generate more questions** → preview.
**Expected:** The suggestion keeps existing questions and adds more, with the answer key extended.

### TC-GEN-025 — AI follow-up: Simplify wording
**Steps:** Click **Simplify wording** → preview.
**Expected:** Question wording is simplified without changing the number of questions or answers.

### TC-GEN-026 — Assessment actions only show for assessments
**Steps:** Open a **non-assessment** resource (e.g. a lesson plan) in the Workspace.
**Expected:** The four assessment-only actions (Make easier/harder, Generate more questions, Simplify
wording) are **not** shown; the generic actions still appear.

### TC-GEN-027 — Mobile layout
**Steps:** At ~375px, use the Generator form, generate, preview, and save.
**Expected:** Single-column form; no horizontal overflow; all controls usable.

### TC-GEN-028 — Dark / light theme
**Steps:** Toggle theme on the Generator page and the assessment Workspace.
**Expected:** Both render correctly in both themes; print output stays white/dark regardless.

### TC-GEN-029 — Keyboard accessibility
**Steps:** Complete a full generate → save flow using only the keyboard; open the Print version menu.
**Expected:** All controls are reachable/operable via keyboard with visible focus; the print menu is
keyboard-navigable.

### TC-GEN-030 — Authentication & ownership
**Steps:** (a) Logged out, `POST http://localhost:3000/api/resources/generate` → expect **401**.
(b) As Teacher B, open Teacher A's saved assessment via `/library/<A's id>/edit` → expect a 404 state.
**Expected:** Generation requires auth; saved assessments remain owner-isolated like all resources.

### TC-GEN-031 — Paper details (exam letterhead) configuration
**Preconditions:** A generated quiz/worksheet is in Preview (Generator) or an assessment is open
in the Workspace.
**Steps:** Expand **Paper details**; fill School name, Exam / assessment name, Teacher name,
Maximum marks, and Custom instructions; toggle **Date** and **Time / duration** on and fill them.
**Expected:** The Preview updates live: the school name appears above the title, the exam name
replaces the default title, a Teacher row appears, Date/Time rows appear only once toggled on, and
the Custom instructions render as a "General Instructions" line. Nothing here is sent to the AI —
it does not affect question content on Regenerate.

### TC-GEN-032 — Paper details defaults and blank fill-in lines
**Steps:** Leave **Paper details** untouched (all optional fields blank) and generate.
**Expected:** Class, Subject, and Maximum Marks always print — as a blank line
(`____________`) when unset — along with fixed Name / Roll No. fill-in lines. The Date and
Time rows are omitted entirely (not shown as blank lines) since they were never toggled on.
School name / Teacher / Custom instructions rows are omitted when empty.

### TC-GEN-033 — Site-wide paper defaults (Settings) prefill the Generator
**Preconditions:** In **Settings**, under the exam-paper letterhead defaults, set a School name,
Teacher name, default Custom instructions, and enable **Show date by default**; save.
**Steps:** Go to **Generator**, generate a new quiz.
**Expected:** The new generation's **Paper details** are pre-filled from the saved defaults (school
name, teacher name, instructions, Date row pre-toggled on). Editing them for this one paper does
**not** change the saved Settings defaults; a later generation still starts from the saved defaults.

### TC-GEN-034 — Mathematics with LaTeX/math expressions
**Steps:** Format **Quiz**, Subject `Mathematics`, Topic `Trigonometric ratios` (or `Quadratic
equations`), Question type **Mixed**, Count `5` → **Generate**.
**Expected:** Equations, fractions, exponents, roots, and trig expressions render as real
mathematical notation (via KaTeX) in the Preview — not raw `$...$`/`\frac{}{}`-style text — in both
the question text and the Answer Key. The rendering is identical after **Save to Library**, in the
Workspace preview, and in both **Student** and **Teacher** print versions.

### TC-GEN-035 — Different subjects
**Steps:** Generate one short quiz (3 questions) for each of **Science**, **English**, **Hindi**,
**Social Studies**, **Languages**, and **General**, keeping other fields constant.
**Expected:** Each generates successfully; question content is subject-appropriate; the document
structure (numbering, options, Answer Key) is identical in shape across all subjects.

### TC-GEN-036 — Different topics within the same subject/grade
**Steps:** With Subject `Mathematics` and Grade `Class 6-8` fixed, generate separately for Topic
`Fractions` and Topic `Algebra`.
**Expected:** Each output is clearly specific to its own topic (no cross-contamination between the
two generations); both are independently editable and saveable.

### TC-GEN-037 — Structural determinism (layout/formatting validation)
**Steps:** Generate a Mixed-type quiz of 8 questions; inspect the numbering and the Answer Key.
**Expected:** Questions are numbered `1.`–`8.` with no gaps/repeats regardless of question type
mix; every MCQ's options are lettered `A.`–`D.` in order; the Answer Key has exactly 8 entries,
numbered to match, with an MCQ answer shown as a single option letter, True/False shown as
"True"/"False", and short-answer shown as the model answer text.

### TC-GEN-038 — Answer-key fail-closed warning on Student print
**Preconditions:** In the Workspace for a saved assessment.
**Steps:** In **Edit**, rename or delete the `## Answer Key` / `## Teacher Answer Key` heading so no
recognizable answer-key section remains; **Save Changes**; click **Print / Export** → **Student
version** (its hint now reads "No answer key detected — asks before printing").
**Expected:** A confirm dialog warns that no answer-key section was detected and the student
version will include everything exactly as shown in Edit; **Cancel** aborts printing, **OK**
proceeds with the full content.

### TC-GEN-039 — Regenerate keeps structure at the same count/type
**Steps:** Generate, then click **Regenerate** (confirm the overwrite warning if the preview was
edited) with the same Question type and Count.
**Expected:** A new question set is produced with numbering, option lettering, and Answer Key
still exactly matching the configured Question type and Count.

### TC-GEN-040 — Paper details persist through the Workspace
**Steps:** Save a generated assessment, reopen it in the Workspace, change a **Paper details**
field (e.g. Maximum marks), **Save Changes**, then reload.
**Expected:** The updated Paper details persist after reload and appear correctly in both the
Workspace preview and Print / Export; the question content is untouched.

### TC-GEN-041 — Structural AI-response validation (observational)
**Context:** Gemini returns question content as JSON validated against a strict schema
(`server/src/lib/assessmentSchema.js`) before the server renders the document — this differs from
simply asking the model for a formatted document, and is difficult to force manually.
**Expected (from source):** A response that fails JSON parsing, schema validation, or a mismatch
against the request (wrong question count/type) is rejected server-side with a specific error
("did not match the expected structure" / "did not match your request") rather than reaching the
teacher malformed; the generator remains usable and Generate can be retried.

---

## 25. Test Execution Checklist

Legend: ⬜ Not Run · ✅ Pass · ❌ Fail · ⚠️ Blocked

| Test ID | Area | Test Case | Status | Notes |
|---------|------|-----------|--------|-------|
| TC-AUTH-001 | Authentication | Valid teacher login (email + password) | ⬜ | |
| TC-AUTH-002 | Authentication | Unknown email | ⬜ | |
| TC-AUTH-003 | Authentication | Wrong password | ⬜ | |
| TC-AUTH-004 | Authentication | Malformed email | ⬜ | |
| TC-AUTH-005 | Authentication | Account lockout after failures | ⬜ | |
| TC-AUTH-006 | Authentication | Self-registration creates a PENDING account | ⬜ | |
| TC-AUTH-007 | Authentication | Approve a pending sign-up | ⬜ | |
| TC-AUTH-008 | Authentication | Reject a pending sign-up | ⬜ | |
| TC-AUTH-009 | Authentication | resource_person sees queue but cannot act | ⬜ | |
| TC-AUTH-010 | Authentication | Register duplicate email at same school | ⬜ | |
| TC-AUTH-011 | Authentication | Same name twice is allowed | ⬜ | |
| TC-AUTH-012 | Authentication | Forgot password (needs BREVO_API_KEY) | ⬜ | |
| TC-AUTH-013 | Authentication | Reset password revokes sessions | ⬜ | |
| TC-AUTH-014 | Authentication | Reset link single-use / expiring | ⬜ | |
| TC-AUTH-015 | Authentication | Google sign-up (needs GOOGLE_CLIENT_ID) | ⬜ | |
| TC-AUTH-016 | Authentication | Google sign-in without an account | ⬜ | |
| TC-AUTH-017 | Authentication | One email, two schools -> picker | ⬜ | |
| TC-AUTH-018 | Authentication | Logout | ⬜ | |
| TC-AUTH-019 | Authentication | Session persistence on reload | ⬜ | |
| TC-AUTH-020 | Authentication | Silent token refresh | ⬜ | |
| TC-AUTH-021 | Authentication | Protected route requires auth | ⬜ | |
| TC-RBAC-001 | RBAC | Teacher navigation | ⬜ | |
| TC-RBAC-002 | RBAC | Teacher blocked from admin routes | ⬜ | |
| TC-RBAC-003 | RBAC | School Admin scope | ⬜ | |
| TC-RBAC-004 | RBAC | Resource Person district scope | ⬜ | |
| TC-RBAC-005 | RBAC | Super Admin full scope | ⬜ | |
| TC-RBAC-006 | RBAC | Non-super-admin restrictions | ⬜ | |
| TC-RBAC-007 | RBAC | Server-side role enforcement (403) | ⬜ | |
| TC-COACH-001 | Coach/AI | Ask a normal question | ⬜ | |
| TC-COACH-002 | Coach/AI | Grade/Subject context | ⬜ | |
| TC-COACH-003 | Coach/AI | More Context popover | ⬜ | |
| TC-COACH-004 | Coach/AI | Language selection (Hindi) | ⬜ | |
| TC-COACH-005 | Coach/AI | Hinglish | ⬜ | |
| TC-COACH-006 | Coach/AI | Empty submission guard | ⬜ | |
| TC-COACH-007 | Coach/AI | Retry after error | ⬜ | |
| TC-COACH-008 | Coach/AI | Long prompt limit | ⬜ | |
| TC-QA-001 | Quick Actions | Quick action seeds composer | ⬜ | |
| TC-QA-002 | Quick Actions | Each quick action | ⬜ | |
| TC-QA-003 | Quick Actions | Admin shortcuts | ⬜ | |
| TC-HIST-001 | History | History entry created | ⬜ | |
| TC-HIST-002 | History | Open past answer (no API call) | ⬜ | |
| TC-HIST-003 | History | New chat | ⬜ | |
| TC-HIST-004 | History | Delete single entry | ⬜ | |
| TC-HIST-005 | History | Clear all | ⬜ | |
| TC-HIST-006 | History | Empty state | ⬜ | |
| TC-RESP-001 | Response Actions | Read aloud | ⬜ | |
| TC-RESP-002 | Response Actions | Copy | ⬜ | |
| TC-RESP-003 | Response Actions | Share to WhatsApp | ⬜ | |
| TC-RESP-004 | Response Actions | Feedback helpful/not helpful | ⬜ | |
| TC-FUP-001 | Follow-Up | Make it simpler | ⬜ | |
| TC-FUP-002 | Follow-Up | Create a worksheet | ⬜ | |
| TC-FUP-003 | Follow-Up | 5-minute activity | ⬜ | |
| TC-FUP-004 | Follow-Up | Translate to Hindi | ⬜ | |
| TC-FUP-005 | Follow-Up | Translate to English | ⬜ | |
| TC-LIB-001 | My Library | Save to Library | ⬜ | |
| TC-LIB-002 | My Library | Auto-filled title & type | ⬜ | |
| TC-LIB-003 | My Library | Empty title guard | ⬜ | |
| TC-LIB-004 | My Library | Library listing | ⬜ | |
| TC-LIB-005 | My Library | Search | ⬜ | |
| TC-LIB-006 | My Library | Type filter | ⬜ | |
| TC-LIB-007 | My Library | Empty state | ⬜ | |
| TC-LIB-008 | My Library | No-results state | ⬜ | |
| TC-LIB-009 | My Library | Resource detail view | ⬜ | |
| TC-LIB-010 | My Library | Delete a resource | ⬜ | |
| TC-ISO-001 | Isolation | B can't see A's resources | ⬜ | |
| TC-ISO-002 | Isolation | Direct URL blocked (404) | ⬜ | |
| TC-ISO-003 | Isolation | Direct API GET blocked (404) | ⬜ | |
| TC-ISO-004 | Isolation | Cross-user PATCH blocked (404) | ⬜ | |
| TC-WS-001 | Workspace | Open the workspace | ⬜ | |
| TC-WS-002 | Workspace | Save disabled when unchanged | ⬜ | |
| TC-WS-003 | Workspace | Edit title | ⬜ | |
| TC-WS-004 | Workspace | Edit type/grade/subject/language | ⬜ | |
| TC-WS-005 | Workspace | Edit content | ⬜ | |
| TC-WS-006 | Workspace | Edit ⇄ Preview toggle | ⬜ | |
| TC-WS-007 | Workspace | Save changes | ⬜ | |
| TC-WS-008 | Workspace | Persistence after reload | ⬜ | |
| TC-WS-009 | Workspace | "No changes to save" | ⬜ | |
| TC-WS-010 | Workspace | Unsaved warning on Back/Cancel | ⬜ | |
| TC-WS-011 | Workspace | Unsaved warning on refresh/close | ⬜ | |
| TC-WS-012 | Workspace | Empty title blocked on save | ⬜ | |
| TC-WS-013 | Workspace | Long title layout | ⬜ | |
| TC-WSAI-001 | Workspace AI | Make it simpler (preview) | ⬜ | |
| TC-WSAI-002 | Workspace AI | Cancel a suggestion | ⬜ | |
| TC-WSAI-003 | Workspace AI | Apply does not auto-persist | ⬜ | |
| TC-WSAI-004 | Workspace AI | Apply → Save → reload | ⬜ | |
| TC-WSAI-005 | Workspace AI | Add classroom activities | ⬜ | |
| TC-WSAI-006 | Workspace AI | Add assessment questions | ⬜ | |
| TC-WSAI-007 | Workspace AI | Adapt for another grade | ⬜ | |
| TC-WSAI-008 | Workspace AI | Buttons disabled while running | ⬜ | |
| TC-PRINT-001 | Print/Export | Open print preview | ⬜ | |
| TC-PRINT-002 | Print/Export | App chrome hidden | ⬜ | |
| TC-PRINT-003 | Print/Export | Content & metadata present | ⬜ | |
| TC-PRINT-004 | Print/Export | White background/dark text | ⬜ | |
| TC-PRINT-005 | Print/Export | Print from dark mode | ⬜ | |
| TC-PRINT-006 | Print/Export | Save as PDF | ⬜ | |
| TC-PRINT-007 | Print/Export | Long content pagination | ⬜ | |
| TC-PRINT-008 | Print/Export | Print doesn't affect normal styles | ⬜ | |
| TC-DASH-001 | Admin Dashboard | Dashboard loads | ⬜ | |
| TC-DASH-002 | Admin Dashboard | Charts render | ⬜ | |
| TC-DASH-003 | Admin Dashboard | Empty-data handling | ⬜ | |
| TC-DASH-004 | Admin Dashboard | Scope correctness | ⬜ | |
| TC-DASH-005 | Admin Dashboard | Overview/Manage sub-tabs | ⬜ | |
| TC-MANAGE-001 | Admin Manage | User list (scoped) | ⬜ | |
| TC-MANAGE-002 | Admin Manage | Create a school | ⬜ | |
| TC-MANAGE-003 | Admin Manage | Duplicate school code rejected | ⬜ | |
| TC-MANAGE-004 | Admin Manage | Change a user's role | ⬜ | |
| TC-MANAGE-005 | Admin Manage | Revoke a user's sessions | ⬜ | |
| TC-MANAGE-006 | Admin Manage | Non-super-admin restrictions | ⬜ | |
| TC-THEME-001 | Theme | Toggle dark/light | ⬜ | |
| TC-THEME-002 | Theme | Theme persistence | ⬜ | |
| TC-THEME-003 | Theme | Theme across pages | ⬜ | |
| TC-RWD-001 | Responsive | No horizontal scroll / no header overlap | ⬜ | |
| TC-RWD-002 | Responsive | Mobile navigation (bottom nav + drawer) | ⬜ | |
| TC-RWD-003 | Responsive | Coach welcome scrolls naturally | ⬜ | |
| TC-RWD-004 | Responsive | Active chat + composer | ⬜ | |
| TC-RWD-005 | Responsive | Workspace / dialogs / print on mobile | ⬜ | |
| _see_ | Responsive | Full mobile coverage → MOBILE-RESPONSIVE-TESTING-GUIDE.md (TC-MOB-###) | ⬜ | 39 cases |
| TC-A11Y-001 | Accessibility | Tab navigation | ⬜ | |
| TC-A11Y-002 | Accessibility | Visible focus rings | ⬜ | |
| TC-A11Y-003 | Accessibility | Icon-only button labels | ⬜ | |
| TC-A11Y-004 | Accessibility | Dialog keyboard behavior | ⬜ | |
| TC-A11Y-005 | Accessibility | Form labels | ⬜ | |
| TC-A11Y-006 | Accessibility | Keyboard activation of flows | ⬜ | |
| TC-ERR-001 | Error Handling | Backend unavailable | ⬜ | |
| TC-ERR-002 | Error Handling | AI failure handling | ⬜ | |
| TC-ERR-003 | Error Handling | 404 resource (detail) | ⬜ | |
| TC-ERR-004 | Error Handling | 404 resource (workspace) | ⬜ | |
| TC-ERR-005 | Error Handling | Unauthorized resource | ⬜ | |
| TC-ERR-006 | Error Handling | Save failure rollback | ⬜ | |
| TC-ERR-007 | Error Handling | Delete failure rollback | ⬜ | |
| TC-DB-001 | Persistence | Conversations persist | ⬜ | |
| TC-DB-002 | Persistence | Library resources persist | ⬜ | |
| TC-DB-003 | Persistence | Resource edits persist | ⬜ | |
| TC-DB-004 | Persistence | Deletes persist | ⬜ | |
| TC-DB-005 | Persistence | Prisma Studio verification | ⬜ | |
| TC-SEC-001 | Security | Unauthenticated endpoint (401) | ⬜ | |
| TC-SEC-002 | Security | Cross-user resource access | ⬜ | |
| TC-SEC-003 | Security | Admin route restriction (403) | ⬜ | |
| TC-SEC-004 | Security | No API key in frontend | ⬜ | |
| TC-SEC-005 | Security | Sensitive fields not returned | ⬜ | |
| TC-SEC-006 | Security | AI suggestion not persisted | ⬜ | |
| TC-GEN-001 | Generator | Navigate to the Generator | ⬜ | |
| TC-GEN-002 | Generator | Generate a quiz (MCQ) | ⬜ | |
| TC-GEN-003 | Generator | Generate a worksheet | ⬜ | |
| TC-GEN-004 | Generator | Difficulty options | ⬜ | |
| TC-GEN-005 | Generator | Question type: True/False | ⬜ | |
| TC-GEN-006 | Generator | Question type: Short Answer | ⬜ | |
| TC-GEN-007 | Generator | Question type: Mixed | ⬜ | |
| TC-GEN-008 | Generator | Question count validation (3–30) | ⬜ | |
| TC-GEN-009 | Generator | Language | ⬜ | |
| TC-GEN-010 | Generator | Additional instructions | ⬜ | |
| TC-GEN-011 | Generator | Missing topic validation | ⬜ | |
| TC-GEN-012 | Generator | Loading state / no duplicates | ⬜ | |
| TC-GEN-013 | Generator | Generation error handling | ⬜ | |
| TC-GEN-014 | Generator | Preview and edit before saving | ⬜ | |
| TC-GEN-015 | Generator | Regenerate warning after editing | ⬜ | |
| TC-GEN-016 | Generator | Save to Library | ⬜ | |
| TC-GEN-017 | Generator | Appears under Assessment filter | ⬜ | |
| TC-GEN-018 | Generator | Reopen and edit in Workspace | ⬜ | |
| TC-GEN-019 | Generator | Student print version (no key) | ⬜ | |
| TC-GEN-020 | Generator | Teacher print version (with key) | ⬜ | |
| TC-GEN-021 | Generator | Answer-key isolation is structural | ⬜ | |
| TC-GEN-022 | Generator | AI: Make easier | ⬜ | |
| TC-GEN-023 | Generator | AI: Make harder | ⬜ | |
| TC-GEN-024 | Generator | AI: Generate more questions | ⬜ | |
| TC-GEN-025 | Generator | AI: Simplify wording | ⬜ | |
| TC-GEN-026 | Generator | Assessment actions only for assessments | ⬜ | |
| TC-GEN-027 | Generator | Mobile layout | ⬜ | |
| TC-GEN-028 | Generator | Dark / light theme | ⬜ | |
| TC-GEN-029 | Generator | Keyboard accessibility | ⬜ | |
| TC-GEN-030 | Generator | Authentication & ownership | ⬜ | |
| TC-GEN-031 | Generator | Paper details (exam letterhead) configuration | ⬜ | |
| TC-GEN-032 | Generator | Paper details defaults & blank fill-in lines | ⬜ | |
| TC-GEN-033 | Generator | Site-wide paper defaults (Settings) prefill | ⬜ | |
| TC-GEN-034 | Generator | Mathematics with LaTeX/math expressions | ⬜ | |
| TC-GEN-035 | Generator | Different subjects | ⬜ | |
| TC-GEN-036 | Generator | Different topics, same subject/grade | ⬜ | |
| TC-GEN-037 | Generator | Structural determinism (layout/formatting) | ⬜ | |
| TC-GEN-038 | Generator | Answer-key fail-closed warning (Student print) | ⬜ | |
| TC-GEN-039 | Generator | Regenerate keeps structure at same count/type | ⬜ | |
| TC-GEN-040 | Generator | Paper details persist through the Workspace | ⬜ | |
| TC-GEN-041 | Generator | Structural AI-response validation (observational) | ⬜ | |

**Total: 160 test cases across 21 areas** (main guide). Detailed mobile/responsive coverage is in
**[`MOBILE-RESPONSIVE-TESTING-GUIDE.md`](./MOBILE-RESPONSIVE-TESTING-GUIDE.md)** — a further **38**
cases (TC-MOB-###).
