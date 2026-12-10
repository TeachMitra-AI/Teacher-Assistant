---
name: local-test
description: Verify an implemented handoff in the real app. Gives the user the commands to run SarasTech locally, waits until it's running, then exercises the change and its related features in Chrome, checks console and network errors, reports issues with reproduction steps, and records the result in the handoff. Never edits product code.
argument-hint: "[HANDOFF-YYYY-MM-DD-NNN] [app URL]"
disable-model-invocation: true
---

# Local test

Arguments: $ARGUMENTS

Don't edit product, test, or config files. The only file you may change is the handoff's
`## Local verification log` section. Don't start, stop, or restart the app yourself. The
user runs it.

## 1. Find what to verify

Use the handoff ID from the arguments. Otherwise use the newest `.claude/work/HANDOFF-*.md`
whose `repo_branch` equals the current branch (`git rev-parse --abbrev-ref HEAD`). If there
is none, ask what to verify. Read the handoff in full: its confirmed requirements, images
reviewed, impact on other features, and **Browser verification**. If its `status` isn't
`CONSUMED`, the implementation isn't finished. Say so and ask before going on. If
`parent_handoff` is set, follow the chain of parents up to the first handoff and run every
handoff's scenarios as well, because a correction can break what an earlier one fixed.

If the change is only under `mobile/`, browser checks don't apply. List the device checks
for the user to run, report them as not verified, and stop.

## 2. Step A: the user starts the app

Give the commands from `server/package.json`, `client/package.json`, and `README.md`. Each
runs in its own terminal:

```
cd server && npm run dev      # API on http://localhost:3000; check: curl http://localhost:3000/api/health
cd client && npm run dev      # web app on http://localhost:5173
```

- If the dev watchers restart in the middle of a request (common when the repo is in a
  synced folder such as OneDrive), use `node src/index.js` in `server/`, then `npm run build`
  and `npm run preview` in `client/`. The preview runs on http://localhost:4173, and that
  origin must be listed in `CORS_ORIGINS`. Variable names are in `server/.env.example`.
  Never open `server/.env`.
- Don't suggest `npm start` in `server/`: it runs `prisma migrate deploy` first. If the
  handoff adds a migration, say so. Applying it to the user's local database is the user's
  decision (`.claude/rules/prisma.md`).

Ask the user to say when both are running and to give the URL if it isn't
http://localhost:5173. Stop and wait.

## 3. Step B: verify in Chrome

Load the browser tools as the `claude-in-chrome` instructions describe: one ToolSearch call
for the core set, plus `read_console_messages` and `read_network_requests`. Call
`tabs_context_mcp`, open a new tab, and go to the URL. If the app asks for a sign-in, ask
the user to sign in in that tab, and wait until they confirm. Never ask for a password in
chat, and never type a real one.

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
  fullscreen, file downloads, real devices. Mark those NOT TESTED, never PASS.
- If the browser tools fail two or three times, stop and ask. Don't loop.

## 4. Step C: report

Show a results table, then each issue. Don't fix anything.

| # | Scenario | Result (PASS / FAIL / NOT TESTED) | Evidence |

For each issue: an ID (`LT-1`, `LT-2`…), the affected functionality, the steps to
reproduce, the expected versus actual result, the evidence (what the screenshot showed,
console or network entries), and whether it falls inside the handoff's scope.

Append a dated entry to the handoff's `## Local verification log`: the URL tested, each
scenario and its result, and the issue IDs. Change nothing else in the handoff.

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
