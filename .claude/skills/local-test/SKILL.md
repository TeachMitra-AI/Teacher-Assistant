---
name: local-test
description: Verify an implemented handoff in the real app. Starts SarasTech from the handoff's checkout with the trusted launcher (.claude/scripts/dev-stack.mjs) against a disposable agent database, checks it is the right checkout, then exercises the change and its related features in Chrome, checks console and network errors, reports issues with reproduction steps, and records the result in the handoff. Never edits product code.
argument-hint: "[HANDOFF-YYYY-MM-DD-NNN] [app URL]"
disable-model-invocation: true
---

# Local test

Arguments: $ARGUMENTS

Don't edit product, test, or config files. The only file you may change is the handoff's
`## Local verification log` section. Start, check, and stop the app only through
`.claude/scripts/dev-stack.mjs`. Never start a server another way, and never stop a process
the launcher didn't record (for example, the user's own servers on 3000 or 5173).

**Handoff folder.** Handoffs live in the *main* checkout's `.claude/work/`, even when you
work in a worktree. Find it with `git rev-parse --path-format=absolute --git-common-dir`:
the folder that holds that `.git` is the main checkout (`<main>` below).

## 1. Find what to verify

Use the handoff ID from the arguments. Otherwise use the newest `<main>/.claude/work/HANDOFF-*.md`
whose `repo_branch` equals the current branch (`git rev-parse --abbrev-ref HEAD`). If there
is none, ask what to verify. Read the handoff in full: its confirmed requirements, images
reviewed, impact on other features, and **Browser verification**. If its `status` isn't
`CONSUMED`, the implementation isn't finished. Say so and ask before going on. If
`parent_handoff` is set, follow the chain of parents up to the first handoff and run every
handoff's scenarios as well, because a correction can break what an earlier one fixed.

If the change is only under `mobile/`, browser checks don't apply. List the device checks
for the user to run, report them as not verified, and stop.

## 2. Step A: start the app from the right checkout

**Checkout.** The checkout to test is the one whose branch is the handoff's `repo_branch`:
the main checkout or a `.claude/worktrees/<name>` worktree (`git worktree list --porcelain`).
If none has that branch checked out, stop and ask. Run every launcher command from `<main>`
with `<main>`'s copy of the script, so a branch that predates the launcher still works:

```
node .claude/scripts/dev-stack.mjs start  --checkout <checkout path>   # API :3111, web :5199
node .claude/scripts/dev-stack.mjs status --checkout <checkout path>   # must end STATUS: OK
```

