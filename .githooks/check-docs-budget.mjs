#!/usr/bin/env node
// managed by init-bruv v8 — do not edit
/**
 * A bug fix or internal change restores or keeps documented behavior, so it may
 * rewrite docs but not grow them. This check compares the doc lines such a
 * commit adds with the ones it removes, in `docs/`, README.md and AGENTS.md.
 * The commit type says what kind of change it is.
 *
 *   node .githooks/check-docs-budget.mjs --staged <commit header>    staged changes (commit-msg hook)
 *   node .githooks/check-docs-budget.mjs --all                       each commit since the base branch (CI)
 *
 * The base is CHECK_BASE, or the pull request's base on GitHub. Without either
 * there is nothing to compare with, so --all checks nothing.
 */
import { git, hasCommits, isMerging, plural, report, runCheck, tryGit } from "./check-lib.mjs";

const NAME = "check-docs-budget";
const BUDGET_TYPES = "fix refactor perf test build ci chore".split(" ");
const DOCS = ["docs/*.md", "README.md", "AGENTS.md"];
const USAGE = `Usage: node .githooks/${NAME}.mjs --staged <commit header> | --all`;
const HELP = `A fix or an internal change may rewrite docs but not grow them. Do one of these:
  - Remove the added lines.
  - If the change adds something users can rely on, it is a 'feat'. If it only changes docs, it is 'docs'.
  - If the lines are needed, say why in a trailer of the commit message:
      Docs-Skip: the fix needs a new troubleshooting entry`;

/** The doc lines each file gains in a `git diff` range, negative when it loses some. */
export function measureDocsGrowth(range) {
  return git(["diff", "--numstat", "--no-renames", "-z", ...range, "--", ...DOCS])
    .toString()
    .split("\0")
    .filter(Boolean)
    .map((row) => {
      const [added, deleted, path] = row.split("\t");
      return { path, delta: (Number(added) || 0) - (Number(deleted) || 0) };
    });
}

/** Why a change breaks the budget, or undefined when it keeps to it. */
export function docsBudgetIssue(header, growth) {
  const type = header.match(/^([a-z]+)(\([^()]+\))?!?: /)?.[1];
  if (!BUDGET_TYPES.includes(type)) return undefined;
  const total = growth.reduce((sum, { delta }) => sum + delta, 0);
  if (total <= 0) return undefined;
  const top = growth
    .filter(({ delta }) => delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 5)
    .map(({ path, delta }) => `\n      +${delta} ${path}`);
  return `a '${type}' commit grows the docs by ${plural(total, "line")}:${top.join("")}`;
}

function checkStaged(header) {
  if (!hasCommits() || isMerging()) return [];
  const issue = docsBudgetIssue(header, measureDocsGrowth(["--cached"]));
  return issue ? [{ file: "staged changes", issue }] : [];
}

function commitsSince(base) {
  if (tryGit(["merge-base", base, "HEAD"]) === undefined) {
    throw new Error(
      `needs the history back to ${base}. In GitHub Actions, set fetch-depth: 0 on actions/checkout`,
    );
  }
  return git(["log", "--no-merges", "--format=%H%x09%P%x09%B%x00", `${base}..HEAD`])
    .toString()
    .split("\0")
    .map((entry) => {
      const [id, parent, ...message] = entry.trim().split("\t");
      return { id, parent, message: message.join("\t") };
    })
    .filter(({ parent }) => parent);
}

function checkBranch(commits) {
  return commits
    .filter(({ message }) => !/^Docs-Skip:\s*\S/m.test(message))
    .flatMap(({ id, parent, message }) => {
      const issue = docsBudgetIssue(message, measureDocsGrowth([parent, id]));
      return issue ? [{ file: id.slice(0, 8), issue }] : [];
    });
}

function main([mode, header, ...rest]) {
  if (mode === "--staged" && header !== undefined && rest.length === 0) {
    return report(NAME, checkStaged(header), { help: HELP });
  }
  if (mode !== "--all" || header !== undefined) throw new Error(USAGE);
  const base =
    process.env.CHECK_BASE ||
    (process.env.GITHUB_BASE_REF && `origin/${process.env.GITHUB_BASE_REF}`);
  if (!base) {
    console.log(`[${NAME}] skipped: no base branch to compare with.`);
    return 0;
  }
  const commits = commitsSince(base);
  return report(NAME, checkBranch(commits), {
    ok: `${plural(commits.length, "commit")} since ${base} checked.`,
    help: HELP,
  });
}

await runCheck(NAME, import.meta.url, main);
