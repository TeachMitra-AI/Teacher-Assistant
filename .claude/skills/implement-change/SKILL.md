---
name: implement-change
description: Implement exactly the scope of a READY handoff produced by /analyze-change, identified by its ID (HANDOFF-YYYY-MM-DD-NNN), on the handoff's task branch, then run the workspace verification gate and report. Refuses without a matching handoff ID.
argument-hint: "HANDOFF-YYYY-MM-DD-NNN"
disable-model-invocation: true
---

# Implement change

Arguments: $ARGUMENTS

## 1. Validate before touching anything

The ID is the `HANDOFF-YYYY-MM-DD-NNN` token in the arguments. `HANDOFF=<id>` is also
accepted. Stop without editing product files if any check fails, and say which one:

- The arguments name an ID. Never infer approval from conversation history or from a
  file's existence.
- Handoffs live in the main checkout's `.claude/work/`, also when you work in a worktree:
  the main checkout is the folder that holds `git rev-parse --path-format=absolute --git-common-dir`.
  `<work>` below means that `.claude/work/` folder.
- `<work>/<id>.md` exists, its `handoff_version` is `2`, and its `handoff_id` equals `<id>`.
- `status` is exactly `READY`. Refuse `BLOCKED`, `IN_PROGRESS`, and `CONSUMED`.
- `Confirmed requirements`, `Approach`, and `Required changes` are non-empty, and
  `Unresolved` holds no blocker.
- The current branch equals `repo_branch`, and `git rev-parse HEAD` equals `repo_head`. On a
  mismatch, stop. The user can confirm in a new message or rerun `/analyze-change`. If
  `repo_branch` is checked out in a `.claude/worktrees/<name>` worktree
  (`git worktree list --porcelain`), work, edit, and run the gates in that worktree, not in
  the main checkout.
- The current branch is neither `main` nor the handoff's `base_branch` (`CLAUDE.md` §5).

Run `git status --porcelain` and note any uncommitted files that aren't part of this
handoff. Don't edit, stage, or revert them, and list them in the report.

## 2. Claim it

Set only the frontmatter `status` to `IN_PROGRESS`, then read it back to confirm. This
stops one handoff from being used twice.

## 3. Understand before editing

Read the whole handoff. If `parent_handoff` is set, read the parent as well. Its behaviour
is binding through **Must preserve**. Read each file under **Files / modules expected to
change** in full. For any shared component, service, route, or type you will change,
find its other callers (Grep) and check that they will keep working. If the code no longer
matches the handoff, stop. Leave the status `IN_PROGRESS` and report what new analysis is
needed. Don't improvise.

## 4. Implement only the handoff

Every behavioural edit must trace to a numbered item under `Required changes`.
`Must preserve` and `Out of scope` are binding. Follow `CLAUDE.md` §2, the conventions of
the file you edit, and the path-scoped rules in `.claude/rules/`. In addition:

- Reuse the existing utilities, components, and patterns. Don't duplicate something that
  already exists, and don't add a dependency, abstraction, or config knob the task doesn't need.
- No unrelated refactoring, renaming, or reformatting. No comments or JSDoc unless they
  explain logic that isn't obvious.
- Keep API contracts, stored data, and props backward compatible unless a required change
  says otherwise. Database changes must be additive and safe for existing rows.
- No hardcoded values where the codebase already has a constant, a config value, or a
  translation table. Handle the edge cases the handoff lists.
- Keep or add the rejection-path tests listed under `Security surface`.
- Don't edit an existing test to make it pass. If one fails, either the code regressed
  (fix the code) or a required change deliberately alters that behaviour (update the test
  and say so in the report).
- Dependency changes, migrations, and the other actions in `.claude/rules/agent-safety.md`
  still need the user's confirmation, even inside an approved handoff.
- If you hit a question the handoff doesn't answer, stop and ask. Don't guess.

## 5. Verify

Run the gate from `CLAUDE.md` §1 for each workspace you touched, plus the tests the
handoff's **Test strategy** names. If you changed shared code, also run the tests of its
other callers. Report the real output. If a gate fails, fix the cause within scope. Never
relax a test or a security control.

Then review `git diff`. Every hunk must map to a required change. Remove incidental edits,
and leave the uncommitted files you noted in §1 untouched. Don't start the app or a
browser here. That is `/local-test`, which starts it with the trusted launcher.

## 6. Close

If everything passed, set `status: CONSUMED`, add `consumed_at: <ISO-8601>`, and read the
frontmatter back to confirm. Leave it `IN_PROGRESS` if anything failed. Don't commit unless
the user asks. Don't delete the handoff.

## Report

### Handoff
The ID, the branch, and the validation result.
### Implemented
What now works, against each confirmed requirement.
### Files changed
Each file, the `Required changes` item it maps to, and why the change was needed.
### Tests run
The commands run and their real results: pass and fail counts, and any failures.
### Concerns / not verified
Limitations, deviations, and anything not checked: browser behaviour, a device run, live
Gemini, deploy. Uncommitted files that weren't part of this task.
### Next steps
Only if the status is `CONSUMED`, suggest these. You can't run them yourself: they are
manual-only.

1. `/local-test <handoff_id>`: start the app from this branch's checkout and verify the change in Chrome.
2. `/review-change`: review the branch's changes.