What `start` does (you don't repeat any of it by hand): it injects the main checkout's
`server/.env` into the API process without printing it, points the API at the checkout's
agent DB under `.claude/work/db/` (it creates and seeds it on first use), switches email and
push off, builds the client with `VITE_API_BASE` pinned to the test API, serves it with
`vite preview` (no file watchers), and checks the PIDs, ports, health, bundle, and HEAD.

- **Missing `node_modules`** in a worktree: run `npm ci` in that workspace. The guard lets
  it through without a prompt when the lockfile matches `origin/main`, and asks otherwise.
- **Port in use:** never stop the other process. Pass `--api-port`/`--web-port` (for
  example 3112 and 5299) instead.
- **Agent DB behind the branch's migrations:** `db-reset --checkout <path>` recreates it.
  The guard asks the user first.
- **The user's real local data:** only if the user asks for it, `start --real-db`. The guard
  asks first. It never migrates the real DB, and it refuses to start if the branch has
  migrations the real DB lacks. Applying them is the user's decision (`.claude/rules/prisma.md`).
- **Code changed since start** (`status` FAILs the "unchanged" check): `stop`, then `start`
  again. Never test a stale build.
- Never open `server/.env` or `client/.env`, never pass them on a command line, and never
  use `npm start` in `server/` (it runs `prisma migrate deploy`).
- If the launcher fails, show its message and the log path it names, and don't loop. Ask the
  user, or give them the manual commands from `README.md` and wait.

## 3. Step B: verify in Chrome

Load the browser tools as the `claude-in-chrome` instructions describe: one ToolSearch call
for the core set, plus `read_console_messages`, `read_network_requests` and `javascript_tool`.
Call `tabs_context_mcp`, open a new tab, and go to the `web:` URL that `status` printed.

**Right build, right backend.** Before any scenario, check in the page that the
`/assets/index-*.js` script is the `expected bundle` from `status`, and that the first API
requests go to the `api:` URL. If the bundle differs, the service worker is serving an old
build: unregister it, clear its caches from the page, and reload.

**Sign-in.** On the agent DB, sign in yourself with a seeded demo account from
`server/src/seed.js`, choosing the role each scenario needs (teacher, school admin, resource
person, super admin). They are fixture values for localhost. Don't repeat the password in
chat. With `--real-db`, or for Google sign-in, ask the user to sign in in that tab and wait
until they confirm. Never ask for a real password in chat, and never type one.

Then actually exercise the change. Opening the page is not a test:

1. Run each **Browser verification** scenario step by step: click, type, submit, switch
   language or role. Confirm the result with a screenshot or `read_page`, not by
   assumption. Where the issue had a screenshot, compare the screen with it.
2. Check the validation and error states the handoff names, such as empty, invalid, and
   too-long input, or a failed request.
3. Run one smoke path through each feature under **Impact on other features**.
4. After each scenario, read the console (errors and warnings) and the network requests
   (any failure or status ≥ 400). Note whether each one comes from the changed code.

Guardrails:

- Don't click anything that opens an alert, confirm, or prompt dialog (delete
  confirmations, for example). Ask first, because a dialog blocks the browser tools.
- Use clearly fake test data. Don't delete real data, send email or push notifications, or
  share anything without asking. Trigger AI generation (live Gemini quota) only as often
  as a scenario needs.
- Label what automation can't truly exercise: real touch, the print dialog, leaving
  fullscreen, file downloads, real devices. Mark those NOT TESTED, never PASS. The launcher
  switches email and mobile push off, so a scenario that needs a real email or push to arrive
  is NOT TESTED too.
- If the browser tools fail two or three times, stop and ask. Don't loop.

## 4. Step C: report

Show a results table, then each issue. Don't fix anything.

| # | Scenario | Result (PASS / FAIL / NOT TESTED) | Evidence |

For each issue: an ID (`LT-1`, `LT-2`…), the affected functionality, the steps to
reproduce, the expected versus actual result, the evidence (what the screenshot showed,
console or network entries), and whether it falls inside the handoff's scope.

Append a dated entry to the handoff's `## Local verification log`: the URL tested, the
checkout and HEAD from `status`, agent DB or real DB, each scenario and its result, and the
issue IDs. Change nothing else in the handoff.

Close your browser tab, then run `node .claude/scripts/dev-stack.mjs stop --checkout <path>`,
unless the user asks to keep the app running.

If there are issues, ask whether the user wants them fixed. Stop and wait.

## 5. Step D: corrections

If the user wants fixes, or reports more problems, ask about anything ambiguous until each
correction is clear. Then tell the user to run the follow-up analysis. You can't start it
yourself, because it is manual-only:

`/analyze-change FOLLOWUP=<handoff_id> <the confirmed corrections, with the LT ids>`

That writes a linked follow-up handoff on the same branch. After
`/implement-change <new id>`, run `/local-test <new id>` again. Repeat until every
scenario passes.

## 6. Success

The results table holds every scenario: this handoff's, its parents', the validation and
error checks, and the smoke paths. Only when every row is PASS, and no console or network
error comes from the change, print exactly:

`Local verification successful. The implemented functionality is working as expected.`

Follow it with the scenarios the claim covers. Then suggest `/review-change`.

If any row is FAIL or NOT TESTED, never print that line. Report
`Partial verification: <x> of <y> scenarios passed`, list each NOT TESTED scenario with the
reason and the manual steps for the user, and record the same in the verification log.
