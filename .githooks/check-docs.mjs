#!/usr/bin/env node
// managed by init-bruv v8 — do not edit
/**
 * Keeps the docs easy for an agent to find its way in. Choose the checks with
 * `docsChecks` in .init-bruv.yaml:
 *
 *   frontmatter  Every page under `docs/` says in its frontmatter what it
 *                covers, so an agent can pick a page without opening it.
 *   links        Every relative link and `related` entry leads to a file in the
 *                repo, so an agent never follows a dead path.
 *   orphans      Every page is linked from another doc, or nobody finds it.
 *                Only with --all, because the link may come in a later commit.
 *
 *   node .githooks/check-docs.mjs          the failures the staged changes add
 *   node .githooks/check-docs.mjs --all    every failure in the tracked docs
 */
import { posix } from "node:path";
import {
  isDoc,
  isMerging,
  isPage,
  parseAll,
  plural,
  report,
  runCheck,
  validateRepo,
} from "./check-lib.mjs";

const NAME = "check-docs";
const CHECKS = "frontmatter size links budget".split(" ");
const COMMIT_CHECKS = ["frontmatter", "links"];
const HELP = `Every doc must:
  1. Start with frontmatter holding a one-sentence \`description\` (pages under docs/).
  2. Link only to files in the repo.
  3. Be linked from another doc, README.md or AGENTS.md.
Only the checks chosen in \`docsChecks\` apply.`;

// Comments, code spans and code blocks only quote things, such as example links.
export function prose(markdown) {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "")
    .replace(/`[^`\n]*`/g, "code");
}

export function relativeLinks(markdown) {
  return [...prose(markdown).matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)]
    .map((match) => match[1])
    .filter((target) => !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith("#"))
    .map((target) => decode(target.replace(/[#?].*$/, "")));
}

function decode(target) {
  try {
    return decodeURI(target);
  } catch {
    return target;
  }
}

/** The indented lines or inline text of one top-level frontmatter key, without a YAML parser. */
function frontmatterValue(markdown, key) {
  const block = markdown.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m);
  if (block?.index !== 0) return [];
  const lines = block[1].split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^[^\s-]/.test(line));
  const inline = lines[start]
    .slice(key.length + 1)
    .replace(/(^|\s)#.*$/, "")
    .trim();
  const own = /^[>|][+-]?\d?$/.test(inline) ? "" : inline;
  return [own, ...rest.slice(0, end === -1 ? undefined : end)]
    .map((line) => line.trim())
    .filter((line) => line && !/^(""|''|null|~)$/.test(line));
}

const relatedDocs = (markdown) =>
  frontmatterValue(markdown, "related")
    .flatMap((line) => line.replace(/^\[|\]$/g, "").split(","))
    .map((item) =>
      item
        .replace(/\s#.*$/, "")
        .replace(/^\s*-\s+/, "")
        .trim()
        .replace(/^["']|["']$/g, ""),
    )
    .filter((item) => item && !item.startsWith("#"));

const linksOf = (markdown) => [
  ...relativeLinks(markdown),
  ...relatedDocs(markdown).map((path) => `/${path.replace(/^\.?\//, "")}`),
];

/** The repo path a link leads to. It starts with ".." when the link leaves the repo. */
function resolveLink(file, target) {
  const path = target.startsWith("/") ? target.slice(1) : posix.join(posix.dirname(file), target);
  return posix.normalize(path || ".").replace(/(.)\/$/, "$1");
}

function checkFrontmatter(docs) {
  return docs
    .filter(({ file, text }) => isPage(file) && !frontmatterValue(text, "description").length)
    .map(({ file }) => ({
      file,
      issue: "no description in its frontmatter. Say in one sentence what the page covers",
    }));
}

function checkLinks(docs, tree) {
  const paths = new Set([".", ...[...tree.files].flatMap(withParents)]);
  const inSubmodule = (path) => (tree.submodules ?? []).some((dir) => path.startsWith(`${dir}/`));
  return docs.flatMap(({ file, text }) =>
    [...new Set(linksOf(text))]
      .filter((target) => {
        const path = resolveLink(file, target);
        return !paths.has(path) && !inSubmodule(path);
      })
      .map((target) => ({ file, issue: `broken link → \`${target}\` (no such file in the repo)` })),
  );
}

function checkOrphans(docs) {
  const linked = new Set(
    docs.flatMap(({ file, text }) =>
      linksOf(text)
        .map((target) => resolveLink(file, target))
        .filter((path) => path !== file)
        .flatMap((path) => [path, `${path}/README.md`]),
    ),
  );
  return docs
    .filter(({ file }) => isPage(file) && !linked.has(file))
    .map(({ file }) => ({
      file,
      issue: "no other doc links to it. Link it from a doc, README.md or AGENTS.md",
    }));
}

const VALIDATORS = { frontmatter: checkFrontmatter, links: checkLinks, orphans: checkOrphans };

/**
 * `tree` is `{ files: Set<string>, submodules?: string[], read(path): string }`,
 * with paths relative to the repo root. Names in `checks` that belong to
 * another script are ignored.
 */
export function validateDocs(tree, checks) {
  const docs = [...tree.files].filter(isDoc).map((file) => ({ file, text: tree.read(file) }));
  const failures = Object.entries(VALIDATORS)
    .filter(([check]) => checks.includes(check))
    .flatMap(([, validate]) => validate(docs, tree));
  return { failures, checkedCount: docs.length };
}

function withParents(file) {
  const parts = file.split("/");
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

function main(argv) {
  const all = parseAll(NAME, argv);
  if (!all && isMerging()) return 0;
  const checks = all ? CHECKS : CHECKS.filter((check) => COMMIT_CHECKS.includes(check));
  const { failures, checkedCount } = validateRepo((tree) => validateDocs(tree, checks), isDoc, all);
  return report(NAME, failures, {
    ok: all && `${plural(checkedCount, "doc")} validated.`,
    help: HELP,
  });
}

await runCheck(NAME, import.meta.url, main);
