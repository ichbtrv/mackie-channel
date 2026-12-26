#!/usr/bin/env node
// managed by init-bruv v8 — do not edit
/**
 * Shared by the Node checks beside it: reading the repo through git, matching
 * globs, and one way to report. Running it does nothing.
 *
 * A check is a script of its own with a pure, exported validator that returns
 * `{ failures, checkedCount }`, where a failure is `{ file, line?, issue }`,
 * and a small `main` that reads the repo and reports.
 */

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const git = (args, input) =>
  execFileSync("git", args, { input, maxBuffer: Infinity, stdio: ["pipe", "pipe", "pipe"] });

export function tryGit(args) {
  try {
    return git(args).toString().trim();
  } catch {
    return undefined;
  }
}

export const hasCommits = () => Boolean(tryGit(["rev-parse", "-q", "--verify", "HEAD"]));
// A merge brings in changes that are already committed elsewhere. CI checks the result.
export const isMerging = () => Boolean(tryGit(["rev-parse", "-q", "--verify", "MERGE_HEAD"]));

/**
 * The files of the index, or of a commit. Content comes from git, so unstaged edits never count.
 * `prefetch` picks the paths to read in one go; any other is read when asked for.
 */
export function gitTree(prefetch, commit) {
  const listing = commit ? git(["ls-tree", "-r", "-z", commit]) : git(["ls-files", "-s", "-z"]);
  const entries = listing
    .toString()
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const tab = entry.indexOf("\t");
      const [mode, ...ids] = entry.slice(0, tab).split(" ");
      return { mode, id: ids.find((id) => id.length >= 40), path: entry.slice(tab + 1) };
    });
  const isFile = ({ mode }) => mode !== "160000";
  const wanted = entries.filter((entry) => isFile(entry) && prefetch(entry.path));
  const blobs = git(["cat-file", "--batch"], wanted.map(({ id }) => `${id}\n`).join(""));
  const content = new Map();
  let at = 0;
  for (const { path } of wanted) {
    const start = blobs.indexOf("\n", at) + 1;
    const end = start + Number(blobs.subarray(at, start).toString().trim().split(" ")[2]);
    content.set(path, blobs.subarray(start, end).toString());
    at = end + 1;
  }
  const ids = new Map(entries.filter(isFile).map(({ path, id }) => [path, id]));
  return {
    files: new Set(entries.map(({ path }) => path)),
    submodules: entries.filter((entry) => !isFile(entry)).map(({ path }) => path),
    symlinks: new Set(entries.filter(({ mode }) => mode === "120000").map(({ path }) => path)),
    read: (path) => {
      if (!content.has(path))
        content.set(path, ids.has(path) ? git(["cat-file", "blob", ids.get(path)]).toString() : "");
      return content.get(path);
    },
  };
}

/** Reads JSON, allowing the comments and trailing commas of a tsconfig. */
export function parseJson(text) {
  try {
    const plain = text
      .replace(/("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, string) => string ?? "")
      .replace(/,(\s*[}\]])/g, "$1");
    return JSON.parse(plain);
  } catch {
    return undefined;
  }
}

/** The value for `path` in a map whose keys may hold one `*`, as in package.json exports and tsconfig paths. */
export function matchPattern(map, path) {
  if (path in map) return { value: map[path], star: "" };
  const patterns = Object.keys(map)
    .filter((key) => key.includes("*"))
    .sort((a, b) => b.indexOf("*") - a.indexOf("*"));
  for (const pattern of patterns) {
    const [before, after] = pattern.split("*");
    if (
      path.length < before.length + after.length ||
      !path.startsWith(before) ||
      !path.endsWith(after)
    )
      continue;
    return { value: map[pattern], star: path.slice(before.length, path.length - after.length) };
  }
  return undefined;
}

/** The first file a package.json export or import leads to, preferring types. */
export function pickTarget(target) {
  if (typeof target === "string") return target;
  if (typeof target !== "object" || target === null) return undefined;
  const options =
    "types" in target ? [target.types, ...Object.values(target)] : Object.values(target);
  for (const option of options) {
    const picked = pickTarget(option);
    if (picked) return picked;
  }
  return undefined;
}

// Shell `case` semantics: `*` and `?` also match `/`.
export function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") out += ".*";
    else if (c === "?") out += ".";
    else if (c === "\\" && i + 1 < glob.length) out += escape(glob[++i]);
    else if (c === "[") {
      const end = glob.indexOf("]", i + 2);
      if (end === -1) {
        out += "\\[";
        continue;
      }
      let body = glob.slice(i + 1, end);
      if (body.startsWith("!")) body = `^${body.slice(1)}`;
      out += `[${body.replaceAll("\\", "\\\\")}]`;
      i = end;
    } else out += escape(c);
  }
  return new RegExp(`^${out}$`);
}

function escape(c) {
  return c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

export const isPage = (file) => file.startsWith("docs/") && file.endsWith(".md");
export const isDoc = (file) => isPage(file) || file === "README.md" || file === "AGENTS.md";

export const plural = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** Whether `--all` was passed. Checks that take no other option share this. */
export function parseAll(name, argv) {
  if (argv.length > 1 || (argv.length === 1 && argv[0] !== "--all")) {
    throw new Error(
      `unknown arguments "${argv.join(" ")}". The header of .githooks/${name}.mjs lists the options`,
    );
  }
  return argv.length === 1;
}

/**
 * Validates every tracked file with `all`. Otherwise validates what is staged
 * and leaves out the failures `HEAD` already has, so a commit answers only for
 * what it adds.
 */
export function validateRepo(validate, isInput, all) {
  const result = validate(gitTree(isInput));
  if (all || !hasCommits()) return result;
  const keyOf = ({ file, issue }) => `${file}\0${issue}`;
  const known = new Set(validate(gitTree(isInput, "HEAD")).failures.map(keyOf));
  return { ...result, failures: result.failures.filter((failure) => !known.has(keyOf(failure))) };
}

/** Prints the outcome of a check and returns its exit code. `ok` is left out to stay silent. */
export function report(name, failures, { ok, help }) {
  if (failures.length === 0) {
    if (ok) console.log(`[${name}] ok — ${ok}`);
    return 0;
  }
  console.error(`[${name}] FAIL\n`);
  for (const { file, line, issue } of failures) {
    console.error(`  ${line ? `${file}:${line}` : file}\n    → ${issue}\n`);
  }
  console.error(help);
  return 1;
}

/** Runs `main` from the repo root when `moduleUrl` is the script being run, and not when it is imported. */
export async function runCheck(name, moduleUrl, main) {
  if (!process.argv[1] || realpathSync(process.argv[1]) !== realpathSync(fileURLToPath(moduleUrl)))
    return;
  try {
    process.chdir(git(["rev-parse", "--show-toplevel"]).toString().trim());
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`[${name}] ${error instanceof Error ? error.message : error}`);
    process.exitCode = 2;
  }
}
