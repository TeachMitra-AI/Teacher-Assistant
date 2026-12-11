---
name: review-change
description: Read-only, evidence-based review of the current SarasTech working branch, committed and uncommitted, against its latest remote base branch, its handoff, and SarasTech's security invariants and conventions. Separates introduced issues from pre-existing ones and ends with a commit and push suggestion when everything is clean. Complements the built-in /code-review and /security-review.
argument-hint: "[base ref, default: the handoff's base_branch, else the default branch]"
disable-model-invocation: true
disallowed-tools: Edit Write NotebookEdit
---

# Review change

Base: `$ARGUMENTS` (if empty, see §1).

Read-only. Don't edit files, commit, push, or post comments. Run `git` and the read-only
gates only. This skill adds SarasTech-specific checks. Claude Code's built-in
`/code-review` (general bugs) and `/security-review` can be run alongside it.

## 1. Branch, handoff, and base

- The branch is `git rev-parse --abbrev-ref HEAD`. Review this branch, not another one.
- The handoffs are every `HANDOFF-*.md` in the main checkout's `.claude/work/` (the folder
  that holds `git rev-parse --path-format=absolute --git-common-dir`, also from a worktree)
  whose `repo_branch` equals this branch, including follow-ups. Read them all, because together they define the approved
  scope. If there are none, say so and review against the invariants only.
- The base is the argument. Otherwise it's the handoff's `base_branch`. Otherwise it's the
  repository's default (`gh repo view --json defaultBranchRef`). Run `git fetch origin <base>`
  (this updates the remote-tracking ref only) and compare against `origin/<base>`. If the
  fetch fails, use the local `<base>` and say so. An argument that is already a remote ref
  (`origin/…`) or a commit SHA is used as given, without the `origin/` prefix. Fetch the
  branch part only.

## 2. Scope

```
git merge-base origin/<base> HEAD          # = <mb>
git diff --stat <mb>                       # committed + uncommitted tracked changes
git diff <mb>
git log --oneline <mb>..HEAD
git status --porcelain                     # untracked files too
```

`git diff` leaves out untracked files, but new files a task creates usually stay untracked
until they are committed. Read every untracked file (`??` in the status) that belongs to the
task in full, and review it as part of the diff.

Read each changed file in full, not just the hunk, plus the callers it affects. Sort every
changed file into one of three groups:

- **Task**: covered by a handoff's `Required changes`, or needed to implement or test it.
- **Unrelated working-tree change**: user work that isn't part of the task, for example a
  file that was dirty before the branch was created. List it, don't review it as a defect,
  and warn that it must not be committed with the task.
- **Unnecessary**: a task-side edit that no required change explains. This is a finding.

Lines the diff didn't touch are **pre-existing**. List them separately, and never as
defects of this change.

## 3. Handoff conformance

Check that every `Required changes` item is implemented and nothing beyond it, that
`Must preserve` still holds and `Out of scope` is untouched, that the tests named in
`Test strategy` exist, and what the `Local verification log` last recorded.

## 4. SarasTech checks (apply those relevant to the diff)

- **Auth / RBAC / scope.** New routes use `authRequired`, and `requireRole` where needed.
  Admin data is scoped with `schoolScope`. `optionalAuth` isn't used.
- **Ownership.** Owner-scoped lookups. Missing and not-yours both return 404.
- **Validation.** A Zod schema per body, with only `parsed.data` reaching Prisma. Bounded
  string, array, and body sizes.
- **Abuse.** A rate limiter is mounted for new expensive paths, and AI routes keep the
  per-user budgets and call caps.
- **AI.** No untrusted free text added to `systemInstruction`. Model output re-validated
  server-side, and `sanitizeOutput` kept (`.claude/rules/ai-prompts.md`).
- **XSS.** No `dangerouslySetInnerHTML` without `formatResponse`. KaTeX `trust` stays off.
- **Secrets / privacy.** No keys or real data in code, tests, or `VITE_*`/`EXPO_PUBLIC_*`.
  No teacher content in logs.
- **Data.** Migrations are new files, not edits to committed ones. No raw SQL. Changes are
  safe for existing rows.
- **Compatibility.** API contracts, props, and shared components still serve their other callers.
- **Tests.** The change is covered, including rejection paths (401/403/404/400). No
  weakened assertions, skipped tests, or edits to existing tests made only to pass.
- **Correctness.** Edge cases, async ordering, error paths, and changed callers.
- **Performance and maintainability.** Extra queries or renders, duplicated logic,
  hardcoded values, and comments that only restate the code.

A finding needs a triggering scenario and a consequence. Drop anything speculative that
has neither. Style preferences aren't bugs. Don't restate lint output.

## 5. Verify (optional, read-only)

If the user wants it, run the gate from `CLAUDE.md` §1 for the touched workspaces and
report the real result. Otherwise say the gates weren't run.

## 6. Report

```
## Review: <branch> vs origin/<base>
Handoffs: <ids> · Files: N task, U unrelated · Findings: c critical, s should-fix, n nit · Pre-existing: p

| # | Severity | File:line | Finding | Why it's a problem (scenario → impact) | Recommended fix |
```

Severity: **Critical / Must fix** (security-control regression, data loss, crash, wrong
result, or a required change that's missing), **Should fix** (material risk, a missing
test, an unnecessary modification), **Nit / Optional**. If there are no findings, say
"No actionable issues found." Pre-existing items go last. Then list the unrelated files
and what was not checked. End with: *AI-assisted review; a human reviewer must still
approve before merge.*

Don't apply fixes. If the user wants them, suggest
`/analyze-change FOLLOWUP=<handoff_id> <finding numbers>`.

## 7. Commit and push suggestion

Only if there are no Critical findings, every Should fix is fixed or accepted by the user,
the gates passed, and the local verification log ends in success, suggest the steps below.
The log may instead end in partial verification if the user has confirmed every NOT TESTED
scenario themselves, or the change may have no browser surface. Say which applies. Don't run any of them. Each needs the user's
explicit go-ahead (`.claude/rules/agent-safety.md`):

1. Stage the task files by explicit path, never with `git add -A` or `git add .`. Then
   check `git diff --cached --name-only` for unrelated files, `.env` files, and secrets.
2. Commit with a Conventional Commit message that you draft, for example
   `fix(exam): localize exam header labels`.
3. Run `git push -u origin <branch>`.
4. Run `gh pr create --base <base>`, with a body that links the task URL and the handoff's
   requirements and verification.

Otherwise, say what must happen first.
