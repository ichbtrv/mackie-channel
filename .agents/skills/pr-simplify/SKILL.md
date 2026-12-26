---
name: pr-simplify
description: Take a fresh look at a branch or PR and make its production code smaller without changing what it does - simpler design, one path instead of two, no dead code, no weak tests. Use when asked to simplify, slim down or clean up a branch or PR.
---

# Simplify a branch

Code that grew over several rounds keeps the shape of those rounds. Look at what the branch has to achieve, and ask what you would write if you started today.

**This pass must reduce production code.** If an idea doesn't remove more production lines than it adds, drop it. Shorter lines or denser code don't count: the reader has to have less to understand.

Read `AGENTS.md` first, above all "Taste". It holds the rules; this file is only the procedure.

## Report or apply

- **Report:** look and list findings, change nothing. Use it when asked for ideas, or when another skill asks for a report.
- **Apply:** do the whole procedure. This is the default.

## 1. Get fresh eyes

If you wrote the branch in this session, you will defend its design. Start a reviewer that can't see this conversation, if your harness has subagents. Give it the branch, the base and this file, ask for a report, and leave out your reasoning.

If you can't start one, do it yourself in this order: write down what the branch must achieve from the issue and the tests alone, sketch the smallest design that does it, and only then open the diff and compare.

## 2. Measure

Find the base branch (`gh pr view --json baseRefName`, or the default branch) and run `git fetch origin <base>`. Then:

```sh
git diff --numstat "$(git merge-base origin/<base> HEAD)"
git status --short
```

The diff includes uncommitted work. `git status` shows new files it misses. Add up production, test and docs lines separately, without lockfiles and generated files. Start with the biggest production files.

## 3. Look for

1. **A simpler design.** Flags, modes, wrappers and state that exist only because requirements came one at a time.
2. **Two ways to do one thing.** A new helper for something the repo already has, or branches that differ in a detail. Merge them only if they would always change together.
3. **Dead code.** Unused options and exports, checks for what can't happen, and old paths this branch replaced. Search the whole repo for callers, including config, scripts and docs, before you call something dead.
4. **Weak tests.** Judge the tests this branch adds by the bar in `docs/internals/02_testing.md`, with the `test-audit` skill if the project has it.

Stay inside the branch. Report a problem in older code; don't fix it here.

## 4. Decide

For each finding, note where it is, the evidence, the smaller version, and roughly how many lines it saves. Then check it against the code yourself, even if a reviewer reported it.

- **Do it** when behavior stays the same and production code shrinks. Weak tests may go even if production code stays the same.
- **Leave it** when it is about style or naming, moves code around, or removes a guard, an error message or a test that catches something real.
- **Ask** when it changes a public API, a file format, or anything a user can see.

In report mode, stop here and return the findings, largest saving first. If the branch is already as small as it should be, say so. That is a good result.

## 5. Apply and prove it

1. Make one simplification at a time, and run the tests that cover it.
2. Run the commands under "Verifying" in `AGENTS.md`.
3. If you changed how the logic works, and didn't only delete, have a fresh reviewer look for changed behavior. If you can't start one, reread the whole diff with only that question in mind.
4. Measure again. If production code didn't shrink, undo your own edits by hand. Never use `git checkout .`, `git stash` or `git reset --hard`: the worktree may hold the developer's work.

## 6. Hand back

Say what you simplified, production and test lines before and after, what you left alone and why, and how you verified it. Commit or push only if the developer asked.
