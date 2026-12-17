# Teaching Slides — Feature Planning Document

> **Source of truth for the Teaching Slides feature.** Nothing described here as *Proposed* has
> been built. Everything marked *Existing* was verified by reading the code on 2026-11-11
> (branch `fix/coach-hide-elapsed-timer`, base `main`).
>
> If you are a developer or an AI coding agent picking this up: read §8 (architecture) and §15
> (decision log) before writing code. Follow `CLAUDE.md` §2–§4 and, under `mobile/`,
> `mobile/AGENTS.md`. Update §1's status table and tick §14 as work lands.

| Field | Value |
| --- | --- |
| Feature | Teaching Slides (Hindi: शिक्षण स्लाइड) |
| Status | **Phase 1 in progress: Slices 1–2 (server) committed and pushed on `docs/teaching-slides-plan` (PR #182, open, CI green on `fcd0094`); Slice 3 (generation UI + deck viewer) implemented, gated and self-reviewed, not committed. Everything behind `SLIDES_ENABLED` / `VITE_SLIDES_ENABLED` (both off).** Phase 0 technical measurement **done** for topic-based generation (2026-11-11, §10.1); the teacher survey, the 14-slide length, generation from pages and the per-key model probe are still open. Live status: [Progress](#progress-living-section). |
| Feature flags | `SLIDES_ENABLED` (server kill switch, Slice 1) + `VITE_SLIDES_ENABLED` (client UI, build-time, Slice 3; D19), both default **off** |
| DB migration needed for MVP | **No.** A deck is a `Resource` with `type: 'slides'` (see §8.3). |
| New dependencies for MVP | **None.** PPTX export (Phase 2) needs one (`pptxgenjs`) and requires approval. |
| Last updated | 2026-11-11 |

**Labels used in this document**

- **[Existing]**: present in the codebase today, with file paths.
- **[Proposed]**: new work this feature would add.
- **[Assumption]**: believed true but not verified. Listed again in §16.

**Status markers (progress tracking):** `[x]` completed **and verified** (in code or by a test run) ·
`[~]` in progress · `[ ]` not started · `[!]` blocked or needs a decision.

---

## Progress (living section)

> **Update discipline.** Update this section and §14/§15 whenever a task lands or a decision changes.
> Mark `[x]` only after verifying it in code or running the test; record failures honestly; never
> describe planned work as implemented. The product plan (§1–§13, §16–§17) is preserved as written;
> where code analysis corrected it, the correction is in §9.7 and §15.

### P1. Overall progress dashboard (as of 2026-11-11)

| Phase / slice | Scope | Status |
| --- | --- | --- |
| Phase 0: validation | Model, tokens, latency (topic source) | `[~]` Technical measurement done; survey, per-key probe, 14-slide re-test, page-source test open |
| Phase 1 analysis | Whole-MVP code analysis (handoff `b30cef81`, superseded) | `[x]` Done; findings in §9.7 |
| **Slice 1: Server foundation** | Flags, slides Gemini instance, deck schema, prompt, `generate-slides` (topic), `slides` Library type + guards, limiter, budget, telemetry, unknown-type fallback (web + mobile) | `[~]` **Implemented, gated (P3) and reviewed twice:** 0 must-fix / 0 should-fix open; 4 nits deferred (P6). Commit `1380630`, pushed; PR #182 CI green. Merge only after all five slices (D16) |
| Slice 2: More sources + diagrams | Lesson-plan source, textbook pages, diagram pass, per-slide AI assist endpoint | `[~]` **Implemented (server only), reviewed (should-fix #1 and nits #2, #5, #7 fixed), gated.** Commit `fcd0094`, pushed; PR #182 CI green (P3). Nits #3, #4, #6 deferred (P6) |
| Slice 3: Client core | `slides.ts`, `SlideView`, generation page, Library card / filter / deck viewer, lazy routes | `[~]` **Implemented, reviewed, committed (`a6166c7`, CI green) and browser-tested** (P3): 5 UI bugs found and fixed; B1–B3 resolved by D20–D23; review fixes #1–#6 done. All committed as `80c404b`, pushed; PR #182 CI green. Live re-test of key rotation and textbook-page decks **passed 2026-11-12** (P3); F1–F3 in P6 |
| Slice 4a: Editor core | Reducer + undo, three-pane / top strip / phone list, edit unsaved and saved decks, Edit entry, R4, R16, B4 | `[~]` **Implemented and gated (handoff `eedc63e3`), reviewed, review fixes #1–#3 applied (B4 resolved by #1), browser-tested and browser-test fixes #1–#3 applied; committed (`7c3f701`) and pushed with its docs commit** (P2, P3) |
| Slice 4b: Editor AI + entry | Simplify / Regenerate preview → Apply, "Make slides from this", R9 | `[~]` **Implemented, gated, browser-checked with a stubbed assist call (handoff `2354b5be`), reviewed twice, nits fixed; committed `d5e862b` and pushed.** B9 part 1 committed and pushed; **B9 part 2 still to fix** (P2, P3, P6) |
| Slice 5a: Presenter | `PresentMode` (fullscreen + iPhone overlay fallback, keys, swipe/tap, black screen, grid, jump, wake lock, reveal), phone teacher view + mirror hint, Present in `ResourceView` (D24) | `[~]` **Implemented and gated (handoff `70a95e16`), reviewed twice (should-fix #1–#2 fixed, handoff `ff258002`), browser-tested 2026-11-13 (2 bugs found: deck action row overflow on phones, stale gesture after rotation); both bugs and nits P5a-3 and P5a-4 fixed, P5a-5 moot (handoff `6b89a96c`; P6); retested in the browser with no failures; committed as `feat(slides): add presenter mode (Slice 5a)` and pushed. **Not verified: any real device (Android phone / panel, iPhone Safari, projector) and fullscreen actually entering with the final code** (Chrome refused all fullscreen in the last two runs). Deferred: P5a-6 to P5a-9** (P2, P3, P6) |
| Slice 5b: Offline + PDF | IndexedDB offline copy (cleared on logout, G10), landscape print/PDF view, "Save as PDF, then share in WhatsApp" hint (D24) | `[~]` **Implemented and client-gated (handoff `f7c64620`, 2026-11-13), uncommitted; reviewed twice, fixes applied.** Browser check S5b-1 (P3): offline-copy deletion **PASS**; print **FAIL** (S5b-2: subtitle missing / frame split), **fixed** (handoff `612d87ae`) and re-checked **PASS** in all three themes. Native print dialog and devices not tested (P2, P3, P6) |
| Phase 2 / 3 | §12 | `[ ]` Not before the §13 metrics are met |

- **Completed:** planning document (PR #182); Phase 0 topic-source measurement (§10.1); Phase 1 code
  analysis (§9.7); product decisions D12–D15 (§15); Slice 1 code and tests (handoff `dd913171`); review fixes #1–#3 (handoff `69a396a5`); two `/review-change` rounds.
- **Also completed:** Slice 2 (commit `fcd0094`); Slices 1–2 pushed to PR #182 (CI green on `fcd0094`).
- **Also completed:** Slice 3 browser-test fixes, decisions A–C (D20–D23) and review fixes #1–#6: committed as `80c404b`, pushed; PR #182 CI green (Secret scan, Server, Client, Mobile).
- **Also completed:** live re-test of key rotation (D21) and textbook-page decks, 2026-11-12: pass (P3; findings F1–F3 in P6).
- **Also completed:** Slice 4a (editor core): implemented, gated, reviewed, browser-tested, both rounds of fixes applied (B4 resolved), committed (`7c3f701`) and pushed with its docs commit (`a968140`).
- **Also completed:** Slice 4b (editor AI assist + "Make slides from this"): implemented, gated, reviewed, nits fixed, committed `d5e862b` (not pushed).
- **Also completed:** B9 part 1 (deck byte cap + 413 for oversized bodies, handoff `003e8520`): reviewed (0 must-fix, 0 should-fix, 1 nit), committed and pushed.
- **Still to fix:** B9 part 2 (P6): a clear "too large" message on Duplicate / Save of an over-cap deck saved before the fix, and the same byte gap for other resource types.
- **Remaining:** Slices 4b–5; Phase 0 open items; pending decisions in §15; a manual browser check of Slice 3's UI
  (deferred by the user until all five slices land).
- **Current blockers:** none for Slice 4. **Before enabling `SLIDES_ENABLED` for any teacher:**
  the per-key `gemini-2.5-flash` probe (needs live keys) and a **mobile build** containing the Slice 1
  unknown-type fallback (G4).

### P2. Implementation details

**Slice 1 (handoffs `dd913171` + review fixes `69a396a5`), branch `docs/teaching-slides-plan` (PR #182), one commit on top of the plan commit `d83a489`.**

| Item | Value |
| --- | --- |
| API | `POST /api/resources/generate-slides` (topic source): `authRequired` → `SLIDES_ENABLED` (503 `SLIDES_DISABLED`) → Zod `.strict()` → daily budget (429 `BUDGET_EXHAUSTED`) → Gemini → `finishReason` `MAX_TOKENS` (502 `OUTPUT_TRUNCATED`) → JSON parse → math repair with retry → deck schema + exact count + **every layout in the Slice 1 generation set** (no `explain_diagram`; re-checked server-side because the response schema is only a hint) (502 `INVALID_AI_RESPONSE`). Validation failures log issue path and code only. Returns `{ structured, content, requestId }`; persists nothing. Aborts the Gemini call when the client disconnects |
| Library changes | `slides` added to `RESOURCE_TYPES` and labels. POST `type: 'slides'` needs the flag (503) and a valid deck (400). For a deck the server **derives `content`, `grade`, `subject` and `language` from the deck** on every write, overriding client values. PATCH: no type change into/out of `slides` (400); changing `content`/`grade`/`subject`/`language` without sending the deck → 400; title-only edits allowed. `/ai-action` on a deck → 400. **Slice 3's editor must send the full deck to change those fields** |
| Server files created | `server/src/lib/slideDeckSchema.js` (document schema, layout rules, text walker, deck builder, Markdown renderer), `server/src/lib/slidesPrompt.js`, `server/src/actions/schemas/generateSlides.js` |
| Server files modified | `server/src/routes/resources.js`, `server/src/index.js` (`slidesGemini`, `slidesBudget`, exact-path limiter), `server/src/gemini.js` (`generateContent` also returns `finishReason`, `usage`), `server/src/lib/flags.js` (`readSlidesFlags`), `server/.env.example` (6 `SLIDES_*` vars) |
| Client files modified | `client/src/types.ts`, `client/src/config.ts` (`slides` meta + `resourceTypeMeta()` fallback; **not** in `RESOURCE_TYPES`), `LibraryPage.tsx`, `ResourceView.tsx` (Edit hidden for decks), `ResourceWorkspace.tsx` |
| Mobile files modified | `mobile/src/types/index.ts`, `mobile/src/config.ts`, `ResourceListScreen.tsx`, `ResourceViewScreen.tsx` (Edit hidden for decks), `mobile/src/lib/buildResourcePdfHtml.ts` |
| Tests created / extended | Server: `test/resources.slides.test.js`, `test/lib/slideDeckSchema.test.js`, `test/lib/slidesPrompt.test.js`; extended `test/gemini.contract.test.js`, `test/lib/flags.test.js`, `test/helpers/geminiMock.js` (optional `usageMetadata`). Client: `src/lib/resourceTypeMeta.test.ts`, `src/pages/ResourceView.test.tsx`, extended `LibraryPage.test.tsx`. Mobile: extended `ResourceListScreen`, `ResourceViewScreen`, `buildResourcePdfHtml` tests |
| Database / resource changes | None to the schema; `Resource.type` gains the value `slides` (D1). No migration |
| Dependencies introduced | None |
| Env vars (server only) | `SLIDES_ENABLED=false`, `SLIDES_DAILY_BUDGET_PER_USER=20`, `SLIDES_GEMINI_ENDPOINT=` (→ `GEMINI_ENDPOINT`), `SLIDES_LLM_TIMEOUT_MS=60000`, `SLIDES_LLM_TOTAL_TIMEOUT_MS=90000`, `SLIDES_LLM_MAX_OUTPUT_TOKENS=10240` |
| Branches / PRs | `docs/teaching-slides-plan` → PR #182 into `main`: the plan commit plus one commit per slice; stays open until all five slices are done (D16). The local `feat/teaching-slides-server` branch was never pushed and has no PR; it points at the plan commit and holds nothing extra |

**Slice 2 (2026-11-11, no handoff: implemented on the user's direct instruction, `/analyze-change` not used), same
branch, commit `fcd0094`.** Server only; no client or mobile change.

| Item | Value |
| --- | --- |
| Lesson-plan source | `POST /api/resources/generate-slides` with `source: 'lesson_plan'` + `resourceId` (topic optional). Order: flag → schema → `findOwned` (missing / not-yours: identical 404) → type must be `lesson_plan` (400 `NOT_A_LESSON_PLAN`) → non-empty (400 `EMPTY_LESSON_PLAN`) → budget → Gemini. The plan's `content` goes in the user turn as its own delimited block (G9); request topic/class/subject win, the plan's title/grade/subject fill gaps. `meta.source: 'lesson_plan'`, `meta.sourceResourceId` set |
| Textbook pages | `POST /api/resources/generate-slides-from-source` (multipart `files` + `params` JSON). Snap-to-Lesson chain: `requireAttachmentsEnabled` with `extraGate` = `SLIDES_ENABLED` (503 `SLIDES_DISABLED`; **not** `SOURCE_GENERATION_ENABLED`, D17) → 3-file / 10-PDF-page cap → multer → `generateSlidesFromSourceSchema` → magic bytes → local PDF check (`server/src/lib/pdfInspection.js`: a child process with memory and time limits; 400 `PDF_PASSWORD_PROTECTED` / `PDF_DAMAGED` / `PDF_BLANK` / `PDF_UNREADABLE`, no AI call or budget spent) → slides budget **peeked** → attachment unit → slides unit (D14) → slides `GeminiService` (10240 cap; the attachment instance's 4096 is too low, §10.1). `sourceReadable: false` → 422 `SOURCE_UNREADABLE`. `attachmentLimiter` on the exact path |
| Diagram pass | Diagrams toggle on (default): `responseSchema` offers `diagramIntent` (the 6 `RENDER_SPECS` ids). The server keeps intents only on `explain` slides, ≤ 2, renderable types (`takeDiagramIntents`), then calls the Learning Representation `render()` in parallel on the slides instance, grounded on **that slide's own body + bullets** (title as the "question"). Success → `explain_diagram` + `diagram`; failure → stays `explain`, deck still 200. Whole deck re-validated. Gated by `SLIDES_ENABLED` + toggle only (D15). Telemetry: `diagramsRequested`, `diagramsRendered` |
| Per-slide assist | `POST /api/resources/slides/assist` `{ deck (object), slideId, action: 'simplify' \| 'regenerate' }`, `.strict()`. Flag → schema → deck through `slideDeckDocumentSchema` (400) → slide must exist (400) → **one slides-budget unit** (D18) → Gemini → math repair (retried) → only `title/bullets/body/question/notes` taken from the model; `id`, `layout`, `reveal`, `diagram` kept from the input; no notes added if the slide had none; accepted only if the whole deck still validates (else 502). Returns `{ slide, requestId }`; persists nothing. Shares the slides limiter |
| Prompt injection | All free text, the plan text and slide text in delimited user content; only enums (count, toggles, language, layout, action, question type, MIME types) in `systemInstruction`. New: triple backticks in untrusted text are neutralised (`fence()`, ``` → `'''`) so they can't close the delimiter (D17; the same gap remains in the lesson-plan and assessment prompts, P6) |
| Server files created | `server/test/resources.slides.sources.test.js` |
| Server files modified | `server/src/routes/resources.js` (shared `openSlidesRequest` / `runSlidesGeneration` / `addDeckDiagrams` / `sendSlidesOutcome`; two new routes; `capSourceAttachmentFlags` extracted from `generate-from-source`, unchanged behaviour), `server/src/lib/slidesPrompt.js` (`buildResponseSchema`, source and diagram rules, `buildSlideAssistPrompt`, `fence`), `server/src/lib/slideDeckSchema.js` (`takeDiagramIntents`, `slideDiagramText`), `server/src/actions/schemas/generateSlides.js` (`source`/`resourceId`, `generateSlidesFromSourceSchema`, `slideAssistSchema`), `server/src/index.js` (one `slidesLimiter` on `generate-slides` + `slides/assist`; `attachmentLimiter` on `generate-slides-from-source`), `server/src/learningRepresentation/rendering/renderer.js` (optional `signal`; returns `usage` when present; both additive) |
| Tests modified | `test/lib/slidesPrompt.test.js` (Slice 1's "no diagram yet" assertion replaced by the Slice 2 behaviour; new source, fence and assist tests), `test/lib/slideDeckSchema.test.js` (intents), `test/resources.slides.test.js` (R5 limiter bucket, R6 cancel aborts Gemini) |
| Dependencies / migrations / env vars | None |

**Slice 3 (2026-11-11, no handoff, `/analyze-change` not used), same branch, committed `a6166c7` (browser-test fixes, D20–D23 and review fixes in `80c404b`), pushed.** Client only, plus one
server drift test. No mobile change, no new dependency.

| Item | Value |
| --- | --- |
| Client flag | `VITE_SLIDES_ENABLED` (build-time, default off; `client/.env.example`). Gates the Generator's "Teaching Slides" switch, the `/slides/new` route and the Library's Slides filter chip. **Saved decks open in the deck viewer regardless.** The textbook-pages source also needs `VITE_ATTACHMENTS_ENABLED`. UX only: the server's `SLIDES_ENABLED` (+ `ATTACHMENTS_ENABLED`) is the gate (D19) |
| `client/src/lib/slides.ts` | Deck types; mirrored vocabularies `SLIDE_LENGTHS`, `SLIDE_INCLUDE_KEYS`, `SLIDE_LAYOUTS`, `SLIDE_THEMES` (pinned by `server/test/slidesClientDrift.test.js`); `parseDeck()` (defensive shape check; null → Markdown fallback); `generateSlides` / `generateSlidesFromPlan` (sends only `resourceId` + `source: 'lesson_plan'`, never plan text) / `generateSlidesFromPages` (multipart `files` + `params`), all with an `AbortSignal`; `saveDeck` (sends only `type`, `title`, `structured`; the server derives the rest), `duplicateDeck` ("Copy of …") |
| `SlideView` (`client/src/components/slides/SlideView.tsx`) | One slide on a 1920×1080 canvas scaled by `ResizeObserver` + CSS transform (D3). All 8 layouts; question answer only when `revealed`; `thumbnail` mode is `aria-hidden` and never reveals. **Every text field via escape-first `formatInlineMath`** (KaTeX `trust` untouched). Diagram slides reuse `LearningRepresentationDisplay`, lazy-loaded so recharts stays out of the Library chunk. Themes `classic_cream`, `dark_blue`, `high_contrast` (projector colours, independent of app dark mode) |
| `DeckViewer` | Current slide + Previous/Next (44px targets), counter, arrow/Page/Home/End keys while focus is inside the viewer, "Show answer" on question slides, speaker notes, thumbnail strip with `aria-current`. Position is component state; callers key it by deck (`requestId` / resource id) |
| Generation page `/slides/new` (`SlidesGeneratorPage.tsx`, lazy) | Source radio: Topic / Lesson plan (owner's plans via `listResources({ type: 'lesson_plan' })`; `?from=<id>` preselects) / Textbook pages (reuses `downscaleImage`, `validateNewAttachments`, `ATTACHMENT_ACCEPT`, `MAX_SOURCE_FILES`; G8: GeneratorPage's inline picker not refactored). Class / subject / language prefilled from the profile (blank for a lesson plan, so the plan's own apply), length 6/10, 6 include toggles, instructions. Generate → Cancel (`AbortController`, also on unmount) → deck viewer → title → Save (opens `/library/:id`) / Regenerate. Errors show the server's message |
| Entry points | Generator: a "Quiz & Worksheet / Teaching Slides" switch above the header (D7, no nav tab). Library: Slides filter (flag on) via `LIBRARY_FILTER_TYPES`; deck cards show the first slide and "N slides" instead of a snippet. `ResourceView`: a readable deck opens in `DeckViewer` with **Duplicate**; an unreadable one keeps the Markdown view. Edit stayed hidden in Slice 3 (added in Slice 4a) |
| Hosting | `client/vercel.json`: `/slides/:path*` rewrite (caught by `src/seo/pages.test.ts`; covers Slice 4–5 routes too) |
| Client files created | `src/lib/slides.ts`, `src/components/slides/SlideView.tsx`, `src/components/slides/DeckViewer.tsx`, `src/pages/SlidesGeneratorPage.tsx`; tests `src/lib/slides.test.ts`, `src/components/slides/SlideView.test.tsx`, `src/components/slides/DeckViewer.test.tsx`, `src/pages/SlidesGeneratorPage.test.tsx`, `src/pages/LibraryPage.slidesFlag.test.tsx` |
| Client files modified | `src/config.ts` (`SLIDES_ENABLED`, `LIBRARY_FILTER_TYPES`), `src/App.tsx` (lazy route), `src/pages/GeneratorPage.tsx` (switch only), `src/pages/LibraryPage.tsx`, `src/pages/ResourceView.tsx` (deck viewer; Duplicate only with the flag), `src/lib/resources.ts` (optional `limit`, `MAX_LIST_LIMIT`), `src/index.css` (one appended, scoped block), `.env.example`, `vercel.json`; tests `LibraryPage.test.tsx`, `ResourceView.test.tsx`, `GeneratorPage.test.tsx` (flag pinned off) |
| Client tests created (review fixes) | `src/pages/GeneratorPage.slides.test.tsx`, `src/pages/ResourceView.slidesFlagOff.test.tsx` |
| Decisions A–C and review fixes (`80c404b`, D20–D23) | `server/src/lib/slideDeckSchema.js` (`MAX_BULLET_REQUESTED` 120, `MAX_BULLET` 160), `server/src/lib/slidesPrompt.js` (prompt bounds from the constants; text unchanged), `server/src/routes/resources.js` (one validation retry in `runSlidesGeneration`; `openSlidesRequest` refunds only when the model produced no output, logs `budgetRefunded`, `validationRetries`, `modelResponses`, `upstreamStatus`), `server/src/gemini.js` (`parseGoogleError` codes on errors, throttled `[gemini] upstream error` log, per-model key skip with 5 min to 1 h doubling, 404 / `API_KEY_INVALID` rotation, model-aware key selection, all-keys-404 fast fail), `server/src/lib/geminiKeyPool.js` (optional `accept` filter on `getKey`, `hasAvailableKey`, `nextAvailableAt`), `server/src/lib/geminiPolicy.js` (`model_unavailable`, `API_KEY_INVALID` as auth, `parseGoogleError`), `server/src/lib/sendAiError.js` (400 `API_KEY_INVALID` as `UPSTREAM_AUTH`), `server/src/assistant/budget.js` (`refund`), client `ResourceView.tsx` and `LibraryPage.tsx` (decks parsed once per loaded resource or list); tests `test/gemini.keyRotation.test.js`, `test/lib/geminiKeyPool.test.js`, `test/lib/geminiPolicy.test.js`, new `test/lib/sendAiError.test.js`, `test/assistant/budget.test.js`, `test/resources.slides.test.js`, `test/resources.slides.sources.test.js`, `test/lib/slideDeckSchema.test.js`, `test/lib/slidesPrompt.test.js`, client `ResourceView.test.tsx` and `LibraryPage.test.tsx` |
| Browser-test fixes (`80c404b`) | `SlideView.tsx` (`useTextFit` auto-fit, `--slide-fit`), `index.css` (slide sizes relative to `--slide-fit`; deck-page header wrap at ≤640 px), `lib/slides.ts` (`defaultDeckTitle` drops "Lesson Plan:" and a repeated class), `TopBar.tsx` + `BottomNav.tsx` (Generator active on `/slides/*`), `SlidesGeneratorPage.tsx` (spacing classes), `ResourceView.tsx` (`resource-doc-header-deck`); tests `SlideView.test.tsx`, `slides.test.ts`, new `components/BottomNav.test.tsx` |
| Server files created | `server/test/slidesClientDrift.test.js` |

**Slice 4a (2026-11-12, handoff `eedc63e3`), same branch, committed `7c3f701`.** Client only, plus the drift test and one
additive server export. User decisions: Slice 4 split into 4a / 4b; reorder by Move up / Move down buttons (no drag, no
dependency); Edit on a saved deck only with `VITE_SLIDES_ENABLED`.

| Item | Value |
| --- | --- |
| Editor state (`client/src/lib/slideEditor.ts`) | Pure reducer: past / present / future (capped at 50); actions for title / text / notes, points, question (type, prompt, options, answer), layout, theme, move, duplicate, delete, undo, redo. Consecutive typing in one field is one undo step; selecting a slide isn't a step. `changeLayout` keeps id / title / notes, drops fields the new layout doesn't allow (undo restores them) and seeds required ones; "Explanation + diagram" only for a slide that already has a diagram. Duplicate: fresh id in the server's format, blocked at 16 slides or 2 diagrams; delete blocked at 4. `toSaveDeck` trims and drops empty optional text / points / options, never adds a field (an unedited deck round-trips byte-for-byte). `validateDeck` mirrors the deck schema's limits and `LAYOUT_RULES` and words each problem per slide |
| `SlideEditor` component | Toolbar (Undo, Redo, theme), filmstrip (thumbnail = select; Move up / down, Duplicate, Delete with `ConfirmDialog`), canvas (`SlideView`, answer shown), panel for the selected slide's layout fields + notes + problems. Ctrl/⌘+Z, Ctrl/⌘+Shift+Z / Ctrl+Y only outside text fields and only for keys from inside the editor's DOM (the portalled delete dialog's keys bubble through React but are ignored; review fix #2). After a confirmed delete, focus moves to the selected slide's thumbnail (browser-test fix #3). Renders no HTML itself |
| Layout | > 900px three panes; ≤ 900px one column with the filmstrip as a horizontal strip; ≤ 640px no canvas, the filmstrip becomes a vertical list of cards (thumbnail + title + actions). Each slide's four actions are a 2 × 2 grid of ≥ 44px buttons sized to the slide above 640px, one row on a phone (browser-test fixes #1–#2). One appended `.slide-editor*` block in `index.css` |
| `/slides/new` | The generated deck opens in the editor (keyed by `requestId`). Save sends `toSaveDeck(edited)`; Save is disabled with "Fix before saving: Slide N: …" while invalid; Regenerate over edits asks first; the result section stays mounted and `hidden` while generating, so a cancelled or failed Regenerate keeps the edits, undo history and selected slide (review fix #1, B4); a changed deck title also counts as unsaved (review fix #3); beforeunload + `useBlocker` guard while edited and unsaved (cleared before the post-save navigation) |
| `/slides/:id/edit` (`SlideEditorPage.tsx`, lazy, flag-gated route) | Loads the owner's deck (404 → "This resource no longer exists."; not a readable deck → no editor, link back). Save = PATCH `{ title, structured }` only; the server's 400 is shown as worded; stays on the page; undo history kept after a save. Done → `/library/:id`; same guard |
| Entry points | `ResourceView`: Edit for a readable deck with the flag on (none with it off, none for an unreadable deck). `ResourceWorkspace` (R4): a deck redirects to `/slides/:id/edit` (flag on) or `/library/:id` (flag off) |
| R16 | Slide headings: `h2` on a title slide, `h3` elsewhere (was `h1` / `h2`); the `.slide h1, h2` margin reset now covers `h3` |
| Server | `slideDeckSchema.js` also exports `MIN_OPTIONS` (additive). `test/slidesClientDrift.test.js` pins the 14 mirrored limits, `SLIDE_QUESTION_TYPES` and `LAYOUT_RULES` |
| Files created | `client/src/lib/slideEditor.ts` (+ test), `client/src/components/slides/SlideEditor.tsx` (+ test), `client/src/pages/SlideEditorPage.tsx` (+ test) |
| Files modified | `client/src/pages/SlidesGeneratorPage.tsx` (+ test: data router, a 4-slide fixture, editing tests), `ResourceView.tsx` (+ both tests), `ResourceWorkspace.tsx` (+ test), `components/slides/SlideView.tsx` (+ test), `App.tsx`, `index.css`; `server/src/lib/slideDeckSchema.js`, `server/test/slidesClientDrift.test.js` |
| Dependencies / migrations / env vars | None |

**Slice 4b (2026-11-12, handoff `2354b5be`), same branch, uncommitted.** Client only; the assist route is Slice 2's.
User decisions (2026-11-12): D18 kept (each assist spends one slides-budget unit, said in the UI); R9 handled by a
warning in the preview (no extra Gemini call).

| Item | Value |
| --- | --- |
| `assistSlide` (`lib/slides.ts`) | `POST /resources/slides/assist` with `{ deck (object), slideId, action }` and the Cancel signal. The reply is model output: it is used only if `slide.id` is the asked-for id, `layout` is unchanged and the deck with it still passes `parseDeck`; otherwise a 502-style `INVALID_AI_RESPONSE` error. Server errors pass through as worded |
| Reducer | `replaceSlide { id, slide }`: one undo step, keeps the id and the selection; unknown id is a no-op |
| AI help (`SlideEditor`) | In the selected slide's panel: Simplify and Regenerate (44px), "Each uses 1 of your daily slide generations, even if you cancel." (D18; a Cancel is never refunded). Disabled with "Fix the problems in your slides first." while `validateDeck` reports anything (UX only; the server re-validates). Sends `toSaveDeck(deck)`. A reply after Cancel or unmount is dropped |
| Preview (`SlideAssistDialog.tsx`, new) | Portalled modal (`role="dialog"`, `useDialogFocus`: focus in, Tab trap, app inert, focus back; Escape = Cancel). Opens at once with "Simplifying / Rewriting slide N…" and Cancel (aborts the request); the same `role="status"` line then says "Suggestion ready." (focus is not moved to Apply). Then Current and Suggested side by side (> 640px) or stacked, both drawn by `SlideView` (escape-first), the note "Applying replaces this slide in the editor. Not saved until you Save. Undo brings the old one back.", and for a diagram slide "The diagram stays as it was. Check it still matches the new text." (R9). Errors inline. Builds on `.ai-preview*`; one appended `.slide-assist*` block in `index.css` |
| "Make slides from this" | `ResourceView`: lesson plans only, with `SLIDES_ENABLED`; opens `/slides/new?from=<id>` (the page already preselects the plan; the server owner-checks it) |
| Deck size (B9, 2026-11-13) | The serialised deck must be ≤ 50000 characters **and** ≤ 60000 UTF-8 bytes (`MAX_DECK_BYTES`, server schema + `validateDeck`, drift-pinned), so it fits the 64kb `/api/resources` body as a Save or an assist request; an oversized JSON body anywhere now gets 413 `PAYLOAD_TOO_LARGE` instead of 500 (`server/src/index.js` error handler) |
| Files created | `client/src/components/slides/SlideAssistDialog.tsx` |
| Files modified | `client/src/lib/slides.ts`, `lib/slideEditor.ts`, `components/slides/SlideEditor.tsx`, `pages/ResourceView.tsx`, `index.css`; tests `lib/slides.test.ts`, `lib/slideEditor.test.ts`, `components/slides/SlideEditor.test.tsx`, `pages/ResourceView.test.tsx`, `pages/ResourceView.slidesFlagOff.test.tsx` |
| Dependencies / migrations / env vars | None |

**Slice 5a (2026-11-13, handoff `70a95e16`), same branch, uncommitted.** Client only. User decisions (D24): Slice 5 split
into 5a / 5b; present/export telemetry deferred; share = print + hint; the offline cache tested without a new dependency.

| Item | Value |
| --- | --- |
| Controls (`client/src/lib/presentControls.ts`, new) | Pure, no DOM. `keyToAction`: → ↓ PageDown Space Enter = next; ← ↑ PageUp = previous; Home / End; `B` black screen; `G` grid; digits then Enter = jump (1-based, two digits at most, out of range or 0 ignored, not clamped); Esc clears a typed number, then closes the grid, then exits. Ctrl/Alt/⌘ combinations ignored. On a black screen any key, Esc included, only brings the slide back. In the grid only `G` and Esc are taken, so Tab / Enter / Space reach the thumbnails. `presentReducer`: on a question slide "next" shows the answer first and moves on with the next press; an answered question stays answered when you come back; `advance` skips the reveal step (teacher view). `classifyGesture`: swipe ≥ 50px with ≤ 60px drift = next / previous; a tap (≤ 10px) on the left / right third = previous / next, centre = show or hide controls; ≥ 600ms press = grid; a quick two-finger tap = black screen; a pinch or slow drag does nothing |
| `PresentMode` (`components/slides/PresentMode.tsx`, new, lazy) | A portalled fixed overlay (`role="dialog"`, "Presenting: <title>", `useDialogFocus`: focus in, Tab trap, page inert, focus back to Present). Asks for `requestFullscreen()` on the overlay where it exists; refused or missing (iPhone Safari) → the overlay is the fallback. Leaving fullscreen by the browser's own Esc (`fullscreenchange`) exits; unmount leaves fullscreen. Screen Wake Lock while open, asked again on `visibilitychange`, released on exit, silent when refused. Letterboxed 16:9 stage (`SlideView`); the control bar (Previous, counter, Next, Show / Hide answer, Grid, Black screen, Exit; all ≥ 44px) hides after 3s idle and comes back on mouse movement, a centre tap or focus. Enter / Space on a focused control activate it, not "next". Grid of `SlideView` thumbnails (mounted only while open; focus on the current slide). Gestures via Pointer Events on the stage only. **Review fixes (handoff `ff258002`):** #1 the control bar prevents `mousedown`, so a clicked control doesn't keep focus (the bar still auto-hides and clicker keys still reach the presenter; Tab focus unchanged); #2 the stage captures the pointer on `pointerdown` (where supported), a `pointerdown` for an already-tracked pointer starts a fresh gesture, and `lostpointercapture` for a still-down pointer drops the gesture |
| Teacher view / phone | `(max-width: 640px) and (orientation: portrait)` → teacher view: slide thumbnail, title, "Ask the class" (prompt, options, answer), speaker notes in large text, big Previous / Next (Next uses `advance`). Phone on its side (`(orientation: landscape) and (max-height: 640px) and (pointer: coarse)`) → the slide, plus a one-time "Mirror your screen to a TV or projector…" hint remembered under `slidesMirrorHintSeen` in `localStorage` (try/catch: missing or throwing storage → shown every time, never an error) |
| Entry point | `ResourceView`: **Present** for a readable deck with `SLIDES_ENABLED` (as Edit / Duplicate). Presenting makes **no request**, so nothing server-side gates it; hiding it with the flag off is only for consistency with the kill switch |
| Text rendering | Every slide field through `SlideView` / `formatInlineMath` (escape first), the teacher view's title, prompt, options, answer and notes included. No new HTML sink |
| Manual-test fixes (handoff `6b89a96c`) | **Deck page actions:** at ≤ 640px the deck header's action row wraps (`.resource-doc-header-deck .resource-doc-actions`), so Present, Edit, Duplicate and Delete stay on screen (Duplicate / Delete on a second line); > 640px unchanged. **Rotation:** switching between the stage and the teacher view forgets any tracked gesture (its up can't reach the unmounted stage) and clears a black screen on entering the teacher view (P5a-4); slide, revealed answers, grid and typed number kept. **Fullscreen retry (P5a-3):** `useFullscreen` returns `{ isFullscreen, enter }`; an "Enter fullscreen" control (≥ 44px) shows in the bar while the overlay isn't fullscreen and the browser has element fullscreen (never on iPhone Safari); leaving fullscreen still exits. **Safe areas (P5a-5):** the letterbox height subtracts the top/bottom safe-area insets. **Per the CSS spec and browser documentation (not checked on a notched device), this has no effect today:** insets are 0 unless the page opts in with `viewport-fit=cover`, which `client/index.html` doesn't, and without it the browser keeps the page out of the notch and home-indicator areas, so the original concern doesn't apply; the CSS is kept in case the app opts in. **Review nits (handoff `b4716676`):** at ≤ 640px the deck page's four action buttons are at least 44 × 44px; "Enter fullscreen" shows only after a request was actually refused (no flash while the first request is pending or after it succeeds) |
| CSS | One appended `.present-*` block in `index.css` (z-index 2100, safe-area insets, `touch-action: none` on the stage only, `100dvh` letterbox with a `100vh` fallback, `prefers-reduced-motion`) |
| Files created | `client/src/lib/presentControls.ts` (+ test), `client/src/components/slides/PresentMode.tsx` (+ test) |
| Files modified | `client/src/pages/ResourceView.tsx`, `index.css`; tests `pages/ResourceView.test.tsx`, `pages/ResourceView.slidesFlagOff.test.tsx` |
| Not in 5a | Present for an unsaved deck (`/slides/new`, editor), a `/slides/:id/present` route, pinch-zoom on diagrams, bullets one at a time, presenter second window (Phase 2), telemetry (deferred, D24) |
| Dependencies / migrations / env vars | None |

**Slice 5b (2026-11-13, handoff `f7c64620`), same branch, uncommitted.** Client only. User decisions in the analysis:
print-safe colours; precache KaTeX woff2; B5 / B7 / B8 polish **not** in 5b (stays in P6).

| Item | Value |
| --- | --- |
| Offline copy (`client/src/lib/slidesOfflineCache.ts`, new) | Plain IndexedDB, no dependency (D24d). DB `sarastech-slides`, store `decks`, key `<userId>:<resourceId>`, value `{ resource, savedAt }`. `saveDeckCopy` / `getDeckCopy` / `removeDeckCopy` / `clearDeckCopies` **never reject**: missing, throwing, erroring or blocked IndexedDB = "no copy" / skipped (§9.4). Save / get / remove open one connection per call and close it after; `clearDeckCopies` deletes the whole database and opens none, so a signed-out load creates no database (review fix #1). No size cap (each deck ≤ `MAX_DECK_BYTES`) |
| `ResourceView` | Writes the copy when a deck **this build can draw** loads (from the memoised `parseDeck`, so the page still parses once). On `getResource` failing with `ApiError` status **0** only, reads the copy **for the signed-in user** and shows it with "You're offline. Showing the copy saved on this device." (Present works from it). A **404** removes the copy and shows the existing "no longer exists" (never the copy); 401 / 403 / 500 never fall back. A successful Delete removes the copy. The offline copy is never written back over itself. **Save as PDF** (deck + `SLIDES_ENABLED`, beside Present): mounts the print sheet (a new key per press, so each press prints) and shows "Choose "Save as PDF" in the print dialog, then share the file in WhatsApp." (D24c; no share API). **Deviation (stricter than the handoff):** with `SLIDES_ENABLED` off the copy is neither written nor read, like Present (kill switch) |
| Logout (`auth.tsx`) | `clearDeckCopies().catch(() => {})` after local state clears, before the revoke call (G10); sign-out stays instant, and a failing clear never keeps the user signed in |
| Print (`components/slides/DeckPrintView.tsx`, new) | Portals `.slides-print` to `<body>`: one `SlideView` per slide (question answers shown: a teacher copy), offscreen on screen at its print width (277mm) so `SlideView`'s `ResizeObserver` scale is already right. A deck with a diagram awaits the lazy `LearningRepresentationDisplay` chunk, then the Suspense placeholders (≤ 3s), then **1.6s for recharts' draw-in** (the handoff's HYPOTHESIS; the wait is added without a browser check, so this is a deviation to confirm by hand). Then `body.slides-printing` + `window.print()`; the class goes on `afterprint` or unmount. All text via `SlideView` / `formatInlineMath`; no new HTML sink |
| CSS (`index.css`, one appended block) | Named page `@page slides-print { size: A4 landscape; margin: 10mm }` and `page: slides-print` per sheet page, so the app-wide `@page { size: A4; margin: 1.6cm }` and both existing `@media print` blocks are untouched. `body.slides-printing > :not(.slides-print)` hidden on paper. Print-safe colours: every theme white background, `#111` text, `#7c2d12` accent, answer / example boxes bordered (backgrounds aren't printed by default) |
| Service worker (`vite.config.js` **and** `vite.config.ts`) | `globPatterns: ['**/*.{js,wasm,css,html,woff2}']` (Workbox's default plus woff2, review fix #2) so KaTeX fonts are precached. Vite builds with `vite.config.js` (looked up before `.ts`); both are tracked, so both changed. `/api/` stays `NetworkOnly` (checked in the built `sw.js`) |
| Limits | An offline **cold start** still signs the teacher out (P5), so the copy helps only while the session lives. Named `@page` needs Chrome 85+ / Firefox 110+ / Safari 18.2+; older engines print A4 portrait. `afterprint` may not fire on some mobile browsers (the class only matters on paper, and the next press remounts) |
| Files created | `client/src/lib/slidesOfflineCache.ts` (+ test), `client/src/components/slides/DeckPrintView.tsx` (+ test), `client/src/lib/auth.logout.test.ts` |
| Files modified | `client/src/pages/ResourceView.tsx`, `client/src/auth.tsx`, `client/src/index.css`, `client/vite.config.js`, `client/vite.config.ts`; tests `pages/ResourceView.test.tsx`, `pages/ResourceView.slidesFlagOff.test.tsx` |
| Print fix S5b-2 (handoff `612d87ae`) | A transform shrinks the 1920 × 1080 canvas only visually, so on paper Chrome split its 1080px layout box across the ~718px printable height and dropped part of each slide. `SlideView` now also sets `--slide-scale` (the measured scale, inert elsewhere); the Slice 5b `@media print` block adds `.slides-print .slide { transform: none !important; zoom: var(--slide-scale, 1) }`. Print sheet on paper only; screens keep the transform. Tests: `SlideView` (scale exposed, transform kept), `DeckPrintView` per theme, new `slidesPrintCss.test.tsx` (the rule is inside `@media print`, and no screen rule zooms by `--slide-scale`) |
| Review fixes (handoff `b719fc46`) | **#1** the copies are also cleared when the **server** ends the session (`SESSION_ENDED_EVENT`, and a 401 from `/auth/me` in `reconcile`), not only on logout; a network failure still never clears them or signs out. Because that event fires on every signed-out load, `clearDeckCopies` now **deletes the database** (`indexedDB.deleteDatabase`) instead of opening it, so anonymous visitors get no database. **#2** `globPatterns` keeps Workbox's default `wasm`: `'**/*.{js,wasm,css,html,woff2}'` (both configs). **#3** `printReq` resets on every load, so another resource on the mounted page (e.g. after Duplicate) has no print sheet or hint. **#4** an IndexedDB open reported `blocked` that succeeds later closes that connection |
| Dependencies / migrations / env vars | None |

**Deviation from the handoff:** the handoff said to abort on `req` `'close'` (the `/coach` pattern,
`server/src/index.js` ~586). Measured on Node v26: a request's `'close'` fires on **every** request once
its body is read, which would abort every generation. The route listens on `res` `'close'` with
`!res.writableFinished` instead (verified: a normal request is not aborted; a cancelled one is). Whether
`/coach` is affected is **unverified** and out of scope.

### P3. Testing and verification

| Date | What was run | Result |
| --- | --- | --- |
| 2026-11-11 | Phase 0 Gemini probe (throwaway script, not committed; §10.1) | 2.5-flash 8/8 valid; 3.6-flash 3/6 503 + 2 invalid; 14 slides HTTP 400 on both |
| 2026-11-11 | `server/`: `npx prisma generate` | First attempt: `EPERM` (engine DLL held by the local dev server). **Re-run after the dev server was stopped: pass** (Prisma Client v6.19.3) |
| 2026-11-11 | `server/`: `npm run lint` | Pass (0 problems) |
| 2026-11-11 | `server/`: `npm test` | **Pass: 109 files, 2830 tests** (run twice; the second after the clean `prisma generate`) |
| 2026-11-11 | `client/`: `npm run lint` | Pass (0 errors; 1 pre-existing warning in `useClassroomQueue.ts`, untouched) |
| 2026-11-11 | `client/`: `npm test` (local Node v26) | 1217 passed, **57 failed**: all `localStorage` `TypeError`s (`getItem`/`clear` of undefined) in 5 untouched files (`apiSession`, `ContentPage`, `HomePage`, `AnnouncementBar`, `usePreferences`). Known Node 26 runtime issue; previously recorded as 53. Not run on Node 20 (CI's version) |
| 2026-11-11 | `client/`: `npm run build` (typecheck) | Pass |
| 2026-11-11 | `mobile/`: `npm run lint` / `npm run typecheck` / `npm test` | Pass / pass / **pass: 70 suites, 624 tests** |
| 2026-11-11 | Review fixes #1–#3 (handoff `69a396a5`): `server/` `npx prisma generate` → `npm run lint` → `npm test` | Pass / pass / **pass: 109 files, 2837 tests**. Client and mobile untouched by these fixes |
| 2026-11-11 | `/review-change` round 1 (AI-assisted) | 0 must-fix, 2 should-fix (#1 ungrounded diagram slides accepted from generation; #2 deck columns could desync from `deck.meta`), 5 nits (#3–#7). #1–#3 fixed |
| 2026-11-11 | `/review-change` round 2 (AI-assisted) | 0 must-fix, 0 should-fix; nits #4–#7 deferred (P6). Gates not re-run during the review |
| 2026-11-11 | Pre-commit re-run of all gates (on `docs/teaching-slides-plan`) | **Server:** `npx prisma generate` `EPERM` again (engine DLL held by the running local `npm start`; client already generated, so not re-tried); lint pass; **tests pass: 109 files, 2837 tests**. **Client:** lint pass (same 1 pre-existing warning); build pass; tests on local Node v26: 1217 passed, 57 failed (same 5 untouched files, all `localStorage` `TypeError`s). **Client tests on Node 20 not run locally** (no Node 20 installed; fetching one was not permitted): PR #182 CI (Node 20) is the check. **Mobile:** lint pass; typecheck pass; tests pass: 70 suites, 624 tests |
| 2026-11-11 | Slice 2, `server/`: `npx prisma generate` → `npm run lint` → `npm test` | `prisma generate` `EPERM` (same cause: the running local `npm start` holds the engine DLL); lint pass; **tests pass: 110 files, 2888 tests** (+51: 39 in `resources.slides.sources.test.js`, 2 R5/R6, prompt and intent unit tests). Client and mobile untouched by Slice 2, not re-run |
| 2026-11-11 | Slice 2 `/review-change` (AI-assisted, uncommitted diff vs `1380630`) | 0 must-fix, 1 should-fix (#1 assist could drop a slide's notes), 6 nits (#2 diagram tokens not logged, #3 budget peek race, #4 diagram pass adds up to a second deadline, #5 R6 test timing race, #6 pages wording, #7 renderer input not fenced); 3 pre-existing |
| 2026-11-11 | Slice 2 review fixes #1, #2, #5, #7, then `server/` gate | `prisma generate` `EPERM` (dev server lock); lint pass; **tests pass: 110 files, 2891 tests** (+3: notes kept ×2, renderer fencing; the diagram-telemetry and R6 tests were tightened) |
| 2026-11-11 | **PR #182 CI on `fcd0094`** (Slices 1–2 pushed) | Secret scan pass; **Server (lint, test) pass**; **Client (lint, test, build) pass on Node 20**, so the 57 local `localStorage` failures are confirmed Node 26 only; Mobile (lint, typecheck, test) pass. The **Vercel** check fails with "Cannot deploy from a private GitHub organization repository on the Hobby plan": a hosting-plan limit, not a code failure |
| 2026-11-11 | Slice 3, `client/`: `npm run lint` → `npm test` → `npm run build` | Lint pass (the 1 pre-existing warning). Tests on local Node v26: **1268 passed**, 57 failed, the same 5 untouched files and `localStorage` errors as before (+51 new Slice 3 tests). A first run also failed `src/seo/pages.test.ts` (no `vercel.json` rewrite for `/slides/new`); fixed. Build pass |
| 2026-11-11 | Slice 3, `server/` gate (drift test added) | `npx prisma generate` **pass** (Prisma Client v6.19.3; the dev-server lock is gone); lint pass; **tests pass: 111 files, 2895 tests** |
| 2026-11-11 | Slice 3 self-review (AI-assisted, inline, against the `/review-change` checklist) | 2 bugs found and fixed with tests: (a) `DeckViewer` reset to slide 1 whenever `ResourceView` re-rendered (`parseDeck` makes a new object each render) → reset now by `key`; (b) a lesson-plan deck sent the profile's class/subject, overriding the plan's → blank for that source. Nits deferred: R13–R15 (P6). Not yet run: a separate `/review-change` pass, and any browser check |
| 2026-11-11 | Slice 3 `/review-change` (AI-assisted, uncommitted diff vs `fcd0094`) | 0 must-fix, 1 should-fix (#1 lesson-plan picker silently capped at the server's default 50 plans), 4 nits (#2 Duplicate shown with the flag off → 503; #3 no flag on/off test for the Generator switch / route; #4 a title slide's `h1` duplicates the page's; #5 thumbnails mount full diagram views); 2 pre-existing (`GET /resources` returns full `structured` for up to 50 rows; radio cards lack arrow-key movement) |
| 2026-11-11 | Slice 3 review fixes #1, #2, #3, then `client/` gate | #1: `listResources` takes an optional `limit` (`MAX_LIST_LIMIT` = the server's cap, 100); the picker asks for 100 and says so when full. #2: Duplicate only with `SLIDES_ENABLED`. #3: Generator switch tested flag on (`GeneratorPage.slides.test.tsx`) and off; flag-off tests now **pin** the flag in their config mock instead of reading the ambient `client/.env`. Lint pass; build pass; tests on Node v26: **1274 passed**, 57 failed (the same known 5 files) |
| 2026-11-11 | **PR #182 CI on `a6166c7`** (Slice 3 pushed) | Secret scan, Server, Client (Node 20), Mobile: **pass**. Vercel: fail (hosting plan, as before) |
| 2026-11-11 | **Manual browser test of Slice 3** (Chrome, Super Admin account, local `dev.db`; server with `SLIDES_ENABLED`/`ATTACHMENTS_ENABLED` and `SLIDES_GEMINI_ENDPOINT` = gemini-2.5-flash as session env vars; later runs on a `vite preview` production build because of the OneDrive watcher issue below) | **Pass:** Generator switch; empty-topic validation; loading state; topic deck (6 slides, 33 s); keyboard/thumbnail navigation; Show/Hide answer; speaker notes; Save → `/library/:id` (server-derived class/subject); Duplicate; Library Slides filter, deck cards and empty state; lesson-plan deck (plan's class used); error, budget-exhausted and rate-limit messages; **Cancel** (UI stops; server logs `CLIENT_ABORTED`, 0 tokens); phone (390 px, via iframe) and desktop layouts. **Bugs found and fixed (5):** long slides clipped (now auto-fit to the 28 px floor); doubled lesson-plan title; Generator not highlighted on `/slides/*` (top + bottom nav); missing spacing under the plan picker / above Make slides; deck page title squeezed on phones. All five re-verified in the browser. **Not completed:** textbook-page generation (0 of 3 model responses passed validation: finding A); a *successful* Regenerate (the UI path works; the one live response failed validation); any diagram slide (the model tagged none in 4 decks) |
| 2026-11-11 | Client gate after the browser fixes | Lint pass (pre-existing warning only); build pass; tests on Node v26, run twice: **1280 passed**, 57 failed (the same 5 known files). One Slice 3 test (`SlideView` diagram, lazy chunk) timed out once under full-suite load → `findByText` timeout raised to 5 s, assertion unchanged. Server untouched |
| 2026-11-11 | Decisions A–C (D20–D22), `server/` gate | `npx prisma generate` `EPERM` (engine DLL held by a running local `node src/index.js`; not stopped); lint pass; **tests pass: 111 files, 2932 tests** (+37 vs the previous server run: key rotation, error parsing, budget refund, route refunds, validation retry, bullet bounds). Two existing assertions changed **by decision**, not weakened: a 404 now classifies as `model_unavailable` (was `client_error`; still non-retriable on the same key), and a model-emitted diagram slide is still a 502 but now after the one validation retry (2 calls, 1 budget unit). `client/` and `mobile/` unchanged this round. Not run live: key rotation against the real pool, textbook-page decks |
| 2026-11-12 | `/review-change` of the uncommitted changes (browser-test fixes plus decisions A–C) vs `a6166c7` (AI-assisted, run by the user) | 0 must-fix, 3 should-fix, 3 nits, 1 pre-existing. #1 the model-availability rotation turned ‘busy’ into ‘unavailable’ when the only key with the model was rate-limited; #2 a 1-hour skip after one 404 took a one-key pool (Coach too) down for an hour; #3 refunding failures removed the daily cap on expensive validation failures; #4 all-keys `API_KEY_INVALID` reported as a generic outage; #5 per-call warning volume; #6 deck re-parsed on every render |
| 2026-11-12 | Review fixes #1–#6 (D21 refined, D23), then full gates | `server/`: `npx prisma generate` **pass** (Prisma Client v6.19.3; the file lock is gone since the local servers were stopped), lint pass, **tests pass: 112 files, 2962 tests** (+30 vs the previous server run: key-pool filter, model-aware selection and cooldown, log throttle, `sendAiError`, refund only without output). `client/`: lint pass (pre-existing warning only), build pass, tests on Node v26: **1282 passed**, 57 failed (the same 5 known files). `mobile/` untouched. Regression checks: the #6 client test was run with the memoization temporarily removed and **fails (deck parsed 4 times, expected 1)**; the #1 test was traced against the old selection logic (it ended as a 404) but not executed against it. Existing assertions changed **by decision D23**, not weakened: a deck failing validation, a truncated or malformed answer and an unreadable-pages verdict now keep the unit (they were refunded), and the assist test now separates ‘upstream failure refunds’ from ‘malformed answer keeps’. Not run live: key rotation against the real key pool; textbook-page decks |
| 2026-11-12 | **Live re-test on `80c404b`** (Chrome, Super Admin, local `dev.db`; server `node src/index.js` started by the agent, client Vite dev; 7-key pool; Diagrams off, 6 slides, nothing saved) | **Run 1, topic "Photosynthesis", Class 7 Science:** 504 after 90 s. `callsMade: 2`, `modelResponses: 0`, `outputTokens: 0`, `budgetRefunded: true`, no `[gemini] upstream error` line. Cause: `SLIDES_GEMINI_ENDPOINT` was unset, so slides fell back to the app's `GEMINI_ENDPOINT` = **gemini-3.6-flash**, which never answered within the 60 s per-call timeout (retry hit the 90 s deadline). Timeouts are retried without key rotation, by design (`gemini.js` timeout branch). **Fix (environment only):** `SLIDES_GEMINI_ENDPOINT` = gemini-2.5-flash added to the local `server/.env`; Coach keeps `GEMINI_ENDPOINT`. **Run 2, same topic:** **200 in 19.5 s**, 1 call, 6 slides, prompt 1119 / output 904 / thinking 2837 tokens, `budgetRefunded: false`. **Run 3, textbook page** (one synthetic PNG, original text on the water cycle with a distinctive "Meena, Nagpur" activity): **200 in 53.6 s**, 6 slides grounded on the page (slide 4 "Understanding Condensation: Meena's Activity"). **Key rotation (D21) verified live:** 6 consecutive `404 NOT_FOUND` → `model_unavailable` for gemini-2.5-flash on 6 different key fingerprints, then success on the 7th; `callsMade: 7`, `modelResponses: 1`. One 401 before it was a normal access-token refresh. **Budget:** refund without model output (run 1) and no refund on success (runs 2–3) verified; "validation failure keeps the unit" not exercised live (unit tests only). **New findings:** F1 only 1 of 7 keys serves gemini-2.5-flash, so slides depend on one key's quota; F2 the pages deck used 9071 thinking + 914 output = 9985 of the 10240 cap (risk of `OUTPUT_TRUNCATED` for 10-slide or 3-page decks); F3 the route log records `code: 23` (the timeout `DOMException`'s numeric code) and `status: undefined` for a deadline, instead of a string code (`resources.js` `error.code \|\| 'UPSTREAM_ERROR'`); the client still got the correct 504. Not tested live: diagrams, lesson-plan source, assist, 10-slide length, PDF |
| 2026-11-12 | Slice 4a (handoff `eedc63e3`), `client/`: `npm run lint` → `npm test` → `npm run build` | Lint pass (0 errors; the 1 pre-existing `useClassroomQueue.ts` warning). Build pass (one TS2790 in the new `slideEditor.ts` fixed first). Tests on local Node v26: **1333 passed**, 57 failed, the same 5 known files and `localStorage` errors (+51 tests: reducer 24, `SlideEditor` 7, `SlideEditorPage` 8, generator-page editing 5, `ResourceWorkspace` deck redirect 2, `ResourceView` Edit 1, `SlideView` heading levels 1, plus changed cases). Two existing assertions changed **by decision**, not weakened: `ResourceView` "a readable deck has no Edit" → "Edit opens the deck editor" (flag on); the generator page's fixture deck grew from 2 to 4 slides (2 is below the server's minimum, so the new pre-Save check rightly blocked it). The generator-page tests moved to a data router for `useBlocker`, with the same test-only `Request` shim as `ResourceWorkspace.test.tsx` (jsdom's `AbortSignal` vs Node's `Request`, probed: every unblocked data-router navigation fails without it) |
| 2026-11-12 | Slice 4a, `server/`: `npx prisma generate` → `npm run lint` → `npm test` | First `prisma generate`: `EPERM` (engine DLL held by the live-test server the agent had started); that server was stopped, then generate **pass**; lint pass; **tests pass: 113 files, 3012 tests** (includes the uncommitted Coach requested-language tests in the working tree). The drift test was seen failing on a real mismatch during development (an empty `required: []` parsed as missing) before the fix. Not run: a browser check of the editor; mobile (untouched) |
| 2026-11-12 | `/review-change` of the uncommitted Slice 4a diff (AI-assisted, run by the user) | 0 must-fix, 1 should-fix, 2 nits, 1 pre-existing (`ResourceView` Delete still uses `window.confirm`). #1 `/slides/new` unmounted the editor while generating, so a confirmed Regenerate that was then cancelled or failed brought back the generated deck and silently dropped the teacher's edits (B4, now with data loss); #2 Ctrl+Z in the portalled delete dialog bubbled to the editor and undid behind it; #3 the generator page's unsaved-changes check ignored a title-only edit |
| 2026-11-12 | Slice 4a review fixes #1–#3, `client/`: `npm run lint` → `npm test` → `npm run build` | #1 the result section stays mounted and is `hidden` while generating (`.slides-result[hidden] { display: none }`, since `display: flex` would override the attribute), which also **resolves B4**; #2 the editor's key handler ignores events whose target is outside the editor's DOM; #3 the suggested title is kept with the result and a changed title counts as unsaved. Lint pass (pre-existing warning only), build pass, tests on Node v26: **1337 passed**, 57 failed (the same 5 known files); +4 tests: cancelled Regenerate keeps edits, undo history and the leave guard; failed Regenerate keeps edits; title-only edit guarded; Ctrl+Z in the delete dialog does not undo. The new tests were not run against the old code. Not run: a browser check |
| 2026-11-12 | **Browser test of Slice 4a** (Chrome, Super Admin, local `dev.db`; server `node src/index.js` started by the agent and stopped after; client Vite dev). Saved deck "Copy of Copy of Slides: Photosynthesis (Class 7)" (6 slides) at `/slides/:id/edit`. The Chrome window was maximized and would not resize, so tablet (820px) and phone (390px) were measured with the editor in a fixed-width same-origin iframe. Regenerate on `/slides/new` used a `fetch` stub inside that iframe only (first call returned a fake 5-slide deck, the second waited for Cancel); `window.confirm` was stubbed there too, so no browser dialog opened. **No Gemini call** (the server log shows no slides request), **nothing saved**: every edit was undone and Save was disabled at the end | **Passed:** editing a slide title updates the canvas and thumbnail and enables Save; Undo/Redo buttons; Ctrl+Z / Ctrl+Shift+Z with focus on a filmstrip button; Ctrl+Z inside the delete dialog does not undo (review fix #2 confirmed); Escape closes the dialog and returns focus to Delete; a confirmed delete is undone by Undo; Regenerate → confirm → Cancel keeps the edited point, the slide order, the deck title and the selected slide ("Slide 2 of 5"), with the editor mounted but `display: none` during generation (review fix #1 confirmed), and the undo history (two Undos reverted the move, then the point); no page-level horizontal overflow from the editor at 1280 / 820 / 390. **Found:** #1 (should fix) at ≤900px each slide's four 44px action buttons (188px) were wider than the 150px item, so every Delete except the last sat under the next slide's Move up and a click moved that slide instead; #2 (should fix) on desktop the same 188px row overflowed the 175px side strip, so Delete was half clipped and clicking it scrolled the strip sideways; #3 (a11y nit) after a confirmed delete focus fell to `<body>` (the dialog's opener was removed with the slide), so Ctrl+Z stopped working until the teacher clicked back in; #4 (nit) on a phone the slide title beside the thumbnail shows only "1…."; #5 (nit) the Theme select is the browser's default white control. Seen but outside Slice 4a: the strip's white scrollbar (B5) and the app top bar overflowing by 22px at 820px. Not tested: a real touch device, a failed Regenerate in the browser (unit test only), the leave-page prompts (a real dialog would block the browser extension), the pages and lesson-plan sources |
| 2026-11-12 | Browser-test fixes #1–#3, `client/`: `npm run lint` → `npm test` → `npm run build`, then a browser re-check | #1/#2 the action buttons are a 2 × 2 grid sized to the slide on desktop and tablet (each still at least 44px), and stay in one row on a phone, where they already fitted; #3 after a confirmed delete focus moves to the selected slide's thumbnail. Lint pass (pre-existing warning only), build pass, tests on Node v26: **1338 passed**, 57 failed (the same 5 known files); +1 test (focus after delete, and Ctrl+Z from there undoes it), which **fails with the fix removed**. **Browser re-check** (same saved deck, iframe at 1280 / 820 / 390, no edits kept): all 24 buttons (6 slides × 4) hit their own target at each width and none is under 44px; the desktop strip no longer scrolls sideways; after a delete, focus was on "Edit slide 1", and Undo restored the slide; Save disabled at the end. Nits #4 and #5 not changed |
| 2026-11-12 | **Slice 4a committed** as `7c3f701` `feat(slides): add structured slide editor (Slice 4a)` on `docs/teaching-slides-plan` (user-approved; **not pushed**, so PR #182 and its CI are still on `02390bd`) | 20 files (+1863 / −55): the Slice 4a client files and tests, `slideDeckSchema.js` + `slidesClientDrift.test.js`, and this README; the review and browser-test fixes are in the same commit. Left out on purpose: `README.md`, `README-RAJEEV.md`, `brag-output-2026-11-12-sarastech/`, `client/tsconfig.tsbuildinfo` and the Coach requested-language work (P5). `App.tsx` and `index.css` diffs were checked to hold only slides changes before staging. Gates not re-run after the commit (no code changed since the client gate above; last server gate: Slice 4a row, 3012 tests). The README status lines saying "uncommitted" were corrected afterwards in the working tree |
| 2026-11-12 | Slice 4b (handoff `2354b5be`), `client/`: `npm run lint` → `npm test` → `npm run build` | Lint pass (0 errors; the 1 pre-existing `useClassroomQueue.ts` warning). Build pass. Tests on local Node v26: **1361 passed**, 57 failed (the same 5 known files); +23 tests: `assistSlide` request shape and 5 rejected replies + error pass-through (7), `replaceSlide` (2), editor assist (9: working state and request, Apply + Undo, Cancel aborts and drops a late reply, Cancel / Escape on the preview, server error as worded, disabled while the deck has problems, R9 note, Ctrl+Z in the dialog, XSS in a suggestion), "Make slides from this" (lesson plan navigates with `?from=`, three other types and flag off show none). One test failure during development found a real issue (two buttons named "Close" in the error state; the header button is now "Dismiss"). `server/` and `mobile/` unchanged, gates not run there |
| 2026-11-12 | Slice 4b browser check (Chrome, Super Admin, local `dev.db`; server `node src/index.js` started and stopped by the agent; client Vite dev). The saved deck "Copy of Copy of Slides: Photosynthesis (Class 7)" in `/slides/:id/edit` inside a same-origin iframe at 1280 / 820 / 390; inside the iframe `fetch` answered `slides/assist` with a stub (the slide's title + " (simpler)", or a request that waited for Cancel) and blocked any non-GET `/resources` request. **No Gemini call** (server log shows no slides request), **nothing saved** (no write attempted; Save disabled at the end) | Simplify sent the deck as an object for `s_01`; the dialog opened with focus inside and the app inert; Current and Suggested side by side (960px dialog at 1280, two 351px columns at 820), stacked at 390 (dialog 351px, no overflow); Tab cycled Dismiss → Cancel → Apply and back; Ctrl+Z in the dialog did not undo; Apply replaced the slide, enabled Save and returned focus to Simplify; Undo restored it (Save disabled again); Regenerate showed "Rewriting slide 1…" and Cancel aborted the request's signal; Cancel/Apply 44px high. Not checked in the browser: "Make slides from this" (unit-tested), the error state, a diagram slide's R9 note (unit-tested), a real touch device, a live assist call |
| 2026-11-13 | `/review-change` of the uncommitted Slice 4b diff (AI-assisted, run by the user) | 0 must-fix, 0 should-fix, 3 nits, 2 pre-existing. #1 the preview's arrival wasn't announced to screen readers (only the working state had `role="status"`); #2 the note didn't say a Cancel still spends the daily unit (the server never refunds a Cancel, `resources.js` `openSlidesRequest`); #3 no test for aborting on unmount. Pre-existing: the Workspace AI preview (`ResourceWorkspace.tsx:668`) has no focus trap; the 64kb `/api/resources` body limit is in bytes while the deck cap (50000) counts characters, so a very full Devanagari deck might hit 413 on Save and now on assist (reproduced the same day, next rows and P6 B9) |
| 2026-11-13 | Slice 4b review nits #1–#3 (handoff `079a02d8`), `client/`: `npm run lint` → `npm test` → `npm run build` | #1 one `role="status"` line for working and preview, whose text changes to "Suggestion ready." (focus stays put); #2 the note now ends "…, even if you cancel."; #3 a test unmounts the editor during a request and checks the signal is aborted, which **fails with the unmount-abort effect removed**. Lint pass (pre-existing warning only), build pass, tests on Node v26: **1362 passed**, 57 failed (the same 5 known files); +1 test, and the preview test now also checks the status text and that focus isn't on Apply. Not checked with a real screen reader |
| 2026-11-13 | **64kb body-limit probe** (investigation only, no code change): a scratchpad script loaded the real app (`src/index.js`) with the test env (throwaway DB) and sent unauthenticated Supertest requests, so nothing reached a route or Gemini | **Confirmed, pre-existing (Save) and now also assist.** The deck cap counts UTF-16 characters (`slideDeckSchema.js:177`, `JSON.stringify(deck).length > 50000`), the `/api/resources` body limit counts bytes (`index.js:396`, 64kb), and Devanagari is 3 bytes per character in UTF-8. A schema-valid Hindi deck with every field full: 16 slides = 35,623 characters → 90,379-byte assist body / 90,942-byte Save body; the first one over 64kb is **12 slides** (26,523 characters → 67,239 bytes). Both answered **500 "Something went wrong. Please try again."**, not 413: body-parser's `entity.too.large` error isn't a `SyntaxError`, so the global error handler (`index.js:1034-1047`) turns it into a 500 and logs "Unhandled request error". A typical 10-slide Hindi deck (~7,200 characters, ~17kb) passed the parser (reached auth, 401). Generated decks are far below the limit (the prompt asks for shorter fields); a teacher would hit it only by filling most fields of a long deck. Tracked as P6 B9 |
| 2026-11-13 | B9 fix (handoff `003e8520`, user decision "byte cap + 413"): `server/` `npx prisma generate` → `npm run lint` → `npm test`; `client/` `npm run lint` → `npm test` → `npm run build`; probe re-run | `server/`: generate pass, lint pass, **tests pass: 114 files, 3019 tests** (+7: new `test/bodyLimit.test.js` ×4 — > 64kb on `slides/assist` with CORS header, a 25,000-character Devanagari Save body, > 16kb on `/api/auth/login`, all **413** with the exact message, and a 40kb body still reaching the route (401); `slideDeckSchema.test.js` ×2 net; drift ×1). The new 413 tests **fail with the handler branch removed (500)**. One existing assertion changed **by decision**: "a maximal 16-slide Hindi deck stays within the stored size" (valid) → it is now rejected by the byte cap (it could never be saved: 90kb body). `client/`: lint pass (pre-existing warning only), build pass, tests on Node v26 **1363 passed**, 57 failed (the same 5 known files); +1 test (Hindi deck under 50000 characters but over 60000 bytes flagged; 8 full Hindi slides fine). Probe after the fix: the max Hindi deck now fails schema validation, and the 90kb / 67kb bodies answer **413** "This is too large to send…", logged as `Request body too large` with method, path, limit and length only. `server/src/index.js` also holds the uncommitted Coach requested-language changes; only the error-handler hunk is B9's |
| 2026-11-13 | `/review-change` of the uncommitted B9 fix (AI-assisted, run by the user) | 0 must-fix, 0 should-fix, 1 nit, 2 pre-existing. #1 a deck saved before the fix that is now over 60000 bytes gets the generic invalid-deck message on Duplicate (`readSlideDeck` returns null and loses the "too large" reason); viewing and title-only PATCH still work, and the editor shows "The deck is too large to save.". Pre-existing: `MAX_CONTENT` / `MAX_STRUCTURED` also count characters; `cors.test.js` logs "Unhandled request error" from its CORS-rejection case. The user chose to commit and push part 1 and keep #1 and the other-types gap as **B9 part 2, still to fix** (P6) |
| 2026-11-13 | Slice 5a (handoff `70a95e16`), `client/`: `npm run lint` → `npm test` → `npm run build` | Lint pass (0 errors; the 1 pre-existing `useClassroomQueue.ts` warning). Tests on local Node v26: **1423 passed**, 57 failed (the same 5 known files, all `localStorage` `getItem` `TypeError`s); +60 tests: `presentControls` 37 (keys, modifiers, reveal step, jump, black screen, grid, Esc order, gestures), `PresentMode` 22 (fullscreen asked on the overlay, missing or refused fullscreen, browser-Esc exit via `fullscreenchange`, wake lock request / re-request / release / refusal, keys, reveal, `B`, `G` + thumbnail, jump, Esc order, Enter on a focused control, tap zones, swipe, two-finger tap, teacher view, mirror hint once, with throwing and with missing storage, XSS in slide text, notes and answers on the stage and in the teacher view), `ResourceView` 1 (Present opens the presenter; Esc closes it with focus back on Present) plus a Present assertion in two existing tests (none for an unreadable deck; none with the flag off). The first run of the mirror-hint test failed because local Node 26 has no `window.localStorage` (so "remembered" can't be observed there); the test now uses its own in-memory store, and the code's fallback is covered by two separate tests. Build pass; `PresentMode` is its own lazy chunk. **Not run:** a mutation check of the XSS test (temporarily un-escaping the notes was blocked by the agent's permission classifier, so the file was never changed); client tests on Node 20 (CI will run them); server and mobile gates (untouched); any browser or device check (fullscreen, wake lock, touch, iPhone fallback, teacher view on a real phone, R14 / R17) |
| 2026-11-13 | `/review-change` of the uncommitted Slice 5a diff (AI-assisted, run by the user) | 0 must-fix, 2 should-fix, 3 nits, 0 new pre-existing. #1 the control bar never hid once a button had focus (Chrome focuses a clicked button), so one mouse click pinned it over the slides and it caught Enter / Space; #2 a mouse press released over the control bar (a sibling of the stage) left the gesture open, so the next tap was read as a long press (grid) or a swipe, and a pointer lost without an up made the next tap a two-finger tap (black screen). Nits: #3 fullscreen is asked once only (a slow first chunk load can outlast the click's activation); #4 a black screen persists invisibly into the teacher view; #5 the letterbox height ignores the safe-area insets |
| 2026-11-13 | Review fixes #1–#2 (handoff `ff258002`), `client/`: `npm run lint` → `npm test` → `npm run build` | +5 tests in `PresentMode.test.tsx`: a mouse click on Next keeps focus on the presenter, the bar hides after 3s and PageDown still works; a keyboard-focused control keeps the bar visible; a press released over the bar then a tap = one slide forward, no grid; a lost pointer then a tap = one slide forward, no black screen; `setPointerCapture` called with the pointer id. **The four fix tests were run before the fix and failed for the intended reason** (focus on the button; grid opened; no slide change; capture not requested); the keyboard-focus test passed before and after (behaviour kept). The first test hung under plain fake timers (user-event waits on real ticks), so it uses `shouldAdvanceTime`; no assertion changed. Lint pass (pre-existing warning only); tests on Node v26: **1428 passed**, 57 failed (the same 5 known files, all `localStorage` `getItem` errors); build pass. Not checked: real Chrome / Android focus-on-click and pointer capture (manual QA); nits #3–#5 not changed |
| 2026-11-13 | `/review-change` of review fixes #1–#2 (AI-assisted, run by the user) | 0 must-fix, 0 should-fix, 1 nit (a gesture can still go stale when the stage unmounts mid-touch, e.g. on rotation to the teacher view) |
| 2026-11-13 | **Manual browser test of Slice 5a** (Chrome on desktop 1280px, Super Admin, local `dev.db`; the user's running Vite dev server on 5173, API `node src/index.js` started and stopped by the agent; saved deck "Copy of Copy of Slides: Photosynthesis (Class 7)", 6 slides with one question slide). Phone / tablet sizes in a same-origin iframe inside the tab (the window doesn't resize); touch via synthetic `PointerEvent`s there. Page-level instrumentation only (wake-lock and `requestFullscreen` loggers). **No Gemini call, no write** (server log has no write request) | **26 checks: 20 PASS, 2 FAIL, 4 NOT TESTED** (totals corrected by review nit #2, handoff `b4716676`; first recorded as 19 / 2 / 5, which counted #8 twice). PASS: open from a saved deck (focus in, page inert); keys (→ ↓ PageDown Space Enter ← PageUp Home End, ends clamp); question reveal step and kept answer; jump `5`↵ and ignored `9`↵; `B` black and any key back; grid (`G`, focus on current, click and Tab+Enter jump, closes); #8 Esc closes the grid first, then exits (PASS with the harness's keys; a physical Esc in fullscreen is not tested, P5a-6); bar shows on mouse move, hides after 3s, buttons ≥ 44px; **review fix #1 confirmed** (mouse click on Next leaves focus on the presenter, bar hides, PageDown works); Tab keeps the bar, Enter on Previous goes back, Shift+Tab wraps; mouse tap zones and mouse swipe; **review fix #2 confirmed** (press released over the visible bar does nothing, next click moves one slide); fullscreen 4 of 6 opens (first 2 not entered, cause not found; overlay fallback worked); leaving fullscreen exits; Exit returns focus to Present; wake lock taken and released; teacher view at 390×844 (notes, question + answer, big Previous/Next); rotation keeps the slide and keeps the projected answer hidden; touch taps, swipes, two-finger black (simulated); tablet 820×1180 / 1180×820; grid at 844×390 (3 columns, scrolls). **FAIL #20:** finger down → rotate to portrait → lift → rotate back: taps and swipes dead (keys and buttons work; Exit + Present recovers but restarts at slide 1). **FAIL #23:** deck page action row overflows at 390px (Delete off-screen, Duplicate cut) and 360px; caused by Slice 5a's Present (row 383px, was 271px). NOT TESTED (4): Present for an unsaved deck (not offered, D24); mirror hint (`pointer: coarse` never matches on desktop; unit-tested); real long-press; real Android / iPhone / projector. Cosmetic: slide faintly visible behind the grid (P5a-7) |
| 2026-11-13 | Manual-test fixes + nits P5a-3 to P5a-5 (handoff `6b89a96c`), `client/`: targeted tests → `npm run lint` → `npm test` → `npm run build`, then a browser re-measure | +4 tests in `PresentMode.test.tsx` (a `matchMedia` mock that fires `change` like a rotation): finger down on slide 3 → teacher view → lift there → landscape → a tap goes to slide 4 and a swipe back to 3 (slide never reset); black screen cleared across the views and the first key moves on; a refused fullscreen request shows "Enter fullscreen", whose click asks again and which hides once fullscreen; no such control without element fullscreen. **Three of the four failed before the fix for the intended reason** (rotation test stuck on slide 3 instead of 4; black screen still on; no "Enter fullscreen"); the no-control case passed before and after. Targeted: **84 passed**. Lint pass (pre-existing warning only); tests on Node v26: **1432 passed**, 57 failed (the same 5 known files, all `localStorage` `getItem`); build pass. **Browser re-measure** (same harness, no Gemini, no writes): deck page horizontal overflow **0** at 360 / 390 / 480 / 640px, the action row wraps (Present + Edit, then Duplicate + Delete), all four buttons inside the viewport and hit-testing as clickable; > 640px the row doesn't wrap (unchanged); 820px still shows the pre-existing 22px top-bar overflow. Desktop letterbox unchanged (985×554 in a 1000×560 frame). "Enter fullscreen" appeared after a refused first request, and a real click on it called `requestFullscreen` on the overlay with user activation; Chrome answered "not granted", and so did a plain page-level probe from a real click at that point, so this Chrome session was refusing fullscreen altogether (it had granted it earlier): successful re-entry via the control is **not shown live**. No jsdom test is possible for the overflow or the safe-area change (no layout; no CSS tests in the repo). Not checked: notch safe areas, real Android rotation, physical Esc |
| 2026-11-13 | `/review-change` of handoff `6b89a96c` (AI-assisted, run by the user) | 0 must-fix, 0 should-fix, 4 nits: #1 the P5a-5 safe-area fix has no effect without `viewport-fit=cover` (its premise was wrong); #2 the manual-test totals counted #8 twice; #3 Present / Edit 38px and Delete 40px tall on phones (< 44px); #4 "Enter fullscreen" flashed while the first request was pending |
| 2026-11-13 | Review nits #1–#4 (handoff `b4716676`), `client/`: targeted tests → `npm run lint` → `npm test` → `npm run build`, then a browser re-measure | #1 and #2: README and CSS-comment corrections only. #3: at ≤ 640px the deck action buttons get `min-height` / `min-width` 44px. #4: `useFullscreen` tracks `refused` (set only by a rejected or thrown request, cleared on entering fullscreen); the control needs `refused && !isFullscreen`. +2 tests: no control while the first request is pending nor after it succeeds (**failed before the fix**: the control was shown while pending); a refused retry keeps the control (passed before and after). Targeted: **86 passed**. Lint pass (pre-existing warning only); tests on Node v26: **1434 passed**, 57 failed (the same 5 known files, all `localStorage` `getItem`); build pass. **Browser re-measure** (same harness, no Gemini, no writes): at 360 / 390 / 640px all four buttons ≥ 44 × 44px (Present 103×44, Edit 79×44, Duplicate 136×45, Delete 44×44), 0 horizontal overflow, all inside the viewport and hit-testing as clickable; at 820 / 1100px unchanged (38 / 40px; 820px still has the pre-existing 22px top-bar overflow). Not checked: live fullscreen retry (Chrome refused all fullscreen at the previous run); real devices |
| 2026-11-13 | `/review-change` of handoff `b4716676` (AI-assisted, run by the user), then its nit #1 (handoff `f18d365f`) | Review: 0 must-fix, 0 should-fix, 1 nit (the README stated the safe-area conclusion as fact; it rests on the spec and browser documentation, not a device). Fix: wording only, in the P2 "Manual-test fixes" row, the P6 P5a-5 row and the `.present-slide` CSS comment. `client/`: `npm run lint` pass (0 errors; the pre-existing `useClassroomQueue.ts` warning), `npm run build` pass; `npm test` not re-run (comment and docs only; last full run 1434 passed / 57 known Node 26 failures) |
| 2026-11-13 | **Manual browser retest of the final Slice 5a code** (same setup as the first manual test: Chrome desktop, the user's Vite dev server, API `node src/index.js` started and stopped by the agent, the same saved deck; phone / tablet sizes in a same-origin iframe with synthetic touch). Served code checked to contain every fix. **No Gemini call, no write** | **All retested checks PASS.** Chrome refused **all** fullscreen this run ("not granted" even for a plain page-level probe from a real click), so the presenter ran in the overlay fallback, which let the refused path be tested for real: "Enter fullscreen" appeared after the real refusal, a real click on it called `requestFullscreen` with user activation, was refused again, and the control stayed (slide unchanged, focus kept). Keys (→ PageDown Space Enter ↓ ← End Home PageUp), question reveal + kept answer, jump `5`↵ / ignored `9`↵, `B` + any key, grid (`G`, focus on current, Tab+Enter, Esc closes the grid first), Exit (focus back to Present, page not inert, wake lock released). **Manual-test fixes confirmed:** deck page at 360 / 390 / 640px: 0 overflow, all four buttons ≥ 44 × 44px and clickable (820px unchanged, pre-existing 22px top bar); **rotation mid-touch (simulated): slide kept on 3/6, taps and swipes work immediately after returning to landscape**; two-finger tap still blacks; black screen cleared by the switch to the teacher view and the first key moves on; teacher view on the question slide (prompt, 4 options, answer, 44–64px buttons, no "Enter fullscreen"); grid at 844×390 (3 columns); tablet 820×1180 / 1180×820. **Observations (not defects of 5a's fixes):** (a) a click that landed outside the page (on Chrome's own UI, below a viewport that had shrunk to 609px) left focus on `<body>`, and presenter keys then did nothing until the slide was clicked (clicking it restores focus; a click on the page scrollbar keeps focus) — likely a harness artefact, but a document-level key listener while presenting would make the clicker robust to it (P5a-8); (b) in the non-fullscreen fallback the page's scrollbar stays visible at the right edge and can scroll the page behind the overlay (cosmetic, P5a-9). NOT TESTED: fullscreen success (refused all run), real devices, physical Esc |
| 2026-11-13 | Slice 5b (handoff `f7c64620`), `client/`: targeted tests → `npm run lint` → `npm test` → `npm run build`; then `dist/sw.js` inspected | Targeted: `slidesOfflineCache` 7/7, `auth.logout` 2/2, `DeckPrintView` 3/3, `ResourceView` 25/25 (11 new), `ResourceView.slidesFlagOff` 3/3 (1 new). Lint pass (0 errors; the 1 pre-existing `useClassroomQueue.ts` warning; a new export warning in `DeckPrintView` was fixed). `npm test` (local Node v26.13.0): **1495 passed, 57 failed**, all `localStorage` `TypeError`s in the same 5 untouched files (`apiSession` 22, `ContentPage` 15, `AnnouncementBar` 9, `HomePage` 8, `usePreferences` 3): the known Node 26 issue, no new failure. Build pass (`tsc -b` exit 0, `vite build`, prerender). Built `sw.js`: 19 `.woff2` precached (all 19 in `dist/assets`), `/api/` still `NetworkOnly`. Server and mobile untouched, so their gates were not run. **NOT TESTED: real IndexedDB in a browser, a real print preview / saved PDF, devices** (D24d: by hand) |
| 2026-11-13 | `/review-change` of the uncommitted Slice 5b diff (AI-assisted, run by the user) | 0 must-fix, 1 should-fix (#1 copies not cleared when the server ends the session), 3 nits (#2 `wasm` dropped from the glob, #3 print sheet / hint kept across in-app navigation, #4 a late connection after `blocked` never closed), 1 pre-existing (the tracked compiled `vite.config.js` shadows `vite.config.ts`) |
| 2026-11-13 | Review fixes #1–#4 (handoff `b719fc46`), `client/`: targeted tests → `npm run lint` → `npm test` → `npm run build`; `dist/sw.js` inspected | Targeted: 49/49 (`slidesOfflineCache` 10, `auth.logout` 7, `ResourceView` 26, `ResourceView.slidesFlagOff` 3, `DeckPrintView` 3); new: clear deletes the DB without opening it, clear resolves on error / blocked / throw, blocked-then-success closes the connection, the session-ended event and a `/auth/me` 401 clear the copies, an `'unavailable'` resync and a 0 / 500 from `/auth/me` keep the teacher signed in and the copies kept, Duplicate drops the print sheet and hint. Lint pass (0 errors; the 1 pre-existing warning). `npm test` (Node v26.13.0): **1504 passed, 57 failed**, the same `localStorage` `TypeError`s in the same 5 untouched files. Build pass (exit 0). `sw.js`: 19 woff2 precached, `/api/` `NetworkOnly`. The build's `tsbuildinfo` rewrites were reverted. NOT TESTED: real IndexedDB (delete on logout / session end), print preview (S5b-1) |
| 2026-11-13 | `/review-change` of the review fixes (AI-assisted, run by the user), then its nit #1 (handoff `c68fe957`) | Review: 0 must-fix, 0 should-fix, 1 nit (two README lines described clearing incompletely), 1 pre-existing (the `vite.config.js` / `.ts` duplication). Nit #1: README wording only; no code, no gate needed |
| 2026-11-13 | **Manual browser check S5b-1** (Chrome desktop; the user's running Vite dev server on 5173; the API run directly (`node src/index.js`, no migrations, no watch) against a **throwaway SQLite DB in the agent's scratchpad**: migrations applied there only, env forced from `.env.example` names plus fake values (email / push keys blanked), so the real `dev.db` and `server/.env` were never read or changed; a fake active teacher and 3 fake decks (dark_blue with a line `graph_chart` + question + maths; classic_cream; high_contrast) seeded by script; all removed afterwards). First attempt against the developer's own API setup was abandoned: `/api/auth/refresh` answered 500, Prisma `P2021` "table `main.Session` does not exist" (environment: the DB the API opened is behind on migrations; not investigated further, since that needs the real DB / `.env`) | **1a signed-out load creates no DB: PASS** (`/auth/refresh` 401 → session-ended event; a spy saw `deleteDatabase('sarastech-slides')` and no `open`; `indexedDB.databases()` `[]` before and after). **Copy written: PASS** (opening a deck created `sarastech-slides` v1 with key `<teacherId>:<deckId>`; Present / Save as PDF / Edit / Duplicate / Delete shown). **1b logout deletes the DB: PASS** (Sign out → `/auth/logout` 200 → `databases()` `[]`). **1b server-ended session deletes the DB: PASS** (2 copies stored; the teacher's sessions deleted in the throwaway DB; reload → `/auth/refresh` 401 → signed out, `databases()` `[]`). **2 Print: FAIL (layout defect S5b-2, P6).** With `window.print` stubbed (the native dialog never opened): one print call 1672 ms after the click; at that moment `body.slides-printing`, one page per slide, no diagram placeholder, the line chart fully drawn (dash 352.97px of 353px), slide `#fff` / text `#111`, frame 1046px (277mm), answer shown, WhatsApp hint shown. The page's real print DOM and CSS, rendered to PDF by headless Chrome's print engine: A4 **landscape** (841.92 × 594.96 pt), one slide per page (4 / 3 / 3 pages), print-safe colours in all three themes, chart and answer box visible — **but the title slide's subtitle is missing in every theme, and the frame border breaks about 104mm down** (S5b-2). NOT TESTED: the native Chrome print dialog itself, a real saved PDF from the dialog, a lesson-plan print still being A4 portrait, the offline fallback (network off → offline copy), devices |
| 2026-11-13 | S5b-2 print fix (handoff `612d87ae`), `client/`: targeted tests → `npm run lint` → `npm test` → `npm run build`; then the print regression in Chrome (same throwaway-DB method as S5b-1: scratch DB only, env from `.env.example` names + fake values, fake teacher, fake decks per theme + one fake lesson plan; all removed afterwards except the evidence PDFs) | Targeted: all `components/slides` tests + `ResourceView` + `ResourceView.slidesFlagOff` + `LibraryPage` pass (new: `SlideView` scale test, `DeckPrintView` × 3 themes, `slidesPrintCss` × 2). Two in-scope corrections while gating: the CSS test first used `node:fs` (no Node types in the client typecheck → build error) and then `?raw` (Vitest stubs CSS imports to `""`); it now loads `node:fs` through a dynamic import and reads `src/index.css` from the working directory, with a length guard, and is named `.test.tsx` because the Vitest include list only collects `*.test.tsx` under `components/`. Lint pass (0 errors; the 1 pre-existing warning). `npm test` (Node v26.13.0): **1510 passed, 57 failed**, the same `localStorage` `TypeError`s in the same 5 untouched files. Build pass (exit 0); `tsbuildinfo` rewrites reverted. **Print regression PASS, all three themes** (`window.print` stubbed; the page's real print DOM + CSS rendered to PDF by headless Chrome): dark_blue 4 pages, classic_cream 3, high_contrast 3, all A4 landscape (841.92 × 594.96 pt); title **and subtitle** present, frame border unbroken, 5 bullets, options and answer box visible, dark_blue's line chart fully drawn (dash 352.97 of 353px at print time), dark text on white. **On screen unchanged:** the viewer slide still `transform: scale(0.3755)` with `zoom: 1`; the offscreen print sheet keeps its transform on screen (the rule applies on paper only). **Lesson-plan print still A4 portrait: PASS** (594.96 × 841.92 pt, 1 page). NOT TESTED: the native Chrome print dialog, the offline fallback with the network off, devices |
| 2026-12-17 | PDF upload errors (sarastech_task #21; handoffs `HANDOFF-2026-12-17-001` and `-002`): the pages route checks each PDF before the budgets, and `SOURCE_UNREADABLE` wording depends on whether photos or PDFs were sent. `server/`: `npx prisma generate` → `npm run lint` → `npm test` | Pass / pass / **pass: 122 files, 3261 tests** (local Node 24). The three PDF test files also pass on Node 18.20.8, which production uses (132 tests). Not run: a live deck from a PDF; Node 20 (CI) |

- **Manual testing:** none. The route was exercised only through Supertest with Gemini's fetch mocked.
- **Unverified (Slice 2):** live behaviour of the lesson-plan, pages and assist prompts; whether the model sets
  `diagramIntent` sensibly; tokens and latency with page images and with 2 diagram calls; whether 10240 tokens is
  enough for a deck from pages (§10.1 item 8 still open). Partly measured 2026-11-12: a 1-page, 6-slide pages deck
  succeeded at 9985 of 10240 output tokens (F2 in P6); 10-slide and 3-page decks are still unmeasured.
- **Unverified:** live Gemini behaviour of the real Slice 1 prompt (count accuracy, layout compliance,
  tokens, latency); per-key availability of 2.5-flash; whether thinking counts toward `maxOutputTokens`
  on 2.5-flash; proxy timeout for a ~30–90 s request; client results on Node 20; all device behaviour (§16).

### P4. Remaining work and next steps

1. `[x]` Slice 1 analysis and implementation (handoff `dd913171`, consumed).
2. `[~]` Slice 1: implemented, gated, reviewed and committed to PR #182 with the plan; awaiting CI (incl. client
   tests on Node 20). PR #182 is not merged until all five slices are done (D16).
3. `[!]` Before enabling the flag: per-key 2.5-flash probe (**still pending**; F1: only 1 of 7 keys served it on
   2026-11-12) and thinking-vs-cap check (§14 Phase 0; see F2); ship a mobile build with the unknown-type fallback.
   The live smoke test of the Slice 1 prompt is **done** (2026-11-12, topic deck 200 in 19.5 s, 6 slides; P3).
4. `[x]` Slice 2: implemented, reviewed, fixed, gated, committed (`fcd0094`) and pushed; CI green.
5. `[x]` D18 confirmed by the user on 2026-11-12: each assist spends one slides-budget unit; the editor says so.
6. `[~]` Slice 3: implemented, gated, reviewed, browser-tested and committed (`a6166c7`, then fixes in `80c404b`),
   pushed; CI green. Live re-test of key rotation and textbook-page decks passed 2026-11-12 (P3).
7. `[~]` Slice 4a: implemented, gated, reviewed and browser-tested; review fixes and browser-test fixes #1–#3 applied,
   B4 resolved (P2, P3); committed (`7c3f701`) and pushed (user-approved) together with the docs commit
   `docs(slides): record Slice 4a commit`; check PR #182's CI on that push.
8. `[~]` Slice 4b: implemented, gated, browser-checked with a stubbed assist call, reviewed, nits fixed (P2, P3);
   committed `d5e862b` and pushed. B9 part 1 (byte cap + 413) reviewed, committed and pushed;
   **B9 part 2 still to fix** (P6).
9. `[~]` Slice 5 split into 5a and 5b (D24). **5a (presenter):** implemented and client-gated (handoff `70a95e16`,
   P2, P3); reviewed, should-fix #1–#2 fixed (handoff `ff258002`); browser-tested; the two manual-test bugs and nits
   P5a-3 and P5a-4 fixed, P5a-5 moot (handoff `6b89a96c`; P6); reviewed again (nits only, fixed); browser retest with no
   failures; **committed and pushed** (`feat(slides): add presenter mode (Slice 5a)`, user-approved). **Still open:** the
   real-device check (Android rotation and touch, physical Esc in fullscreen, fullscreen actually entering, notch safe
   areas) has **not** been done, and P5a-6 to P5a-9 are deferred (P6). **5b
   (offline copy + PDF):** implemented and client-gated (handoff `f7c64620`, P2, P3), uncommitted; reviewed, and review
   fixes #1–#4 applied and gated (handoff `b719fc46`). Fixes reviewed (0 must / 0 should). Browser check S5b-1 run
   2026-11-13: offline-copy deletion PASS, print FAIL (S5b-2, P6). S5b-2 fixed (handoff `612d87ae`) and the print check
   re-run: PASS in all three themes. **Next:** `/review-change` of the S5b-2 fix, then commit Slice 5b with approval. B5 / B7 / B8 were kept out
   of 5b (user, 2026-11-13) and stay in P6.

**Exact next action:** the browser-test fixes, decisions A–C and the review fixes (D20–D23) are committed (`80c404b`)
and pushed, and CI is green. The live re-test of key rotation (D21) and of textbook-page decks **passed on
2026-11-12** (P3), after setting `SLIDES_GEMINI_ENDPOINT` to gemini-2.5-flash in the local `.env`; F1–F3 (P6) were found.
Slice 4a (editor core) is implemented, gated, reviewed and browser-tested, with both rounds of fixes applied (B4
resolved), and committed as `7c3f701` (`feat(slides): add structured slide editor (Slice 4a)`); it is pushed together
with the docs commit that records it (`a968140`). Slice 4b (handoff `2354b5be`) is committed as `d5e862b` and
pushed; B9 part 1 (handoff `003e8520`) is reviewed, committed and pushed. **Still to fix: B9 part 2** (P6), with a
fresh `/analyze-change`. Then Slice 5.
Then Slice 5 with a fresh `/analyze-change`. PR #182 stays open until all five slices are done (D16).

### P5. New chat handoff

- **Implemented (committed on `docs/teaching-slides-plan`, PR #182 into `main`, open):** Slice 1, the server foundation.
  See P2 for files and behaviour, P3 for the real gate and review results, P6 for deferred items.
- **Committed and pushed:** Slice 1 `1380630`, Slice 2 `fcd0094` (server: lesson-plan source,
  `generate-slides-from-source`, diagram pass, `slides/assist`). PR #182 CI green on `fcd0094`.
- **Committed and pushed:** Slice 3 (client) `a6166c7`: `lib/slides.ts`, `SlideView`, `DeckViewer`, `/slides/new`, Generator
  switch, Library filter + thumbnails, deck viewer + Duplicate in `ResourceView` (see P2's Slice 3 table). Browser-test
  fixes, D20–D23 and review fixes #1–#6: `80c404b`. PR #182 CI green on `80c404b`.
- **Live re-test (2026-11-12):** key rotation and a textbook-page deck passed (P3). Local `server/.env` now sets
  `SLIDES_GEMINI_ENDPOINT` = gemini-2.5-flash (the app's `GEMINI_ENDPOINT` is gemini-3.6-flash, which hung for slides).
  PR #182 stays open until Slices 1–5 are all done (D16); every slice goes on `docs/teaching-slides-plan`.
- **Slice 4a (committed `7c3f701`, pushed with the docs commit that records it):** `lib/slideEditor.ts` (reducer, `validateDeck`, `toSaveDeck`), `SlideEditor`,
  `SlideEditorPage` (`/slides/:id/edit`), editor on `/slides/new`, Edit entry, R4, R16 (P2 Slice 4a table). Review fixes
  #1–#3 applied (P3); #1 keeps the editor mounted but hidden while generating, which resolves B4. Browser-test fixes
  #1–#3 applied (P3). Open polish from the browser test: B5, B7, B8 (P6).
- **Slice 4b (committed `d5e862b` and pushed; handoff `2354b5be`):** `assistSlide` in `lib/slides.ts`, `replaceSlide` in the reducer, the
  "AI help" group in `SlideEditor`, the new `SlideAssistDialog` (preview → Apply / Cancel, R9 note), and "Make slides
  from this" on lesson plans in `ResourceView` (P2 Slice 4b table). D18 kept (user, 2026-11-12). B9 part 1 on top
  (committed and pushed; **part 2 still to fix**, P6): `MAX_DECK_BYTES` 60000 in the deck schema and `validateDeck`, and 413 for oversized JSON bodies. A saved deck is still
  edited with PATCH sending the **full** `structured` (title-only PATCH is the only other allowed edit).
- **Slice 5 starts from:** `DeckViewer` / `SlideView` (Present mode, teacher view, wake lock), the saved deck in
  `ResourceView`, and P6 R14, R17, B5, B7, B8 for the manual QA.
- **Slice 5a (committed and pushed as `feat(slides): add presenter mode (Slice 5a)`; handoffs `70a95e16`, `ff258002`,
  `6b89a96c`, `b4716676`, `f18d365f`):** `lib/presentControls.ts`, `components/slides/PresentMode.tsx`, Present in
  `ResourceView` (P2 Slice 5a table). Reviewed; browser-tested (P3, 26 checks) and retested with no failures; manual-test
  bugs and nits P5a-3 and P5a-4 fixed, P5a-5 moot (P6). **Unverified:** real devices and a successful fullscreen entry.
  Deferred: P5a-6 (physical Esc in fullscreen), P5a-7 (grid backdrop), P5a-8 (keys need focus in the presenter),
  P5a-9 (page scrollbar behind the overlay).
- **Slice 5b (implemented and client-gated, uncommitted; handoff `f7c64620`):** `lib/slidesOfflineCache.ts`,
  `components/slides/DeckPrintView.tsx`, the offline copy + Save as PDF in `ResourceView`, the cache clear in `logout`,
  woff2 precache in both vite configs (P2 Slice 5b table). Not reviewed; not checked in a real browser (S5b-1, P6).
- **Slice 5b started from** (findings of the Slice 5 analysis, 2026-11-13):
  - CONFIRMED: a cold reload with no network leaves the app signed out (`auth.tsx` `reconcile` → `restoreSession`
    answers `'unavailable'` and `user` stays null; `App.tsx` then serves only the signed-out routes). The IndexedDB copy
    therefore helps only while the in-memory session lives (Wi-Fi drops mid-lesson, moving between pages), not after
    restarting the browser offline.
  - CONFIRMED in the built `client/dist/sw.js`: the service worker precaches the JS chunks but **no `.woff` / `.woff2`
    font**, so KaTeX fonts may be missing offline. §8.6's "A KaTeX font is already bundled" is about the bundle, not
    the offline cache; decide in 5b whether to add fonts to Workbox `globPatterns` (`client/vite.config.ts`).
  - Cache shape (decided in D24): user-scoped keys, written when `ResourceView` loads a readable deck, read when
    `getResource` fails with `ApiError` status 0, removed on Delete or a 404, all cleared in `logout` (G10).
  - PDF: fixed-width `SlideView`s for print (the current scale comes from `ResizeObserver` on screen), the diagrams' lazy
    chunk loaded before `window.print()`, print rules scoped so the two existing `@media print` blocks and
    `ResourceWorkspace`'s print flow are untouched.
- **Slice 3 needed from Slice 2 (done):** the three request shapes in `server/src/actions/schemas/generateSlides.js` (mirror
  them with a drift-guard test), the error codes `SLIDES_DISABLED`, `BUDGET_EXHAUSTED`, `NOT_A_LESSON_PLAN`,
  `EMPTY_LESSON_PLAN`, `PDF_PASSWORD_PROTECTED`, `PDF_DAMAGED`, `PDF_BLANK`, `PDF_UNREADABLE` (textbook pages), `SOURCE_UNREADABLE`, `OUTPUT_TRUNCATED`, `INVALID_AI_RESPONSE`, and `explain_diagram` slides
  carrying `diagram: { type, data }` in the existing Learning Representation view shapes.
- **Remains:** Slices 2–5 (P1), Phase 0 open items (§14), pending decisions (§15).
- **Read first:** this file's §8, §9.7, §14 and §15; then `server/src/lib/slideDeckSchema.js`,
  `server/src/lib/slidesPrompt.js`, the `generate-slides` route and the `slides` guards in
  `server/src/routes/resources.js`, `server/test/resources.slides.test.js`. For Slice 2 also
  `generate-from-source` (attachment chain) and `server/src/learningRepresentation/rendering/renderer.js`.
- **Next step:** see P4.
- Uncommitted files in the working tree that are **not** part of this feature and must be left alone:
  `README.md`, `README-RAJEEV.md`, `brag-output-2026-11-12-sarastech/`, and the Coach "requested language" work
  (`server/src/assistant/requestedLanguage.js` and its test, `server/src/index.js`, `server/src/lib/classroomPlan.js`,
  `server/src/prompts.js`, `server/test/prompts.test.js`, `server/test/responseLanguage.test.js`,
  `client/src/pages/CoachPage.tsx` and its test, `mobile/src/screens/coach/CoachScreen.tsx` and its test).
  `client/tsconfig.tsbuildinfo` was already modified and is rewritten by every client build; it is not part of any
  Teaching Slides commit.

### P6. Deferred improvements

Non-blocking findings from the Slice 1 reviews (AI-assisted, 2026-11-11). None is a security regression.

| # | Item | Why deferred | Recommended resolution | When |
| --- | --- | --- | --- | --- |
| ~~R4~~ | `/library/:id/edit` opened the Markdown workspace for a deck when typed as a URL | — | **Done in Slice 4a:** a deck redirects to `/slides/:id/edit` (flag on) or `/library/:id` (flag off) | Done (`7c3f701`) |
| R5 | ~~The limiter test proves a limiter is mounted, not that it is a separate bucket~~ | — | **Done in Slice 2:** `RateLimit-Remaining` on the slides path is unaffected by `/resources/generate` calls | Done |
| R6 | ~~No automated test for the client-disconnect abort~~ | — | **Done in Slice 2:** a 300 ms client timeout aborts the Gemini fetch signal | Done |
| R8 | Slice 2 R6-style abort is tested only for `generate-slides`; `from-source` and `assist` use the same `openSlidesRequest` helper | Same code path | Add if the helper ever forks | Later |
| R10 | Slice 2 review #3: two simultaneous page uploads can both pass the slides-budget peek; one then gets 429 after spending an attachment unit | Rare; costs one unit | Spend the slides unit first, or accept and document | Later |
| R11 | Slice 2 review #4: the diagram pass can add up to one more 90 s deadline after the main call | Diagram calls are small; not measured | Measure in Phase 0 (live); if needed, a shorter diagram deadline | Phase 0 measurement |
| R12 | Slice 2 review #6: for a pages deck the closing prompt paragraph says "the source" arrives in triple backticks (it arrives as attachments) | Wording only; the page rule is stated in the source block | Drop ", the source" from that sentence for pages | Next prompt change |
| R13 | Slice 3: a Library deck card puts the first-slide thumbnail (block elements, `h1`/`ul`) inside the card's `<button>` | `aria-hidden`, renders correctly in browsers; HTML content model only | Make the card a link-styled container with the thumbnail outside the button | Slice 4 or 5 polish |
| R14 | Slice 3: diagram slides scale the app-sized diagram views with CSS `zoom: 2.2`; Firefox before 126 ignores `zoom` (smaller diagram) and the look is unverified in a browser | Target devices are Chrome-based (§4); no browser check yet | Check visually in the Slice 5 manual QA; replace with a transform wrapper if needed | Slice 5 QA |
| R15 | ~~Slice 3: the Generator's "Teaching Slides" switch has no test~~ **Done** (review fix #3). Still untested: the `/slides/new` route gate in `App.tsx` (no App-level test harness exists; same `SLIDES_ENABLED` constant, and the server gates every slides route) | Building an App test harness is out of proportion | Add when an App routing test harness exists | Later |
| ~~R16~~ | Slice 3 review #4: a title-layout slide rendered an `h1` inside a page that already has one | — | **Done in Slice 4a:** `h2` on a title slide, `h3` elsewhere | Done (`7c3f701`) |
| R17 | Slice 3 review #5: each filmstrip thumbnail of a diagram slide mounts the full diagram view (recharts for `graph_chart`) | ≤ 2 diagram slides per deck | Draw a placeholder for diagrams when `thumbnail` | If low-end phones show lag (Slice 5 QA) |
| ~~B1~~ | **Resolved by D20 (decision A):** one over-limit field rejected the whole deck (4 of 6 live responses) | — | Prompt still asks for 120 characters; the schema accepts 160 (`MAX_BULLET_REQUESTED` / `MAX_BULLET`); a deck that still fails validation is regenerated **once** in the same request and budget unit | Done (`80c404b`); live textbook-page deck passed 2026-11-12 (P3) |
| ~~B2~~ | **Resolved by D21 (decision B):** most calls failed in about 1 s because a 404 (model not available on a key) did not rotate keys, and the status wasn't logged | — | Codes logged (throttled); 404 and 400 `API_KEY_INVALID` rotate; the 404 key is skipped for **that model** for 5 min, doubling to 1 h, reset on success; a key that has the model but is rate-limited is preferred over a free key that lacks it (429 + `retryAt`, not ‘unavailable’); all keys 404 = configuration error, later requests fail with no call until the cooldown lapses; other 400s never rotate | Done (`80c404b`); verified live 2026-11-12 (6 × 404 rotated to the 7th key, P3) |
| ~~B3~~ | **Resolved by D22/D23 (decision C):** failed generations spent the daily budget | — | The slides unit is refunded only when a request ends with no deck/slide **and no model output** (`outputTokens === 0`, no response); validation failures, truncated or malformed answers and unreadable-pages verdicts keep the unit; success keeps it; Cancel and the page route's attachment unit are not refunded | Done (`80c404b`) |
| ~~B4~~ | After a *failed* Regenerate the old deck came back at slide 1 (the viewer was unmounted while generating); with the Slice 4a editor this also dropped unsaved edits (review finding #1) | — | **Done in Slice 4a (review fix #1):** the result section stays mounted and is `hidden` while generating, so a cancelled or failed Regenerate keeps the slide position, the edits and the undo history | Done (`7c3f701`) |
| B5 | The thumbnail strip shows a white native scrollbar on the dark card | Cosmetic | Style the strip's scrollbar | Slice 4/5 polish |
| B7 | Slice 4a browser test #4: on a phone (≤640px) the slide title beside the thumbnail is cut to "1…." | The thumbnail and four buttons leave ~25px; the number is still shown | Put the title on its own line under the thumbnail row, or drop the title there | Slice 5 polish |
| B8 | Slice 4a browser test #5: the editor's Theme select is the browser's default white control on the dark page | Cosmetic | Give it the app's select styling | Slice 5 polish |
| B9 | 64kb probe 2026-11-13 (P3): a schema-valid Devanagari deck of about 12+ fully filled slides exceeded the 64kb `/api/resources` body limit (the 50000 cap counts characters, the limit counts bytes); Save and assist then answered a generic **500** | Part 1 fixed; part 2 is a follow-up | **Part 1 done (user decision 2026-11-13, "byte cap + 413", handoff `003e8520`):** `MAX_DECK_BYTES` = 60000 UTF-8 bytes next to the 50000-character cap, in `slideDeckSchema.js` and the editor's `validateDeck` (pinned by the drift test), so the editor says "The deck is too large to save." before sending; the global error handler answers body-parser's `entity.too.large` with **413** `{ error: 'This is too large to send. Please shorten it and try again.', code: 'PAYLOAD_TOO_LARGE' }` app-wide. Body limits unchanged. A fully filled Hindi deck now fits about 9 slides. **Follow-up (not changed):** other resource types (e.g. a long Hindi lesson plan) have the same character-vs-byte gap under `MAX_CONTENT` / `MAX_STRUCTURED`; they now get the 413 message instead of a 500. **Remaining (open, B9 part 2):** review nit #1 — Duplicate or a direct Save of a deck saved before the fix that is now over 60000 bytes gets the generic `INVALID_DECK_MESSAGE` (`readSlideDeck` in `resources.js` drops the Zod "The deck is too large." reason) instead of a clear "too large"; and the same character-vs-byte gap for other resource types | **Still to fix:** part 2 (part 1 committed and pushed with "fix(slides): cap deck size in bytes and answer oversized bodies with 413 (B9)") |
| B6 | **Environment, not code:** the repo is in OneDrive; its sync touches files (including `node_modules`), so `node --watch` restarts the API and Vite reloads the page, killing 30–50 s slides requests (seen live: a "Network error" and a wiped form) | Local setup | For manual testing run `node src/index.js` (no `--watch`) and `vite preview`, or move the repo out of OneDrive / pause sync | Before Slice 5 manual QA |
| ~~R9~~ | Regenerate on an `explain_diagram` slide keeps the old diagram, which was grounded on the old text | — | **Done in Slice 4b (user decision 2026-11-12):** the preview warns "The diagram stays as it was. Check it still matches the new text." No extra call. A "Redraw diagram" action stays a later option | Done (uncommitted) |
| F1 | Live test 2026-11-12: only 1 of 7 keys serves gemini-2.5-flash, so every slides request depends on that key's quota; the app's `GEMINI_ENDPOINT` (gemini-3.6-flash) hung for slides | Environment: per-key model access is a Google-account setting | Before enabling the flag: run the per-key probe (§14) and either enable 2.5-flash on more keys or pick a model that answers on most keys; set `SLIDES_GEMINI_ENDPOINT` explicitly in every environment | Before enabling `SLIDES_ENABLED` |
| F2 | Live test 2026-11-12: a 1-page, 6-slide deck used 9985 of the 10240 output-token cap (9071 thinking) | Not failing yet | Measure a 10-slide and a 3-page deck; then raise `SLIDES_LLM_MAX_OUTPUT_TOKENS` (max 16384) or cap thinking | Phase 0 measurement, before the flag |
| F3 | Live test 2026-11-12: a deadline timeout logs `code: 23` and `status: undefined` (the `DOMException`'s numeric code) in `[resources.generateSlides] completed`; the client gets the correct 504 | Telemetry only | Log a string code for timeouts in the slides outcome log; check with `/debug-issue` | Next server change |
| ~~P5a-3~~ | Slice 5a review nit #3: fullscreen was requested only once; a refused request left the browser chrome visible | — | **Done (handoff `6b89a96c`):** an "Enter fullscreen" control while not fullscreen. Chunk preloading not added. The browser test found Chrome sometimes answers "not granted" even to a plain page-level request from a real click (environment, cause unknown), which the control lets the teacher retry | Done (uncommitted) |
| ~~P5a-4~~ | Slice 5a review nit #4: a black screen persisted, undrawn, into the teacher view | — | **Done (handoff `6b89a96c`):** cleared on entering the teacher view | Done (uncommitted) |
| ~~P5a-5~~ | Slice 5a review nit #5: the letterbox height ignored the vertical safe-area insets | — | **Moot (corrected by review nit #1, handoff `b4716676`):** the premise appears wrong (per the CSS spec and browser documentation; not checked on a notched device). Without `viewport-fit=cover` in `client/index.html` the insets should be 0 and the browser keeps content out of the unsafe areas, so the slide should never sit under the home indicator. The subtraction (handoff `6b89a96c`) is kept, harmless, for if the app ever opts in; adding `viewport-fit=cover` would change layout app-wide and is out of scope | Closed; device check open |
| P5a-6 | Manual test #8: a **physical** Esc in Chrome fullscreen may leave fullscreen (and so exit Present mode) even with the grid open, instead of closing the grid first; the test harness's Esc never reaches Chrome's fullscreen handling | Needs a human with a keyboard | Check on a real device; if confirmed, decide whether leaving fullscreen should keep Present mode open in the overlay | Slice 5 device QA |
| P5a-7 | Manual test: the slide behind the grid shows faintly through the 94% black backdrop | Cosmetic | Raise the backdrop to opaque if teachers find it distracting | Later |
| P5a-8 | Manual retest: if focus leaves the presenter (seen only when a click landed outside the page, on browser UI), keys and the clicker stop until the slide is clicked; the key listener is on the overlay | Seen only via the test harness; clicking the slide recovers | Listen for keys on `document` while presenting (still ignoring modified keys) so a lost focus can't silence the clicker | Before the flag, if device QA shows it |
| P5a-9 | Manual retest: in the non-fullscreen fallback the page's scrollbar stays visible at the right edge and can scroll the page behind the overlay | Cosmetic; fullscreen hides it | Lock the page scroll (`overflow: hidden` on `html`) while presenting | Later |
| S5b-1 | Slice 5b: the real IndexedDB and the real print were not exercised (jsdom has neither; D24d says check by hand) | **Mostly done 2026-11-13 (P3):** DB delete on logout / server-ended session and no DB on a signed-out load PASS; print FAIL (S5b-2), then PASS after the S5b-2 fix in all three themes; a lesson-plan print still A4 portrait PASS. Still open: the native print dialog, the offline fallback with the network off, devices | In Chrome (`node src/index.js` + `vite preview`, B6): open a deck → DevTools Application shows `sarastech-slides/decks` `<userId>:<id>`; go offline, navigate in-app to it → offline note + Present; log out → the `sarastech-slides` database is gone (also after a server-ended session, e.g. a revoked session; a signed-out home-page load creates none). Print preview of a deck in each theme with a `graph_chart` diagram: landscape, one slide per page, readable, chart fully drawn (the 1.6s wait), a lesson-plan print still A4 portrait | Before committing 5b |
| ~~S5b-2~~ | **Fixed (handoff `612d87ae`, 2026-11-13; print regression PASS in all three themes, P3).** Print defect found by S5b-1: in the printed / saved PDF the title slide's subtitle is missing (all three themes) and each slide frame's border breaks about 104mm down; other content near the bottom of a slide is at risk too | **Defect: content silently missing from the PDF** | **Root cause (confirmed by experiment):** `SlideView` lays every slide out as a fixed 1920 × 1080 box and only shrinks it visually with `transform: scale(0.545)`. Page fragmentation uses the *layout* size, so Chrome sees a 1080px box on a page with ~718px of printable height (190mm) and splits it. The break line matches (718 canvas px × 0.545 ≈ 104mm). Diagnostic PDFs from the same snapshot: making the print canvas's layout box its printed size (`.slides-print .slide { transform: none; zoom: 0.544792 }`, scratch only) printed the subtitle and an unbroken border; removing the subtitle's `opacity` did not. **Fix:** `SlideView` exposes its measured scale as `--slide-scale`; in the Slice 5b `@media print` block only, `.slides-print .slide { transform: none !important; zoom: var(--slide-scale, 1) }` lays the print canvas out at its printed size. On screen the transform is unchanged | Done (uncommitted) |
| R7 | Include toggles only steer the prompt; e.g. a question slide returned with `questions: false` is still accepted | Prompt compliance was good in Phase 0; strict rejection costs a retry | Reject disabled layouts server-side (as review fix #1 does for `explain_diagram`), or label the toggles best-effort in the UI | Decide in Slice 3 (when the toggles get UI) |

Pre-existing items found during the reviews (not caused by Teaching Slides, not changed by it):

- **`/coach` abort pattern** (`server/src/index.js` ~586-589) uses `req.on('close')`, which fires on every request on Node v26 (measured for a plain Express handler). Whether `/coach` cancels its own Gemini calls is unverified → run `/debug-issue`.
- A teacher's text containing a triple backtick can close the prompt delimiter in the lesson-plan and assessment
  prompts. **Fixed for every slides prompt in Slice 2** (`fence()`); the others are out of scope.
- `/generate-lesson-plan` and `/generate-set` have no rate limiter; RCC-001 in `lessonPlanPrompt.js`; `generate-lesson-plan` logs Zod messages (slides fixed its own copy in review fix #3).

---

## 1. Feature Overview

**Purpose.** Teachers enter a topic (class, subject, language), photograph a few textbook pages,
or pick a saved lesson plan. SarasTech generates a short, classroom-ready slide deck. The teacher
reviews and lightly edits it, then presents it fullscreen inside SarasTech or exports it.

**Vision.** Teaching Slides is **not** "PowerPoint inside SarasTech". It is a lesson-to-slides
generator with:

- a fixed set of **teaching layouts** (objectives, explanation, worked example, question, activity,
  blackboard summary),
- a **structured content editor** (change words, layouts and order, not pixel positions),
- an **excellent presenter** for projectors, TVs, Android smart panels and phones, which keeps
  working when the Wi-Fi drops,
- **PDF** export in the MVP and **PPTX** export in Phase 2.

**Expected value for teachers.**

- Turns tomorrow's chapter into a deck in under a minute, in their own language.
- Gives a matching set from one topic: lesson plan, slides and exit ticket agree with each other.
- Serves teachers with **no projector** too: a portrait "teacher view" on the phone (slide, notes
  and question to ask) and a blackboard-summary slide to copy onto the chalkboard.
- Accurate, grounded diagrams instead of AI pictures that mislabel things.

**Final recommendation (from the investigation).** Build it, narrowly scoped and behind a flag,
**after** a one-week validation of classroom hardware (§10, Phase 0). Continue past the MVP only if
the success metrics in §13 are met.

---

## 2. Problem Statement

1. **Preparing visual teaching material is slow.** Teachers in smart-class schools today copy
   textbook content into PowerPoint or Canva by hand, usually in English, at home, at night.
2. **Generic AI slide tools don't fit Indian classrooms.** They are English-first, not aware of
   NCERT or state-board structure, need steady internet and a laptop, and are paid for export.
   They optimise for design polish, which teachers don't need.
3. **SarasTech already produces the content but not the delivery format.** The Lesson Plan
   pipeline outputs a structured NCERT-format plan, and Snap-to-Lesson reads textbook pages. There
   is no way to *put it on the screen in front of the class*.
4. **Hardware is uneven.** Some schools have ICT labs, projectors or Android interactive flat
   panels (Samagra Shiksha smart classes). Many have none, and the teacher's phone is the only
   device. A feature that assumes a projector will go unused by many target teachers.
   **[Assumption]: the share of each group is unknown and is the first thing to validate (§16).**

---

## 3. Feature Scope

The complete capability set across all phases. §10–§12 split it into MVP, out of scope and roadmap.

| Capability | Phase | Notes |
| --- | --- | --- |
| Generate from topic + class + subject + language | MVP | Mirrors `generate-lesson-plan` |
| Generate from textbook pages (photos or short PDF) | MVP | Reuses Snap-to-Lesson gates and limits (3 files, 10 PDF pages) |
| Generate from a saved Lesson Plan | MVP | Grounded on the plan's Markdown |
| Deck length: Short (6) / Standard (10) | MVP | Fixed choices, not a free number. Long (14) is paused until it passes a re-test (D11) |
| Include toggles: examples, diagrams, questions, activity, blackboard summary, speaker notes | MVP | All on by default |
| 8 fixed slide layouts | MVP | §8.3 |
| Up to 2 grounded diagrams per deck | MVP | Reuses the Learning Representation renderers |
| Question slides with reveal-on-press | MVP | Reuses the structured question model and KaTeX |
| Speaker notes per slide | MVP | |
| Structured editor: text, layout switch, reorder, delete, duplicate, undo | MVP | Desktop/tablet three-pane; phone form list |
| Per-slide AI assist: Simplify, Regenerate (preview → Apply) | MVP | Same pattern as Workspace Assist |
| Fullscreen presenter: keyboard, clicker, swipe/tap, black screen, grid, wake lock | MVP | Browser-native APIs |
| Offline presenting of an opened deck | MVP | IndexedDB copy of the deck |
| Phone portrait teacher view | MVP | For classrooms without a screen |
| PDF export (print pipeline), WhatsApp share of the PDF | MVP | No dependency |
| Save to Library as type `slides`, search and filter | MVP | Existing Resource model |
| PPTX export | Phase 2 | New dependency, lazy-loaded |
| Presenter view on a second window (notes, next slide, timer) | Phase 2 | |
| Slides → Exit Ticket; Coach "Make slides" chip | Phase 2 | |
| Bilingual slides (e.g. Hindi body, English key terms) | Phase 2 | |
| Native mobile: view and teacher view; landscape present if justified | Phase 2 | Orientation dependency needs approval |
| Pen/highlighter annotation (tablets, smart panels) | Phase 3 | |
| Teacher image uploads | Phase 3 | Needs object storage and a migration |
| Classroom Mode "Slides" artifact | Phase 3 | Cost review first |
| Decorative AI images (never labelled diagrams) | Phase 3, optional | |

---

## 4. Device-wise Experience

### 4.0 How each device is used in Indian schools

| | Desktop / laptop | Tablet / smart panel | Phone |
| --- | --- | --- | --- |
| Where it is used | Home or staff room the evening before; school ICT / smart-class lab | Held in class, or the school's Android interactive flat panel running Chrome | Everywhere. For many government-school teachers, the **only** device |
| Main job | Prepare and polish the deck | **Present and teach**, with small fixes | Generate and review on the go; present only by mirroring to a TV/projector |
| Display | Projector over HDMI, in some schools | The panel *is* the display | 5–6.5" screen. The class cannot see it unless mirrored |
| Input | Keyboard, mouse, presentation clicker | Finger, sometimes a stylus | Thumb |

### 4.1 Desktop: complete generation, editing and presentation

**Available:** every generation input, the full structured editor, fullscreen presenter, PDF
(MVP) and PPTX (Phase 2) export, Library save, duplicate, and regenerate a single slide.

**Decision: a layout-based editor, not a freeform canvas (D2).**
- *Reasoning:* teachers change **content**, not pixel positions. A PowerPoint-style canvas
  (drag, resize, rotate, layers, snapping) takes months to build, works poorly on touch, and gives
  teachers worse results (inconsistent fonts, overflowing text). Gamma shows that layout-based
  editing is faster and looks better.
- *Trade-off:* teachers who want custom positioning can export PPTX (Phase 2) and finish in
  PowerPoint, Google Slides or WPS.

**Presentation on desktop:**
- True fullscreen 16:9, letterboxed.
- Keys: `→` / `↓` / `PageDown` / `Space` / `Enter` = next; `←` / `↑` / `PageUp` = previous.
  Presentation clickers send PageUp/PageDown or arrows, so they need no special support.
  `B` = black screen, `G` = slide grid, a number then `Enter` = jump to that slide, `Esc` = exit.
- Slide counter, and a control bar that hides itself.
- Reveal steps: bullets one at a time (optional). On question slides, reveal is on by default:
  the question shows first and the answer appears on the next press.
- Phase 2: presenter view in a second window (notes, next slide, timer).

### 4.2 Tablet: classroom-focused creation and presentation

**Creation: yes. Editing: the same layout-based editor adapted for touch.** Teachers do make small
fixes on a tablet in class. They will not design slides on one.

**Adaptations:** 44px+ touch targets; the filmstrip becomes a horizontal top strip; the properties
panel becomes a bottom sheet (641–900px), and stays three-pane on large landscape tablets and panels.

**Touch interactions in presentation:**

| Gesture | Action |
| --- | --- |
| Swipe left / right | Next / previous slide |
| Tap right third / left third | Next / previous |
| Tap centre | Show or hide controls |
| Long-press | Slide grid |
| Two-finger tap | Black screen |
| Pinch on a diagram | Zoom the diagram |
| Pen/highlighter overlay (Phase 3) | Annotate; cleared on slide change; not saved by default |

**In class:** Library → open → Present. The deck must keep working if Wi-Fi drops mid-lesson
(IndexedDB copy, §8.6), and the screen must stay awake (Wake Lock).

**Decision: tablets and smart panels are served by the web PWA, not the native app (D5).**
- *Reasoning:* the native app is **[Existing]** locked to portrait (`mobile/app.json:7`
  `"orientation": "portrait"`) and, although `supportsTablet: true` (`mobile/app.json:11`), has no
  tablet layouts. The only `useWindowDimensions` use is in `mobile/src/screens/coach/HistorySidebar.tsx`.
  Android smart panels run Chrome, so one PWA code path covers tablets and panels.

### 4.3 Mobile: companion experience

**Decision: available on mobile, as a companion, not the creation studio (D6).**
- *Reasoning:* the phone is many teachers' only device, so leaving it out would exclude them.
  It is also the **best input device** for Snap-to-Lesson (camera). But a phone screen cannot show
  slides to a class, and a 16:9 slide on a 360px-wide screen is only about 200px tall.

**Supported on mobile (web PWA ≤640px):**
- Generate: topic form, or photos of textbook pages.
- View: a vertical list of slide cards.
- Edit **text only**: title, bullets and notes in a form. Delete and reorder slides.
- Present in **landscape** fullscreen, for mirroring to a TV (Miracast/Chromecast) or HDMI
  adapter. Swipe and tap zones, wake lock, a one-time hint: "Mirror your screen to a TV or
  projector".
- **Portrait teacher view:** slide thumbnail, speaker notes in large text, the question to ask,
  and a big Next button. For classrooms with no screen.
- Share the PDF to WhatsApp.

**Excluded from mobile, and why:**

| Excluded | Why |
| --- | --- |
| Layout and theme editing | Too little space; the result can't be judged at that size |
| Diagram editing | Tiny tap targets |
| PPTX download | Few phone users open PPTX; the PDF works in WhatsApp and every viewer |
| Presenter view / dual screen | Phones mirror a single screen |
| Pen annotation | Wait for tablet usage data |
| A freeform or canvas editor | Impractical at 360px |

**Native app (`mobile/`):** not in the MVP. Phase 2 adds read-only viewing and teacher view, plus
"Open on web to present". Native landscape presenting needs `expo-screen-orientation` (a dependency
needing approval) and should wait until web usage proves demand. Per `mobile/AGENTS.md`, read the
Expo 57 versioned docs before any native work.

---

## 5. User Workflows

### 5.1 Topic-based generation (core journey, laptop, the evening before)
1. Generator → **Slides** → Source: *Topic*.
2. Fill in Class 7, Science, Hindi, "Photosynthesis" (prefilled from the profile like the
   Generator), Length: Standard (10), Include: all on.
3. Generate. Skeleton slides show for about 11–30 s (measured in Phase 0, §10.1). Cancel is
   available.
4. The editor opens with the unsaved deck. Nothing is persisted yet (matches every existing
   generator).
5. Fix two bullets, switch one slide to "Explanation + diagram" and accept the generated process
   diagram.
6. **Save to Library**. This creates a `Resource` of type `slides`.
7. (Phase 2) Download PPTX for the school laptop as a backup.

### 5.2 PDF / textbook-page generation (phone)
1. Generator → Slides → Source: *Textbook pages*.
2. Photograph 2–3 NCERT pages, or attach a PDF of up to 10 pages. The picker downscales images
   and validates them on the client (reused).
3. Enter the chapter name → Generate. The server validates the files (magic bytes, page count),
   spends one unit of the daily attachment budget, and generates slides **only from those pages**.
4. If the pages can't be read, the teacher sees "These pages couldn't be processed — try a
   different page or photo." (reuses `SOURCE_AI_ERROR_MESSAGES`).
5. Review in the phone list view, fix a typo, and Save.

### 5.3 From a saved Lesson Plan
1. Library → a Lesson Plan → **Make slides from this**.
2. The server is given the plan's Markdown as grounded source. Slides follow its objectives,
   presentation steps, blackboard summary and recapitulation questions. Nothing needs re-typing.

### 5.4 Editing
- Desktop/tablet: pick a slide in the filmstrip, edit fields in the panel, switch layouts, drag to
  reorder, undo.
- Per-slide AI assist (*Simplify*, *Regenerate*; later *Add an example*, *Translate*,
  *Make it a question*) shows a **preview dialog** and the teacher explicitly Applies or Cancels.
  Nothing is overwritten silently or saved until Save.
- Overflowing text: the font shrinks to a minimum, then the slide warns "Too much text for one
  slide — split?" with a Split action.
- Unsaved-changes protection: a `beforeunload` warning and a confirm on Back (pattern from
  `ResourceWorkspace.tsx`).

### 5.5 Saving and organising
- Saved decks live in **Library** as type `slides`, with the existing search, type filters and
  owner isolation (missing or not-yours = 404).
- Card: first-slide thumbnail, class, subject, language, slide count. Actions: Present, Edit,
  Duplicate, Export, Delete.
- No separate "Presentations" area.

### 5.6 Presenting
- **Smart panel / tablet:** Library → filter Slides → open → Present. Swipe through, tap to reveal
  answers, two-finger tap to black out during discussion, Esc. If the Wi-Fi drops it carries on.
- **Laptop + projector:** Present → clicker or arrow keys → `B` for black screen → `Esc`.
- **No projector (likely the majority, [Assumption]):** phone in portrait → teacher view → teach
  from the notes like an index card and copy the blackboard-summary slide onto the chalkboard.
- **Phone + TV:** rotate to landscape → fullscreen → mirror.

---

## 6. UI/UX Recommendations

### 6.1 Name
"**Teaching Slides**" (शिक्षण स्लाइड). It says what it is, and "teaching" separates it from office
decks. Avoid "Presentation Generator" (generic) and "AI PPT" (sets a PowerPoint expectation). The
Library type label is "**Slides**".

### 6.2 Navigation placement
- **[Existing]** Primary nav: `client/src/components/BottomNav.tsx:15-21` (Coach, Library,
  Classroom\*, Attendance\*, Generator; \* = flag-gated) and the same links in
  `client/src/components/TopBar.tsx`. Routes are in `client/src/App.tsx:112-162`.
- **[Proposed]** The primary entry is **inside Generator**: a top-level choice above the existing
  format cards: *Assessment* (Quiz / Worksheet / Exit Ticket / Homework) | *Slides*. A dedicated
  route `/slides/new` (and `/slides/:id/edit`, `/slides/:id/present`) behind it is fine.
- **Do not add a sixth bottom-nav item (D7).** The phone bar already holds up to five.
- Contextual entries: "Make slides" on a Lesson Plan in the Workspace (MVP); later a Coach
  follow-up chip and a Classroom Mode artifact.
- Renaming "Generator" to "Create" only if Slides grows. Not now.

### 6.3 Generation screen
One screen, in the Generator's visual language (`generator-format-card`, `ws-field`,
`generator-grid` classes in `client/src/index.css`):
1. Source: *Topic* | *Textbook pages* (reuse the Snap-to-Lesson picker and chips from
   `GeneratorPage.tsx:530-590`) | *From a lesson plan* (when entered from Library).
2. Class, Subject, Language, Topic/Chapter (profile prefill).
3. Length: Short 6 / Standard 10 (Long 14 only once it passes the D11 re-test).
4. Include toggles (all on): Examples, Diagrams, Check-for-understanding questions, Activity,
   Blackboard summary, Speaker notes.
5. Optional instructions (free text, sent as delimited untrusted content).
6. Generate → skeleton → editor (progress states reuse `client/src/components/RunStatus.tsx`).

### 6.4 Editor structure (desktop and tablet)
- **Left:** filmstrip of thumbnails. Drag to reorder; a menu for Duplicate, Delete and
  "Regenerate this slide".
- **Centre:** the live slide in its 16:9 frame, drawn by the **same** `SlideView` used for
  presenting and printing (D3).
- **Right panel** (a bottom sheet on tablet): layout picker (the 8 layouts in §8.3), the form
  fields for that layout, diagram data, speaker notes.
- **Top bar:** theme (3–4 high-contrast themes **tested on cheap projectors**: dark text on cream,
  white on dark blue), language label, Undo, Save, Present, Export.
- Text auto-fits by shrinking to a minimum, then prompts to split.

### 6.5 Presentation mode
See §4.1–§4.3 for the controls on each device. In addition:
- High-contrast default theme for washed-out projectors.
- Minimum body text of 28px at a 1080p logical size.
- Tap or click a diagram to enlarge it.
- Adjacent slides preloaded. Diagrams are SVG, so there are no network fetches mid-lesson.

### 6.6 Responsive behaviour

| Width | Editor | Present |
| --- | --- | --- |
| > 900px | Three-pane (filmstrip, canvas, panel) | 16:9 fitted to the viewport |
| 641–900px | Filmstrip as top strip; panel as bottom sheet | Same |
| ≤ 640px | **No canvas editor.** Vertical list of slide cards, "Edit text" opens a form | Landscape: fullscreen. Portrait: teacher view |

- **[Existing]** breakpoints in `client/src/index.css`: `max-width: 640px` (22 rules), `900px` (6),
  `768px` (4), `480px` (4). Layout works down to about 320px, with safe-area insets.
- Use `@media (hover: none)` (already used 3× in `index.css`) and `(pointer: coarse)` (not used yet)
  to pick touch affordances instead of guessing from the width.

---

## 7. Integration with Existing Features

| Feature | What exists today [Existing] | How Slides integrates [Proposed] |
| --- | --- | --- |
| **Lesson Planner** | No standalone page. `POST /api/resources/generate-lesson-plan` (`server/src/routes/resources.js:1557`) generates a 10-section NCERT/DIET plan validated by `server/src/lib/lessonPlanSchema.js` (`.strict()`). Prompt and renderer: `server/src/lib/lessonPlanPrompt.js:62,118`. Called only from Classroom Mode via `client/src/lib/classroom.ts`, `client/src/lib/resources.ts:265` (and mobile equivalents) | "Make slides from this" on a saved lesson plan (MVP). Its `presentation[]` teacher/student steps, `blackboardSummary` and `recapitulation` map almost directly onto slides. Lesson-plan and slides prompts should share pedagogy wording |
| **Snap-to-Lesson** | `POST /api/resources/generate-from-source` (`resources.js:1309-1420`): multipart, max 3 files and 10 PDF pages, magic-byte validation (`validateAttachmentBatch`), per-user daily attachment budget, files kept in memory only. Generates **questions only**. Gated by `ATTACHMENTS_ENABLED` + school allow-list + `SOURCE_GENERATION_ENABLED` (`readSourceGenerationFlags`, `server/src/lib/flags.js:421`). Rate-limited with `attachmentLimiter` on its exact path (`server/src/index.js:901`). Client picker: `GeneratorPage.tsx:530-590`, `config.ts:276-283` | A sibling endpoint `generate-slides-from-source` reuses the same gates, multer limits, validation, budget and error messages. The client picker is reused unchanged |
| **Generator** (Quiz/Worksheet/"Question Paper") | `/generator` (`client/src/pages/GeneratorPage.tsx`) with format cards (`config.ts:148-155`), exam letterhead (`ExamHeader.tsx`, `ExamHeaderEditor.tsx`, `lib/examMeta.ts`), structured questions behind `STRUCTURED_QUESTIONS_ENABLED`. `POST /api/resources/generate` (`resources.js:1152`) under `generateLimiter` (`index.js:898`) | Slides becomes a top-level choice on the Generator page. Question slides reuse the structured question model (`client/src/lib/structuredQuestions.ts`, `QuestionCard.tsx`). Phase 2: "Slides → Exit ticket" sends the deck text as source to the existing assessment generator |
| **AI Coach / Classroom Mode** | Coach chat (`client/src/pages/CoachPage.tsx`), follow-up chips, history. Classroom Mode (`docs/classroom-mode.md`) fans out to Lesson Plan, Worksheet, Quiz, Homework, Exit Ticket, batched to **4 model calls per question** because of the free tier's 20 requests/min (`POST /api/resources/generate-set`, `resources.js:1423`) | Phase 2: a Coach "Make slides" chip grounded on the answer. Phase 3: a "Slides" Classroom Mode artifact, **only after a cost review**, since it adds calls to an already expensive flow |
| **Library / Workspace** | `Resource` model (`server/prisma/schema.prisma:263-283`), routes `GET/POST/PATCH/DELETE /api/resources[/:id]` (`resources.js:810-1638`), owner-scoped with 404-not-yours (`findOwned`). Pages: `LibraryPage.tsx`, `ResourceView.tsx`, `ResourceWorkspace.tsx` (edit, AI Assist preview → Apply, print with student/teacher modes) | New resource type `slides`. Library card, filter chip and icon. Viewing a `slides` resource opens the deck viewer, not the Markdown view. Workspace AI Assist pattern reused per slide |
| **Learning Representation** (diagrams) | Classifier + grounded renderer (`server/src/learningRepresentation/rendering/renderer.js`, specs in `schemas.js` `RENDER_SPECS`), client views `ProcessDiagramView`, `TimelineView`, `ComparisonTableView`, `HierarchyTreeView`, `LabeledPartsView`, `GraphChartView` (`client/src/components/`). Gated by `LEARNING_REPRESENTATION_ENABLED`, with its own limiter (`index.js:932`) and daily budget | Diagram slides reuse the renderer (grounded on the slide's own text) and the client views. Diagram data is validated with the same Zod specs |
| **Read aloud / WhatsApp share** | `client/src/lib/tts.ts`, `speechText.ts`; WhatsApp share in the Coach (`ShareMenu.tsx`) | Read a slide's notes aloud (useful for language practice); share the exported PDF |

---

## 8. Technical Architecture

### 8.1 Existing infrastructure to reuse

| Need | Reuse | Path |
| --- | --- | --- |
| Gemini calls with JSON schema, retries, key pool, abort | `GeminiService.generateContent({ systemInstruction, userText, language, responseSchema, attachments })` | `server/src/gemini.js:137-145, 403` |
| Untrusted-content delimiting | `wrapDelimited` / the triple-backtick convention in prompts | `server/src/gemini.js:35`, `server/src/lib/lessonPlanPrompt.js:98` |
| Maths repair and retry | `normalizeMathText`, `sanitizeTextFields`, `MAX_LATEX_REGEN_ATTEMPTS` loop | `server/src/lib/assessmentSchema.js`, `server/src/lib/latexGuard.js:340`, `resources.js:1586-1610` |
| AI error mapping | `sendAiError` | `server/src/lib/sendAiError.js` |
| Generation endpoint template | `generate-lesson-plan` handler | `server/src/routes/resources.js:1557-1635` |
| Attachment gates and budget | `requireAttachmentsEnabled({ extraGate })`, `uploadFiles`, `validateAttachmentBatch`, `req.app.locals.attachmentBudget` | `server/src/attachments/uploadGate.js:58`, `server/src/lib/fileValidation.js:140`, used at `resources.js:1317-1420` |
| Feature-flag reader pattern | `read*Flags(env)` | `server/src/lib/flags.js` |
| Rate limiters | `createGenerateLimiter`, `rateLimit` exact-path mounts | `server/src/index.js:385-560, 895-953`, `server/src/lib/limiters.js` |
| Persistence and ownership | `Resource` model, `findOwned`, Zod resource schemas, `RESOURCE_TYPES` | `schema.prisma:263`, `resources.js:63, 810-1638` |
| Diagram rendering | Learning Representation renderer and views | §7 |
| Maths display | KaTeX helpers | `client/src/lib/math.ts` |
| Markdown | `client/src/lib/format.ts` | |
| Questions | `client/src/lib/structuredQuestions.ts`, `QuestionCard.tsx`, `QuestionListEditor.tsx` | |
| File picking | `imageDownscale.ts`, `attachmentValidation.ts`, `ATTACHMENT_ACCEPT` | `client/src/lib/`, `config.ts:124` |
| UI primitives | `ConfirmDialog`, `Toast`, `OnboardingTip`, `RunStatus`, `AiPrefillBanner` | `client/src/components/` |
| Swipe gesture pattern | `useSidebarSwipe` | `client/src/hooks/useSidebarSwipe.ts` |
| Print/PDF | `@media print` styles and the print-mode flow | `client/src/index.css` (2 `@media print` blocks), `ResourceWorkspace.tsx:137-142` |
| Client API wrapper | `api()` with JWT + silent refresh | `client/src/api.ts`, `client/src/lib/resources.ts` |
| Icons | `lucide-react` (already a dependency) | `client/package.json` |

### 8.2 Frontend architecture [Proposed]

- **`SlideView`**: renders one slide JSON into a fixed **1920×1080 logical canvas**, scaled with a
  CSS `transform` to fit its container. **One renderer for every surface (D3):** thumbnail, editor
  canvas, presenter, print page, and the PPTX rasterisation source. This keeps them identical and
  means thumbnails need no image pipeline.
- **`SlidesGeneratorPage`**: the form (or a Slides mode inside `GeneratorPage.tsx`; choose
  whichever keeps `GeneratorPage.tsx`, already 848 lines, from growing much further. A separate page
  is recommended).
- **`SlideEditor`**: filmstrip, canvas, panel. Deck state in one `useReducer` with an undo stack.
  No state library.
- **`PresentMode`**: Fullscreen API, Wake Lock, keyboard and pointer handlers, teacher view.
- **`client/src/lib/slides.ts`**: types and API calls. **`client/src/lib/slidesExport.ts`**:
  PDF/PPTX, dynamically imported.
- The routes and export module are lazy-loaded so the Coach-first load stays fast on 3G phones.
- Add `'slides'` to `ResourceType` (`client/src/types.ts:~331`) and `RESOURCE_TYPE_META` /
  `RESOURCE_TYPES` (`client/src/config.ts:127-141`). Do the same in mobile (`mobile/src/config.ts:94-102`,
  `mobile/src/types/index.ts:~379`) so the native Library doesn't break on an unknown type, even
  before mobile supports decks.

### 8.3 Data model and storage [Proposed]

**Decision: store a deck in the existing `Resource` row, with no new table or migration (D1).**
- `type: 'slides'` (add it to `RESOURCE_TYPES` in `server/src/routes/resources.js:63` and the
  labels at `resources.js:54, 127`).
- `structured`: the deck JSON (below). `content`: a Markdown rendering of all slide text, so the
  existing Library search (title/content) keeps working.
- *Trade-off:* one JSON blob means no per-slide queries. None are needed. A deck without images is
  about 10–30 KB **[Assumption: estimate]**, which is fine for SQLite TEXT.
- This follows the precedent: assessments keep letterhead and config in `Resource.structured`, with
  no quiz tables (README "Quiz & Worksheet Generator").

```json
{
  "version": 1,
  "theme": "classic_cream",
  "aspect": "16:9",
  "meta": {
    "grade": "7", "subject": "Science", "language": "hi",
    "topic": "Photosynthesis", "source": "topic | pages | lesson_plan",
    "sourceResourceId": "optional: the lesson plan it came from"
  },
  "slides": [
    {
      "id": "s_01",
      "layout": "title | objectives | explain | explain_diagram | worked_example | question | activity | summary",
      "title": "…",
      "bullets": ["…"],
      "body": "…",
      "diagram": { "type": "process_diagram", "data": {} },
      "question": { "type": "mcq", "prompt": "…", "options": ["…"], "answer": "…" },
      "reveal": true,
      "notes": "Speaker notes: what to say and what to ask"
    }
  ]
}
```

**The 8 fixed layouts (D4):** Title · Learning objectives · Explanation (bullets) · Explanation +
diagram · Worked example · Question (reveal answer) · Activity · Summary / blackboard.

**Validation:** a Zod `.strict()` `slideDeckDocumentSchema` (a new `server/src/lib/slideDeckSchema.js`,
modelled on `lessonPlanSchema.js`):
- 4–16 slides in the **document** schema, so teachers can add or remove slides when editing.
  **Generation** produces exactly 6 or 10 (D11).
- ≤ 6 bullets per slide, ≤ 120 characters per bullet **requested** (160 accepted, D20), notes ≤ 600 characters, layout-specific
  required fields.
- `diagram.data` validated against the existing `RENDER_SPECS` Zod schema for its `type`.
- The same schema validates **PATCH saves**, not just generation. A hand-edited deck must not be
  able to store arbitrary structure.
- Request schemas (`generateSlidesSchema`, `generateSlidesFromSourceSchema`) are `.strict()`, with
  closed vocabularies for length, layouts and toggles. Values the client mirrors (lengths, caps)
  get a drift-guard test, following `config.ts:143-147`.

**Images:** none stored in the MVP. Phase 3 teacher uploads need **object storage** (S3/R2-style)
and a migration. **Do not store image bytes in SQLite** the way `ProfilePicture` does
(`schema.prisma:106`, `data Bytes`): decks would add megabytes each to a single-file database.

### 8.4 AI generation architecture [Proposed]

**Endpoints:**
- `POST /api/resources/generate-slides`: topic or lesson-plan source. Modelled step by step on
  `generate-lesson-plan`: `authRequired` → flag gate (`SLIDES_ENABLED`) → Zod request → per-user
  daily budget → prompt (`systemInstruction` trusted, all teacher input delimited) → `responseSchema`
  → JSON parse → maths normalise/sanitise with retry → `slideDeckDocumentSchema` → server renders
  the Markdown `content` → `{ deck, content, requestId }`. **Nothing is persisted.**
- `POST /api/resources/generate-slides-from-source`: the same, with the Snap-to-Lesson middleware
  chain (attachment gates + `extraGate` for `SLIDES_ENABLED`, multer, magic bytes, attachment budget).
- Lesson-plan source: the client sends the `resourceId`. The server loads it with `findOwned`
  (404 if missing or not owned) and uses its Markdown as grounded source. **Never** accept the plan
  text from the client as "trusted".

**Call budget (D8):**
1. **Call 1:** outline and content for all slides in one JSON response. A slide may set
   `diagramIntent` (one of the renderable representation ids) and must contain the facts the
   diagram needs.
   - Ask for the slide count in the prompt and enforce it in the Zod document schema.
   - Do **not** force it with `responseSchema` `minItems`/`maxItems`. In Phase 0, 14-slide
     requests built that way were rejected with HTTP 400 (§10.1 item 5; cause unconfirmed).
2. **Calls 2–3:** at most **two** diagram slides, each through the existing Learning Representation
   renderer, grounded on **that slide's own text**. Its preamble ("Use ONLY facts … that already
   appear in the answer below") is exactly the right safety property.
3. **Total: 1–3 calls per deck.** That is below Classroom Mode's 4, and safe for the free tier's
   20 requests/min.

**Rate limiting (needs attention):** mount a dedicated limiter on each new exact path in
`server/src/index.js`. The existing comment at `index.js:899-900` notes that the
`/api/resources/generate` prefix **does not match hyphenated siblings**. In the current code, only
`/generate` and `/generate-from-source` have dedicated limiters. **`/generate-lesson-plan` and
`/generate-set` have none mounted in `index.js`** (verify whether that is intentional; out of scope
for this feature, but the slides endpoints must not copy the gap).

**Prompt security (CLAUDE.md §4):** topic, chapter name, instructions and lesson-plan text go in as
**delimited untrusted user content**. Do not add new free-text fields to the system instruction.
Existing exception RCC-001 (`grade`/`subject`/`classroomType`) is tracked in
`docs/ai-skills/REQUIRED_CODE_CHANGES.md`; don't add to it. Output is sanitised the same way as
other generators.

**Model (measured in Phase 0, §10.1):** use **`gemini-2.5-flash`** for slides generation.
- The configured `GEMINI_ENDPOINT` model is `gemini-3.6-flash`. That model was unreliable for this
  JSON shape: 3 of 6 matrix calls returned 503, and 2 of the 3 that answered ran to `MAX_TOKENS`
  with runaway, invalid JSON.
- `gemini-2.5-flash` answered 8 of 8 calls with valid JSON and the exact slide count. **Caveat:**
  the probe used only the **first** key in the pool. On 2026-10-26, 2.5-flash returned 404 ("no
  longer available to new users") for 6 of the 7 local keys, and only the first key could call
  it. If that still holds, 2.5-flash runs on one key's quota.
- **Before Phase 1 commits to 2.5-flash:** probe it on every key. If most still 404, either accept
  single-key quota for slides or re-test 3.6-flash / `gemini-3.5-flash-lite` with this schema.
  Note that `thinkingBudget: 512` did not reduce 3.6-flash's thinking on 2026-10-26.
- **Implication:** slides need their **own endpoint setting** (e.g. `SLIDES_GEMINI_ENDPOINT`, in the
  same pattern as `ATTACHMENT_GEMINI_ENDPOINT` / `ASSISTANT_GEMINI_ENDPOINT` in `server/src/index.js:150-262`)
  and their **own `GeminiService` instance** with its own `maxOutputTokens`, rather than sharing
  `gemini` or `attachmentGemini`.
- Re-check availability across the pool's keys before Phase 1 ships.

### 8.5 Rendering approach [Proposed]

**Decision: HTML/CSS slides, not canvas or WebGL (D3).**
- *Reasoning:* accessible, selectable text; KaTeX and **Indic script shaping** handled correctly by
  the browser; reuses existing React diagram views; no dependency.
- Fullscreen: `element.requestFullscreen()`, falling back to a fixed full-viewport overlay on
  iPhone Safari (no element fullscreen there).
- Wake Lock: `navigator.wakeLock.request('screen')`, re-acquired on `visibilitychange`. Degrade
  silently where unsupported.
- **[Existing]** No Fullscreen API or Wake Lock use exists anywhere in `client/src` today. This is
  new UI work.

### 8.6 Offline support [Proposed]

- **[Existing]** The PWA caches the app shell; API calls are deliberately `NetworkOnly`
  (`client/vite.config.ts:27-31`).
- **[Proposed]** When a deck is opened, write its JSON to **IndexedDB**. Present reads from there
  if the network fails. This is a deliberate, narrow cache of the teacher's own content, not a
  change to the service-worker API policy. Clear it on logout (it is user data).
- Diagrams are SVG from data, so an offline deck needs no network assets. A KaTeX font is already
  bundled.
- **[Slice 5b, implemented]** The copy is `lib/slidesOfflineCache.ts` (user-scoped keys, deleted on logout or a server-ended session). The
  bundled KaTeX fonts were **not** in the service worker's precache; 5b adds `woff2` to Workbox `globPatterns` (P2).

### 8.7 Export strategy

**PDF (MVP), D9:** reuse the print pipeline. Add `@page { size: landscape }`, one `SlideView` per
printed page, and print-safe theme colours, scoped to the slides print view so existing print
styles are untouched. No dependency. Shares well to WhatsApp.

**PPTX (Phase 2; needs dependency approval):**
- `pptxgenjs`, **dynamically imported** so its bundle (estimated 0.5 MB+, **[Assumption]**) loads
  only on Export. Generated on the **client**, so the server does no CPU work or file storage.
- Text → native, editable text boxes. Font names: Noto Sans / Noto Sans Devanagari / etc.
  **PPTX cannot reliably embed fonts**, so a Hindi deck on a machine without the font falls back.
  Test on **WPS Office** (common on Indian Android phones and cheap laptops) and PowerPoint.
- KaTeX maths and diagrams → rasterised PNG (SVG → canvas). They are **not editable in
  PowerPoint**. State this honestly in the UI.
- Speaker notes → PPTX notes.

**Google Slides:** no API integration. PPTX imports into Google Slides.

### 8.8 Images and diagrams

**Decision: no AI image generation in v1 (D10).**
- *Reasoning:* no image model exists in the stack. The Learning Representation ADR
  (`docs/learning-representation-system-adr.md` §1) rejected image generation because diffusion
  models mislabel text and invent anatomical or technical detail. Images also cost money, need
  moderation, and need blob storage that SQLite can't provide.
- MVP visuals: the six grounded diagram types, plus a curated Lucide icon set for title and
  activity slides.
- Phase 3: teacher-uploaded images (a photo of a chart they drew, a textbook figure) once object
  storage exists. Decorative AI images may come after that, **never for labelled scientific
  diagrams**.

### 8.9 Performance and scalability

- SQLite's single writer is fine: decks are written rarely and are small. The planned Postgres
  migration (`docs/postgres-migration-plan.md`) is **not** a prerequisite and must not be started
  for this feature.
- The cost driver is Gemini calls, not storage: 1–3 calls per deck plus a per-user daily budget.
  Log call count, token counts, latency, language and outcome per deck (as Classroom Mode P7 does).
- Latency of 11–30 s (measured, §10.1; plan for 30 s) is the UX risk: skeleton, `RunStatus`, Cancel (the abort
  signal is already supported by `gemini.js`).
- Thumbnails are scaled `SlideView`s, not images. Virtualise the filmstrip only above about 30
  slides, which the 16-slide document limit prevents.

---

## 9. Technical Challenges & Risks

### 9.1 Gemini output limits and token management (the main engineering risk)
- **[Existing]** JSON mode **does not continue** a truncated response: the continuation loop
  requires `!responseSchema` (`server/src/gemini.js:415-418`). A deck cut off at `MAX_TOKENS`
  is unparseable JSON, which fails the request rather than truncating it gracefully.
- **[Existing]** Output caps: `DEFAULT_MAX_OUTPUT_TOKENS = 8192` (`gemini.js:32`,
  `LLM_MAX_OUTPUT_TOKENS` in `.env.example:70`); attachment calls use
  `ATTACHMENT_LLM_MAX_OUTPUT_TOKENS=4096` (`.env.example:399`).
- **Measured (Phase 0, §10.1; gemini-2.5-flash, topic source):**
  - Visible output is small: about 1.1k tokens for 6 slides and 1.2–1.8k for 10 slides.
  - Hindi costs only 1.03–1.32× English.
  - **Thinking tokens dominate and vary a lot: 550–5,246 per call.** Output + thinking reached
    **6,308**.
  - Thinking tokens **are confirmed** to count against `maxOutputTokens` on 3.6-flash: both of its
    cut-off calls stopped at 8,176 output + thinking against a cap of 8,192.
  - On 2.5-flash this is a **HYPOTHESIS**: no call reached the cap. A Phase 1 check verifies it (§14).
  - If it holds on 2.5-flash, the existing **4096 attachment cap would have truncated 2 of the 6
    cells** (both 6-slide runs, at 6,308 and 5,050). The 8192 default fitted every 2.5-flash call.
- **[Existing]** Production sends no `thinkingConfig` (`GENERATION_CONFIG`, `gemini.js:24-28`), so
  thinking is unbounded by default.
- **Mitigations, in order:**
  1. A slides-only `GeminiService` instance with **`maxOutputTokens` of 10240** (about 1.5× the
     largest observed 6,308). Do not raise the global caps.
  2. Measure a `thinkingBudget` cap in Phase 1 to bound cost and latency. Not tested yet.
  3. Slide-count caps and terse-bullet instructions.
  4. Detect `finishReason: MAX_TOKENS` and return a clear, retryable error.
  5. The split-call fallback (an outline call, then one content call per half of the deck) is
     **not needed for 6–10-slide topic decks**. It is undecided for 14 slides and for generation
     from pages.
- Re-measure with the real Phase 1 prompt before fixing the caps. The Phase 0 prompt was a draft.

### 9.2 Rate limits and model availability
- Free tier: **20 requests/min** (from `docs/classroom-mode.md`). Keep 1–3 calls per deck, a
  per-user daily budget, and the `SLIDES_ENABLED` kill switch.
- Model availability is uncertain (§8.4). The key pool (`server/src/lib/geminiKeyPool.js`) helps
  with quotas but not with a missing model.

### 9.3 Validation
- The model's JSON is untrusted: parse → maths repair → `sanitizeTextFields` → Zod `.strict()`
  (structural invariants such as layout-specific required fields, which `responseSchema` can't
  express) → diagram data against `RENDER_SPECS`.
- PATCH saves are validated with the same document schema.
- Don't weaken any validation to make a generation "pass" (CLAUDE.md §3).

### 9.4 Offline support
- The deck must work mid-lesson without Wi-Fi (§8.6). Risk: IndexedDB unavailable (private mode,
  storage pressure) means presenting falls back to online-only. Wrap all access in try/catch.
- Known pre-existing issue: on native mobile, `AuthContext.reconcile()` signs the user out after an
  offline restart (README "Known Issue"). This matters if the native app later presents decks
  offline.

### 9.5 Performance
- Bundle size: lazy-load the routes and export module.
- Low-end phones: no animations beyond reveal-on-press; SVG diagrams; CSS-transform thumbnails.
- Text overflow on small projectors: auto-fit with a minimum size and a split prompt.

### 9.6 Product risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Most target teachers have **no projector or panel**, so the presenter goes unused | High | High | Teacher view and PDF are first-class; measure; Phase 0 validation |
| Scope creep into a design tool | High | Medium | Fixed layouts; §11 written down |
| Factual errors projected to 40 students carry more weight than in a private answer | Medium | High | Grounded generation from pages or plans; review before save; notes framed as the teacher's script |
| PPTX fidelity (Indic fonts, rasterised maths, WPS quirks) | Medium | Medium | PDF first; label the limits; test on WPS and PowerPoint |
| Overcrowded slides on washed-out projectors | High | Medium | Auto-fit, split, high-contrast themes |
| iPhone fullscreen / Wake Lock gaps | Medium | Low | Overlay fallback; few target users are on iOS **[Assumption]** |
| Native app portrait lock, no tablet layouts | Certain | Low if web-first | Web PWA presents; native view-only in Phase 2 |
| Engineering load across three workspaces | Medium | Medium | Web only in MVP |

### 9.7 Gaps found in the Phase 1 code analysis (2026-11-11)

Verified by reading the code at `origin/main` `eb60f3c`. Each gap is resolved by the slice named. Line
numbers are approximate pointers.

| ID | Gap (CONFIRMED in code) | Consequence | Resolution | Slice |
| --- | --- | --- | --- | --- |
| G1 | `GeminiService.generateContent` returns only `{ text, metrics }` (`server/src/gemini.js` ~443); `finishReason` is dropped and `metrics` has no token counts | §10 item 13 (`MAX_TOKENS` handling) and item 14 (token telemetry) are impossible as-is | Additive change: also return `finishReason` and `usageMetadata` token counts; existing callers unaffected | 1 |
| G2 | Default per-call timeout 30 s, total 60 s (`server/src/index.js` ~110–114); Phase 0 measured 29.6 s for one deck. The total deadline is per call, so retries and diagram calls stack | Slides would time out at the edge of normal latency | Slides-only timeouts (`SLIDES_LLM_TIMEOUT_MS`, `SLIDES_LLM_TOTAL_TIMEOUT_MS`) on the slides instance | 1 |
| G3 | Every `*_MAX_OUTPUT_TOKENS` env var is capped at `max: 8192` (`index.js` ~126, ~250) | D11's 10240 cap can't be configured through existing vars | New `SLIDES_LLM_MAX_OUTPUT_TOKENS` with its own bounds | 1 |
| G4 | Web and mobile index `RESOURCE_TYPE_META[type]` with no fallback (`client/src/pages/LibraryPage.tsx` ~163, `ResourceView.tsx` ~53; `mobile/src/screens/library/ResourceListScreen.tsx` ~196, `mobile/src/lib/buildResourcePdfHtml.ts` ~111) | One saved `slides` row crashes stale PWA builds and every installed native app | Fallback meta for unknown types + `'slides'` in both type lists; **ship a mobile build before enabling the flag** | 1 |
| G5 | `PATCH /resources/:id` may change `type` (`resources.js` ~91); generic AI actions apply to any type (`resources.js` ~105, route ~1108) | A deck could be retyped, given arbitrary `structured`, desynced from `content`, or rewritten as Markdown | Server: validate deck on POST/PATCH, render `content` server-side, reject type changes into/out of `slides`, reject content-only PATCH and `/ai-action` on slides | 1 |
| G6 | The `/api/resources/generate` limiter mount doesn't match hyphenated siblings (`index.js` ~898–901) | New routes would be unlimited | Exact-path limiter mounts for each slides route | 1 (+2) |
| G7 | `buildLessonPlanPrompt` puts free-text grade/subject in `systemInstruction` (`server/src/lib/lessonPlanPrompt.js` ~71; RCC-001) | Copying the template would add a new RCC-001 instance | Slides prompt puts all free text in delimited `userText`; only server-validated enums in `systemInstruction` | 1 |
| G8 | The Snap-to-Lesson picker is inline state in `GeneratorPage.tsx` (~143, ~320–590), not a component | "Reused unchanged" (§5.2, §7) isn't literally possible | Reuse `downscaleImage`, `validateNewAttachments`, `ATTACHMENT_ACCEPT`, `MAX_SOURCE_FILES`; don't refactor GeneratorPage | 3 |
| G9 | Saved lesson plans hold Markdown `content` only (the generator returns no `structured`), and may be hand-edited | Grounding can't rely on a parsed plan | Use `content` as delimited untrusted text, loaded via `findOwned` and type-checked as `lesson_plan` | 2 |
| G10 | Client `logout` clears only in-memory state (`client/src/auth.tsx` ~209) | The IndexedDB deck copy would outlive the session | Clear the slides cache in `logout` | 5 |
| G11 | No route test covers `POST /resources/generate-lesson-plan` (only `test/lib/lessonPlanSchema.test.js`) | The template route is less proven than it looks | Slides routes get full route tests; the lesson-plan gap stays out of scope | 1 |

---

## 10. MVP Scope

**Phase 0: validation (about 1 week, before any code).**
- Interview or survey 10–20 active teachers: projector, TV or panel? How do you present today?
  Would you use a phone teacher view? Which languages?
- Check Generator and Classroom Mode usage analytics for lesson-plan demand.
- Settle the Gemini model. Measure tokens and latency for a 6/10/14-slide deck in English and Hindi
  with one throwaway script (not committed) against a test key. **Done 2026-11-11, see §10.1.**

### 10.1 Phase 0 results (2026-11-11)

**Method.** A throwaway probe, kept outside the repo and not committed, called the Gemini REST
`generateContent` endpoint directly. `GeminiService` does not keep `usageMetadata`, so it could not
be used for this.
- Request mirrored `buildRequestBody`: `GENERATION_CONFIG` (temperature 0.7), `SAFETY_SETTINGS`,
  JSON mode, and a draft deck `responseSchema` from §8.3 (8 layouts, `diagramIntent`, question,
  notes). Slide count was forced with `minItems`/`maxItems`.
- Prompt: rules in `systemInstruction` using the real `languageDirective(language, { structured: true })`;
  topic, class and subject as delimited user content.
- Test case: "Photosynthesis", Class 7, Science. `maxOutputTokens` 8192. One key from the pool.
- 18 calls: 2 availability pings, 12 matrix cells, 4 repeats. Single run.

**Availability.** Both `gemini-3.6-flash` (the configured `GEMINI_ENDPOINT` model) and
`gemini-2.5-flash` answered a ping with 200.

**Results, `gemini-2.5-flash`** (every call: HTTP 200, `finishReason: STOP`, valid JSON, exact
slide count, ≤ 2 diagram slides, no bullet > 120 characters, no slide > 6 bullets, no notes
> 600 characters):

| Slides | Lang | Output tokens | Thinking tokens | Output + thinking | Latency |
| --- | --- | --- | --- | --- | --- |
| 6 | en | 1,062 | 5,246 | 6,308 | 29.6 s |
| 6 | hi | 1,091 | 3,959 | 5,050 | 24.0 s |
| 10 | en | 1,472 / 1,185 | 1,090 / 1,054 | 2,562 / 2,239 | 14.3 / 11.7 s |
| 10 | hi | 1,835 / 1,561 | 1,888 / 550 | 3,723 / 2,111 | 18.8 / 11.1 s |
| 14 | en, hi | — | — | — | **HTTP 400 `INVALID_ARGUMENT`** |

The prompt was about 345 tokens. Layout order followed the teaching sequence in every successful
deck (title → objectives → explanation → example → question → activity → summary).

**Results, `gemini-3.6-flash`:**

| Slides | Lang | Outcome |
| --- | --- | --- |
| 6 | en | 200 but **`MAX_TOKENS`**: 5,604 output + 2,572 thinking, 25,321 characters of runaway, **invalid JSON**, 40.7 s |
| 6 | hi | 503 `UNAVAILABLE` |
| 10 | en | 200 `STOP`, valid, 1,197 output + 2,269 thinking, 20.4 s. Teaching order broken: 4 question slides in a row, no activity or summary; 1 bullet over 120 characters |
| 10 | hi | 200 but **`MAX_TOKENS`** (5,290 output + 2,886 thinking), invalid JSON, 43.2 s |
| 10 | en, hi (repeat) | 503 `UNAVAILABLE` ×2 |
| 14 | en, hi | HTTP 400 `INVALID_ARGUMENT` |

**Conclusions and recommendations:**
1. **Model: `gemini-2.5-flash`, provisionally.** Tested on the first pool key only; on 2026-10-26
   most other keys returned 404 for it (§8.4). Use a slides-specific endpoint setting and
   `GeminiService` instance. Do not use 3.6-flash for slides in its current state: 3 of 6 calls returned
   503 and 2 of 3 answers were truncated, invalid JSON.
2. **Output cap: 10240** on the slides instance. Thinking tokens, not slide text, decide the
   budget. The 4096 attachment cap is too low for slides even before page images are added. That
   last point assumes thinking counts toward the cap on 2.5-flash, which is confirmed only on
   3.6-flash (§9.1). 10240 is above every total observed either way.
3. **Latency: 11–30 s** on 2.5-flash (median about 16 s). Plan the skeleton/`RunStatus` UX for 30 s
   and keep Cancel.
4. **Hindi overhead is small** (1.03–1.32× English output). Other Indic scripts were not measured.
5. **14-slide ("Long") decks are not validated.** Both models rejected that request with 400
   `INVALID_ARGUMENT`; 6 and 10 were accepted.
   - **HYPOTHESIS:** forcing the count with `minItems = maxItems = 14` over a nested item schema
     exceeds Gemini's schema-complexity limits. The error message was deliberately not captured.
   - Next step: drop `minItems`/`maxItems` from the `responseSchema`, ask for the count in the
     prompt, enforce it in Zod, and re-test.
   - Until that passes, the MVP offers **Short (6) and Standard (10)** only.
6. **Split-call fallback: not needed** for 6–10-slide topic decks.
7. **Per-user daily budget (proposal, needs product sign-off):** 20 decks per user per day, the same
   figure as `ATTACHMENT_DAILY_BUDGET_PER_USER`. Each deck is 1–3 calls (§8.4).
8. **Not measured:** generation from textbook pages (needs a real page photo or PDF), languages
   other than en/hi, the diagram pass (calls 2–3), and `thinkingBudget` settings. Variance is
   large, especially in thinking tokens, so treat all figures as order-of-magnitude.
   *Update 2026-11-12 (P3):* one live textbook-page deck (1 page, 6 slides, gemini-2.5-flash) used 9071 thinking +
   914 output = 9985 of the 10240 cap; see F2 in P6. 10-slide and 3-page decks remain unmeasured.

**Phase 1: MVP, web PWA (estimate: 3–4 weeks for one engineer, [Assumption]).** Everything below
must ship, behind `SLIDES_ENABLED` / `VITE_SLIDES_ENABLED` (both default off):

1. Generate from topic, class, subject and language.
2. Generate from textbook pages (Snap-to-Lesson gates, limits and budget).
3. Generate from a saved Lesson Plan (owner-checked server-side).
4. 8 fixed layouts; up to 2 grounded diagrams; question slides with reveal; speaker notes.
5. Structured editor on desktop/tablet: edit text, switch layout, reorder, delete, duplicate,
   undo. Per-slide AI *Simplify* and *Regenerate* with preview → Apply.
6. Phone (≤640px): list view, form-based text editing, delete and reorder.
7. Fullscreen presenter: keyboard and clicker, swipe and tap zones, black screen, grid, jump to
   slide, wake lock, iPhone overlay fallback.
8. Offline presenting of an opened deck (IndexedDB).
9. Phone landscape present and portrait teacher view.
10. PDF export via print; WhatsApp share of the PDF.
11. Library type `slides`: card, filter, open → deck viewer; Present, Edit, Duplicate, Export,
    Delete.
12. "Make slides from this" on Lesson Plan resources.
13. Security and quality: Zod `.strict()` request and document schemas; delimited untrusted input;
    exact-path rate limiters; per-user daily budget; owner-scoped 404s; server tests for auth,
    flag-off 503, validation 400s, budget 429, not-yours 404, maths retry, `MAX_TOKENS` handling;
    client tests for the editor reducer, presenter keys and gestures, and the reveal logic.
14. Telemetry: calls, tokens, latency, language, length, outcome per generation; present/export
    events (via the existing `Event` model / `client/src/lib/analytics.ts`, as fits).

---

## 11. Out of Scope (V1)

| Excluded | Why |
| --- | --- |
| Freeform canvas editor (drag, resize, rotate, layers) | Months of work, poor on touch, worse results for teachers (D2) |
| AI image generation | Mislabelled diagrams, cost, moderation, no blob storage (D10) |
| Animations and transitions beyond reveal-on-press | No teaching value; slow on low-end devices |
| Real-time collaboration / co-editing | No demand signal; complex on SQLite |
| Templates marketplace, custom fonts | Design-tool scope |
| Whole-textbook PDF upload | Gemini inline limits; the 3-file / 10-page cap stays |
| PPTX import or editing existing decks | A different, hard problem |
| Google Slides API integration | OAuth scope and maintenance; PPTX import covers it |
| Student-facing live mode (polls on student phones) | Students in target schools don't have devices |
| A sixth bottom-nav tab | No room on the phone bar (D7) |
| PPTX export, presenter second window | Phase 2 |
| Native mobile slides | Phase 2 |
| Postgres migration | Not sanctioned (CLAUDE.md §4); not needed |

---

## 12. Future Roadmap

**Phase 2: only if the MVP metrics in §13 are met.**
- PPTX export (`pptxgenjs`, lazy-loaded; **dependency approval required**).
- Presenter view on a second window (notes, next slide, timer).
- "Slides → Exit ticket" (deck text as source to the existing assessment generator).
- Coach "Make slides" chip, grounded on the answer.
- Bilingual slide option (e.g. Hindi body with English key terms) for English-medium transitions.
- Native mobile app: Library support for `slides`, deck viewer, teacher view; landscape presenting
  only if justified (`expo-screen-orientation`, approval required; follow `mobile/AGENTS.md`).
- More per-slide AI assist: *Add an example*, *Translate*, *Make it a question*.

**Phase 3**
- Pen/highlighter annotation for tablets and Android smart panels.
- Teacher image uploads (object storage + migration; never bytes in SQLite).
- Classroom Mode "Slides" artifact (cost review first).
- Optional decorative AI images; never labelled diagrams.
- Group Library decks by class and subject.

---

## 13. Success Metrics

Measured over 4–6 weeks after enabling the MVP for a pilot group.

| Metric | Definition | Target / decision use |
| --- | --- | --- |
| Generation success rate | Successful decks ÷ attempts, by source (topic/pages/plan) and language | ≥ 90%. Below that, fix token and validation issues before expanding |
| Save rate | Saved decks ÷ generated decks | Shows content quality |
| Edit depth | Slides edited per saved deck; AI-assist applies | Heavy rewriting means the prompts need work |
| **Classroom use rate (go/no-go)** | Teachers who **present or export** a deck ÷ teachers who generated one | **≥ ~25%** → proceed to Phase 2 |
| Presenter mode mix | Fullscreen (desktop/panel) vs phone landscape vs portrait teacher view vs PDF | If teacher view or PDF dominates, invest there and **drop PPTX** |
| Presentation completion | Sessions reaching the last slide; median session length | Real teaching vs a quick look |
| Repeat use | Teachers creating a second deck within 14 days | Habit formation |
| Offline resilience | Present sessions that continued across a network loss | Validates the offline cache |
| Cost per deck | Gemini calls and tokens per deck, per language | Sets the daily budget; compare with Classroom Mode |
| Qualitative | 5–10 teacher interviews after the pilot | Classroom reality check |

---

## 14. Implementation Checklist

Markers: `[x]` done and verified · `[~]` in progress · `[ ]` not started · `[!]` blocked / needs a
decision. The slice (S1–S5, see Progress P1) is in brackets; G-numbers refer to §9.7. Run each
workspace's gate from `CLAUDE.md` §1 after each slice. Don't commit without being asked; use a feature
branch (`feat/teaching-slides-*`).

### Phase 0: Validation
- [ ] Teacher hardware and usage survey (10–20 teachers). Product owner; not started
- [x] Choose the Gemini model provisionally: `gemini-2.5-flash` (§10.1). Tested on the first key only
- [!] Probe 2.5-flash on every pool key (on 2026-10-26, 6 of 7 returned 404); fall back per §8.4 if needed. Needs live keys (user action); **blocks enabling the flag, not coding**
- [!] Verify on 2.5-flash that thinking counts against `maxOutputTokens` (one call with the cap just above visible output; check `finishReason`). Needs live keys
- [x] Measure tokens and latency per length × language (EN, HI) for topic source (§10.1)
- [ ] Re-test 14-slide decks without `minItems`/`maxItems` (§10.1 item 5)
- [ ] Measure generation from textbook pages. Needs a real page photo or PDF
- [x] Decide output caps from the measurements: 10240 on a slides-only instance (§9.1)
- [x] Confirm the per-user daily budget: **20 decks/day**, approved 2026-11-11 (D13)

### Phase 1 requirements (§10 items 1–14) → slice
- [x] 1. Generate from topic, class, subject, language [S1 server **done**, S3 UI **done**]
- [x] 2. Generate from textbook pages (Snap-to-Lesson gates, limits, budget) [S2 server **done**, S3 UI **done**]
- [x] 3. Generate from a saved Lesson Plan, owner-checked server-side [S2 server **done**; entry point S4b **done**]
- [~] 4. 8 layouts [S1 schema **done**, S3 render **done**]; ≤ 2 grounded diagrams [S2 **done**]; question reveal + speaker notes [S1 schema, S3/S5]
- [x] 5. Structured editor desktop/tablet; per-slide Simplify/Regenerate preview → Apply [S2 endpoint **done**, S4a editor **done**, S4b assist UI **done**]
- [x] 6. Phone (≤ 640px) list view, text edit, delete, reorder [S4a **done**]
- [~] 7. Fullscreen presenter: keys/clicker, swipe/tap, black screen, grid, jump, wake lock, iPhone fallback [S5a **implemented and unit-tested**; device check not done]
- [~] 8. Offline presenting via IndexedDB [S5b] (implemented, browser check open)
- [~] 9. Phone landscape present + portrait teacher view [S5a **implemented and unit-tested**; real-phone check not done]
- [~] 10. PDF export via print; WhatsApp share [S5] (implemented in 5b, print preview check open)
- [~] 11. Library type `slides`: card, filter, deck viewer; Present, Edit, Duplicate, Export, Delete [S1 type + guards **done**, S3 card, filter, deck viewer, Duplicate **done**; Present/Edit/Export S4–S5]
- [x] 12. "Make slides from this" on Lesson Plan resources [S4b **done**, in `ResourceView`]
- [~] 13. Security and quality controls and tests (see Server / Security below) [S1 **done**, S2 **done**]
- [~] 14. Telemetry: calls, tokens, latency, language, length, outcome; present/export events [S1 server **done**, S5 events]

### Server (`server/`)
- [x] [S1] `readSlidesFlags(env)` in `server/src/lib/flags.js` (`SLIDES_ENABLED`, budget knob); document in `server/.env.example`
- [x] [S1] Slides `GeminiService` instance: `SLIDES_GEMINI_ENDPOINT`, own timeouts and 10240 token cap (G2, G3)
- [x] [S1] `generateContent` also returns `finishReason` + token usage, additively (G1)
- [x] [S1] `server/src/lib/slideDeckSchema.js`: Zod `.strict()` document schema (layouts, caps, diagram data via `RENDER_SPECS`)
- [~] [S1] Request schema `generateSlides` **done** (closed vocabularies; drift guard with the client config lands in S3); [S2] `generateSlidesFromSourceSchema` + `slideAssistSchema` **done**
- [x] [S1] `server/src/lib/slidesPrompt.js`: trusted system instruction (enums only) + delimited user content (G7); `responseSchema` without `minItems`/`maxItems`; Markdown renderer for `content`
- [x] [S1] `POST /api/resources/generate-slides`, topic source **done**; [S2] lesson-plan source via `findOwned` (G9) **done**
- [x] [S2] `POST /api/resources/generate-slides-from-source` (attachment chain + `extraGate`; consumes attachment **and** slides budget, D14)
- [x] [S2] Diagram pass: ≤ 2 `render()` calls grounded on slide text; gated by `SLIDES_ENABLED` only (D15)
- [x] [S2] Per-slide assist endpoint (Simplify, Regenerate), same validation and budget (`POST /api/resources/slides/assist`)
- [x] [S1] `MAX_TOKENS` detection → clear retryable error (needs G1)
- [x] [S1] `'slides'` in `RESOURCE_TYPES` and both label maps; deck validated on POST/PATCH, `content` server-rendered; reject type change into/out of `slides`, content-only PATCH and `/ai-action` on slides (G5)
- [x] [S1] Exact-path rate limiter for `generate-slides` (G6) **done**; [S2] for `generate-slides-from-source` and `slides/assist` **done**
- [x] [S1] Per-user daily budget, default 20 (D13)
- [x] [S1] Telemetry log line (requestId, calls, tokens, latency, language, length, outcome; no content)
- [~] [S1–S2] Tests (`server/test/`): S1 **done**, see Security and testing below
- [x] [S1] Gate: `npx prisma generate` → `npm run lint` → `npm test` all pass (2830 tests), see P3

### Security and testing (server)
- [x] [S1] 401 without a token on every new route
- [x] [S1] Flag off → 503 `SLIDES_DISABLED`, no Gemini call
- [x] [S1] Unknown key / bad length (e.g. 14) / bad include → 400 (`.strict()`)
- [x] [S1] Budget exhausted → 429, no Gemini call
- [x] [S1] Prompt split: injection text in topic/grade/subject/instructions reaches `contents`, never `systemInstruction` (model: `test/ai-safety.test.js`)
- [x] [S1] Model output: invalid JSON, wrong slide count, unrepairable LaTeX (after retry), `MAX_TOKENS` → 502
- [x] [S1] Deck validation on POST and PATCH → 400; type-change, content-only PATCH and `/ai-action` on slides → 400
- [x] [S2] Lesson-plan source: not-yours and missing ids → identical 404, no Gemini call
- [x] [S2] From-source: gates off → 503 before multer; bad magic bytes → 400 without spending budget
- [x] [S2] Diagram pass grounded on the slide's own text; render failure degrades to a plain slide
- [x] [S2] Assist: 401/503/400/429; model can't change id/layout/reveal/diagram; whole deck re-validated; prompt split

### Client (`client/`)
- [x] [S1] `'slides'` in `ResourceType` and `RESOURCE_TYPE_META`; `resourceTypeMeta()` fallback for unknown types (G4); Edit hidden on a deck. **Not** in `RESOURCE_TYPES` (picker/filters) until S3
- [x] [S3] `VITE_SLIDES_ENABLED` in `client/src/config.ts`; mirrored vocabularies + drift-guard test (`server/test/slidesClientDrift.test.js`)
- [x] [S3] `client/src/lib/slides.ts` (types, API, Cancel via `AbortController`)
- [x] [S3] `SlideView` (1920×1080 logical, CSS-transform scaling, 8 layouts, KaTeX via escape-first `formatInlineMath`, diagram views, themes). Not yet checked in a browser (R14)
- [x] [S3] Generation page (Generator top-level choice → `/slides/new`), reusing the attachment helpers, not the inline picker (G8)
- [x] [S3] Library: card, filter, open → deck viewer; Duplicate; lazy-load the slides routes
- [x] [S4a] `SlideEditor` (reducer + undo; filmstrip, canvas, panel; top strip with the panel below at 641–900px instead of a bottom sheet; list + form ≤ 640px)
- [x] [S4b] Per-slide AI assist with preview → Apply; [S4a] unsaved-changes guard
- [~] [S4b] "Make slides from this" on lesson plans in `ResourceView` **done** (`ResourceWorkspace` not added); [S4a] slides resources redirect away from the Markdown workspace **done** (R4)
- [~] [S5a] `PresentMode` (fullscreen + iPhone overlay fallback, keys, swipe/tap zones, black screen, grid, jump, wake lock, reveal): implemented, client gate passed, not reviewed or device-tested
- [~] [S5a] Phone landscape present + portrait teacher view: same status
- [~] [S5b] IndexedDB offline copy; cleared on logout (G10). Implemented + unit-tested (handoff `f7c64620`); real browser check open (S5b-1)
- [~] [S5b] PDF export (landscape print view, scoped CSS); "Save as PDF, then share in WhatsApp" hint (D24). Implemented + unit-tested; print preview check open (S5b-1)
- [~] [S3–S5] Tests: reducer, keyboard and gesture handlers, reveal, layout rendering, model text rendered as text (XSS), flag off hides entry points, unknown-type fallback. **S3 done:** viewer keys, reveal, layouts, XSS, flag-off Library chip, unreadable-deck fallback
- [ ] [S5] Manual QA on a real projector, an Android panel/tablet, a low-end Android phone, and iPhone Safari
- [ ] [each] Gate: `npm run lint` → `npm test` → `npm run build` (Node 20; Node 26 has 53 known unrelated localStorage failures)

### Mobile (`mobile/`), minimum even in MVP
- [x] [S1] Add `'slides'` to `mobile/src/config.ts` and `mobile/src/types/index.ts`, plus a fallback for unknown types in the Library list, view, edit and PDF code (G4; read `mobile/AGENTS.md` first)
- [x] [S1] Mobile doesn't offer content/type edits for `slides` (Edit hidden on the view screen)
- [!] [S1] **Ship a mobile build with the above before enabling `SLIDES_ENABLED`** (release process is the user's)
- [x] [S1] Gate: `npm run lint` → `npm run typecheck` → `npm test` (624 tests pass)

### Review (Slice 1)
- [x] `/review-change` round 1: should-fix #1–#2 and nit #3 fixed (handoff `69a396a5`, server gate pass, 2837 tests)
- [x] `/review-change` round 2: 0 must-fix / 0 should-fix
- [ ] Deferred nits R4–R7 (Progress P6), each in the slice named there
- [ ] Human review and merge of the Slice 1 PR (user approval required)

### Docs
- [~] Keep this README's Progress section, checklist and decision log current (ongoing)
- [ ] Add the feature to the project `README.md` Key Features once shipped

---

## 15. Decision Log

| ID | Decision | Alternatives rejected | Reasoning |
| --- | --- | --- | --- |
| D1 | Store decks in `Resource` (`type: 'slides'`, JSON in `structured`) | New `Deck`/`Slide` tables | No migration; reuses ownership, Library, search; precedent from assessments |
| D2 | Layout-based structured editor | Freeform PowerPoint-style canvas | Teachers edit content, not positions; months of work saved; better results; touch-friendly |
| D3 | One HTML/CSS `SlideView` for every surface | Canvas/WebGL; separate renderers per surface | Identical output everywhere; Indic shaping, KaTeX, accessibility; no dependency |
| D4 | 8 fixed teaching layouts | Arbitrary layouts / templates | Matches NCERT lesson flow; predictable AI output; bounded schema |
| D5 | Tablets and panels via the web PWA | Native tablet app | Native is portrait-locked with no tablet layouts; panels run Chrome |
| D6 | Mobile as companion (generate, text edit, present, teacher view) | Full mobile editor; no mobile at all | Phone is often the only device; full editing is impractical at 360px |
| D7 | Entry inside Generator; no new bottom-nav tab | Sixth nav item | The phone bar is full |
| D8 | 1 content call + ≤ 2 grounded diagram calls | Per-slide calls; unlimited diagrams | Free tier 20 RPM; cost; below Classroom Mode's 4 calls |
| D9 | PDF in MVP, PPTX in Phase 2 | PPTX in MVP | PDF needs no dependency and fits WhatsApp; PPTX value unproven, with fidelity issues |
| D10 | No AI image generation in v1 | AI illustrations per slide | Accuracy (ADR), cost, moderation, storage |
| D11 (2026-11-11, Phase 0) | Slides use `gemini-2.5-flash` (provisional: first key only, pending a per-key probe) on their own `GeminiService` instance (cap 10240). MVP lengths are 6 and 10; 14 is paused | Sharing `gemini`/`attachmentGemini`; using the configured 3.6-flash; keeping Long (14) | Measured (§10.1): 3.6-flash gave 503s and runaway invalid JSON; output + thinking reached 6,308, above the 4096 attachment cap if thinking counts toward the cap on 2.5-flash (confirmed on 3.6-flash); 14-slide requests were rejected with 400 on both models |
| D12 (2026-11-11, approved) | Build Phase 1 in five slices (Progress P1), each analysed, implemented, gated and reviewed separately | One Phase 1 change | ~3–4 engineer-weeks across three workspaces is not reviewable as one change |
| D13 (2026-11-11, approved) | Daily budget default **20 decks per teacher per day** (`SLIDES_DAILY_BUDGET_PER_USER`, configurable) | 10/day | Same figure as the attachment budget; each deck is 1–3 calls |
| D14 (2026-11-11, approved) | A deck from textbook pages consumes **both** one attachment unit and one slides unit | Slides budget only; attachment budget only | Image/PDF calls stay under the shared attachment cost cap, and decks stay under the slides cap |
| D15 (2026-11-11, approved) | Slide diagrams are gated by `SLIDES_ENABLED` and the teacher's Diagrams toggle only, **not** `LEARNING_REPRESENTATION_ENABLED` | Require both flags | Reuses the renderer's code, not its rollout; avoids coupling two features' kill switches |
| D16 (2026-11-11, approved) | All five Phase 1 slices land as separate commits on `docs/teaching-slides-plan` in the one PR #182, which stays **open** and is merged only after all five are implemented, tested and reviewed. Each push and each next slice needs the user's approval | A branch and PR per slice | The user's choice; each slice stays reviewable as its own commit. Refines D12: slices are still gated and reviewed one at a time |
| D17 (2026-11-11, Slice 2) | Textbook-page slides are gated by `ATTACHMENTS_ENABLED` + school allow-list + `SLIDES_ENABLED`, not `SOURCE_GENERATION_ENABLED`; they use the slides `GeminiService`; triple backticks in untrusted slides-prompt text are neutralised | Also require `SOURCE_GENERATION_ENABLED`; use `attachmentGemini` | §8.4 names exactly this chain; `SOURCE_GENERATION_ENABLED` is the assessment generator's kill switch; the attachment instance's 4096-token cap is too low for a deck (§10.1); the backtick gap was in P6 |
| D18 (2026-11-11, Slice 2; **confirmed by the user 2026-11-12**, Slice 4b shows the cost next to the assist buttons) | Each per-slide assist call spends one unit of the slides daily budget (20/day shared with decks) | Free assists; a separate assist budget | §14 said "same validation and budget"; each assist is a Gemini call. If 20/day proves tight for editing, add `SLIDES_ASSIST_DAILY_BUDGET_PER_USER` |
| D19 (2026-11-11, Slice 3) | The client gate is a build-time `VITE_SLIDES_ENABLED`, like every other client feature flag | Runtime `featureFlags` from `/auth/me` (the Learning Representation pattern) | Smallest change; the server's `SLIDES_ENABLED` is the real, fast kill switch either way. Revisit if admins need to toggle slides per school at runtime |
| D20 (2026-11-11, approved: browser test finding A) | Bullets: prompt asks for ≤ 120 characters, schema accepts ≤ 160; a generated deck that fails validation is regenerated once, within the same request and budget unit (generation routes only; per-slide assist is not retried) | Reject at 120 (the old behaviour); unlimited retries | 4 of 6 live decks were rejected for one long bullet or one extra bullet; the client auto-fit (Slice 3) shows 160-character bullets without clipping; one retry bounds cost |
| D21 (2026-11-11, approved: finding B; refined 2026-11-12 after review) | `gemini.js` logs every non-OK response's codes (no message text, no key; throttled to one line per distinct failure per minute, with a `skippedSince` count) and rotates keys on a 404 (model not available for that key) or a 400 `API_KEY_INVALID`. A 404 key is skipped for **that model only**, for 5 minutes, doubling on each consecutive 404 up to 1 hour, reset by a success. The key pool (`getKey`, `hasAvailableKey`, `nextAvailableAt`) takes an optional filter, so a key that has the model but is rate-limited is preferred over a free key that lacks it, `retryAt` is that key's recovery time, and the request ends as a 429, not ‘model unavailable’. Only when **no** key can serve the model does the request fail with no call. Other 400s (e.g. `INVALID_ARGUMENT`) neither rotate nor retry; when every key is `API_KEY_INVALID`, `sendAiError` answers `UPSTREAM_AUTH` | Cool the key down in the shared pool; retry every 4xx; a fixed 1-hour skip | The pool is shared by instances on other models, where the same key works; a request-shape error fails the same on every key; a fixed hour took a one-key pool (Coach included) down for an hour after one stray 404 |
| D22 (2026-11-11, approved: finding C; narrowed by D23) | The slides daily budget is refunded when a generation or assist request fails (D23 says which failures); a success keeps its unit. A teacher's Cancel is not refunded; the page route's attachment unit is not refunded | Charge only after success; refund on Cancel | Refund-on-failure keeps the existing ‘check before spending’ order; refunding Cancel would make start-and-cancel a free way to spend Gemini quota; the decision named the deck budget only |
| D23 (2026-11-12, approved, from review finding 3) | The refund applies **only when the model produced no output**: `outputTokens === 0` **and** no model response was received (a response that carries no usage data still counts as output). So an upstream error, a blocked prompt or an all-keys failure is refunded; a deck that fails validation (even after its one retry), a truncated answer, a malformed answer and an unreadable-pages verdict **keep** the unit | Refund every failure (D22 as first built); a per-teacher refund cap | With D20's retry a failing deck costs two full generations (about 9k tokens each); refunding those would leave only the per-IP limiter bounding that spend. Failures that cost no tokens are the ones browser testing showed draining the budget |
| D24 (2026-11-13, approved, Slice 5 analysis) | (a) Slice 5 is split into **5a presenter** and **5b offline copy + PDF**, each analysed, gated, reviewed and committed separately on PR #182. (b) Present/export telemetry is **deferred**; the §15 pending item stays open. (c) "WhatsApp share" = the landscape print view plus a hint "Save as PDF, then share the file in WhatsApp"; no share API. (d) The IndexedDB cache is tested **without a new dependency** (degrade paths unit-tested, the module mocked in page tests, real IndexedDB checked by hand). (e) Present is offered for saved decks in `ResourceView` only, hidden with `SLIDES_ENABLED` off | One Slice 5; GA4 events or new server `Event` rows; a text share via `navigator.share` / wa.me; `fake-indexeddb` | The same reviewability reason as D12/4a–4b; telemetry needs its own decision (third-party GA vs a new server write path with schema, limiter and budget); a browser can't make a PDF file without a dependency; no dependency approval needed |

**Technical choices proposed by the Phase 1 analysis (§9.7).** These become decisions when the Slice 1
handoff is approved via `/implement-change`:
- Additive `finishReason` + token usage in `generateContent` (G1), rather than a slides-only Gemini wrapper.
- Slides-only timeouts and token cap on their own instance (G2, G3); global `LLM_*` caps unchanged.
- Server-side guards keep a deck's `structured` and `content` consistent (G5), instead of trusting the client.
- **Implemented in Slice 1 (2026-11-11):** all three above, plus: `generate-slides` returns `{ structured, content, requestId }` (matching `/resources/generate`) rather than §8.4's `{ deck, content, requestId }`; creating a `slides` resource is flag-gated; `slides` stays out of the client picker/filter lists until Slice 3; client-disconnect abort listens on `res` (see P2).

**Pending decisions** (`[!]`):

| Topic | Options | Recommendation | Blocks |
| --- | --- | --- | --- |
| Default `SLIDES_GEMINI_ENDPOINT` when unset | Fall back to `GEMINI_ENDPOINT` (attachment pattern) / hard-code 2.5-flash | **Settled in Slice 1:** falls back to `GEMINI_ENDPOINT`; operators set 2.5-flash explicitly after the per-key probe | Enabling, not coding |
| Client flag channel | Build-time `VITE_SLIDES_ENABLED` / runtime `featureFlags` | **Settled in Slice 3: build-time (D19)** | — |
| Present/export telemetry sink | GA4 client events / existing `Event` model via a new endpoint / log lines only | **Deferred by the user (D24, 2026-11-13)**; not part of Slice 5 | §13 metrics measurement |
| 14-slide length | Re-test without `minItems`/`maxItems` (§10.1 item 5) | Keep paused until re-tested | Nothing in Phase 1 |

---

## 16. Assumptions and Open Questions (to validate)

1. **What share of target teachers have a projector, TV or smart panel?** This decides the
   presenter's value. Unknown.
2. **Token use per deck: measured for topic source** (§10.1). Output is about 1.1–1.8k tokens;
   thinking adds 0.5–5.2k; Hindi is 1.03–1.32× English. Still unmeasured: page sources, other Indic
   languages, 14 slides, and the real Phase 1 prompt.
3. **Generation latency: measured** at 11–30 s on 2.5-flash (§10.1). One run, so variance is
   unknown beyond that range.
4. **Which Gemini model: `gemini-2.5-flash`, provisionally** (§10.1). It was tested on the first
   key only; on 2026-10-26, 6 of 7 keys returned 404 for it. Probe every key before Phase 1 ships.
5. **Deck size** of 10–30 KB JSON is an estimate.
6. **`pptxgenjs` bundle size** (0.5 MB+) and its rendering in WPS Office are unverified.
7. **iOS share** among target teachers is assumed small.
8. **MVP effort** of 3–4 engineer-weeks is an estimate.
9. **Missing limiters** on `/generate-lesson-plan` and `/generate-set` (observed in
   `server/src/index.js`); confirm whether that is intentional. Not changed by this feature.
10. **Snap-to-Lesson is off by default** (`ATTACHMENTS_ENABLED=false`, `SOURCE_GENERATION_ENABLED`
    off). Slides-from-pages inherits that rollout state.
11. **Competitor details** (§17) are from general knowledge as of mid-2026, not freshly
    researched.

The investigation did **not** run the app, call Gemini, or test on devices.

---

## 17. Competitive Analysis (reference)

| Product | Strength | Weakness for an Indian government-school teacher |
| --- | --- | --- |
| Microsoft PowerPoint | Full control; the standard format; presenter view | Licence cost; blank page; Copilot paid and English-first; heavy on low-end laptops |
| Google Slides | Free, cloud, collaborative; Gemini "Help me create" in Workspace tiers | Needs a Google account and steady internet; not curriculum-aware; weak Indic generation |
| Canva Presentations | Templates; Magic Design; free for education | Design-first (time spent on looks); heavy on cheap phones; generic content |
| Gamma | Fast AI outline → cards; layout-based editing (closest to this plan) | English-centric; paid export without branding; not syllabus-aware; online only |
| Others (Beautiful.ai, Tome, SlidesGPT, MagicSchool, Brisk) | Fast generation; teacher prompts (MagicSchool) | US curriculum; no NCERT structure; no Indic-first support; no offline use |

**Where SarasTech can win:**
1. NCERT/state-board pedagogy built in (objectives → previous knowledge → explanation → example →
   check → blackboard summary → home assignment), matching the format in `lessonPlanSchema.js`
   that head teachers and DIET inspectors recognise.
2. Indian languages first (9 languages + Hinglish), correct script rendering, bilingual option.
3. Photograph the textbook page → slides grounded on **that** page.
4. One topic → a matching plan, slides and assessment.
5. Works on a cheap phone in a classroom with no projector: teacher view, blackboard slide,
   offline presenting, WhatsApp PDF.
6. Accurate grounded diagrams, not hallucinated pictures. A trust feature to market.

**Do not compete on** design polish, template count, animations or collaboration.
