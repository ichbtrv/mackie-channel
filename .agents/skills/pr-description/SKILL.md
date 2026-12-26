---
name: pr-description
description: Write or update a pull request description from the real diff - the problem, a flat list of changes, and how it was verified. Use when opening a PR, when its description is missing or out of date, or when asked to summarize a branch for reviewers.
---

# Write a pull request description

A reviewer should know why the change exists, what to look at and how far to trust it before they open the diff.

The rules for PRs are in `AGENTS.md`, under "Pull requests" and "Git rules". Read them first. If they disagree with this file, they win.

## 1. Read the change

1. Find the base branch: `gh pr view --json baseRefName,title,body` if the PR exists, otherwise the repo's default branch (`gh repo view --json defaultBranchRef`).
2. Run `git fetch origin <base>`, then read `git log origin/<base>..HEAD` and `git diff origin/<base>...HEAD`. Describe what the diff does, not what the commits say they did.
3. Read the linked issue, if there is one.
4. When you update a description, keep what a person added: screenshots, notes, ticked boxes.

## 2. Write it

If the project has a pull request template, usually `.github/pull_request_template.md`, fill in its sections and keep its headings. Otherwise use these three:

**Problem.** What was wrong or missing, and for whom, in a sentence or two. For a bug, say what happened before and what happens now. Link the issue: `Closes #12` if this finishes it, `Relates to #12` if not.

**Change.** One sentence on the approach, then a flat list of what a reviewer has to know:

- Start with what people outside the code can see: APIs, commands, flags, config, defaults, output.
- Mark a breaking change with `Breaking:` and say what to do about it.
- One change per bullet, naming the thing that changed. Give the reason only when it isn't obvious.
- Leave out file lists, a history of the commits, and refactors that change nothing for a reader.
- Name what you left out on purpose, if a reviewer would expect it.

**Verification.** What you did to check it and what you saw: the command, the repro before and after, the screen you opened. "Tests pass" alone isn't verification. Say what you couldn't check. Never claim a check you didn't run.

Keep it short. A one-line fix needs a few lines.

## 3. Check it

- Every claim is true of the current diff.
- The title follows the commit rules in `AGENTS.md` and names the outcome, not the activity.
- There are no secrets, local paths or private links in it.

## 4. Hand it over

Give the developer the title and body. Open or edit the PR only if they asked for that. Then write the body to a temporary file outside the repo and pass it with `--body-file`, so the shell can't change it:

```sh
gh pr create --title "<title>" --body-file <file>
gh pr edit <number> --body-file <file>
```
