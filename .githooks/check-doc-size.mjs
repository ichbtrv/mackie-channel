#!/usr/bin/env node
// managed by init-bruv v8 — do not edit
/**
 * Keeps every page under `docs/` small enough for a coding agent to read in one
 * tool call. Agents cut off long output, so the end of a longer page may never
 * be read, and nothing says so. Set the limit with `docsMaxBytes` in
 * .init-bruv.yaml.
 *
 *   node .githooks/check-doc-size.mjs          staged pages the commit makes too long
 *   node .githooks/check-doc-size.mjs --all    every tracked page
 */
import {
  isMerging,
  isPage,
  parseAll,
  plural,
  report,
  runCheck,
  validateRepo,
} from "./check-lib.mjs";

const NAME = "check-doc-size";
const MAX_BYTES = Number("20000");
const HELP = `Every page under docs/ must be at most ${MAX_BYTES} bytes, so an agent can read all of it in one go.`;

/** `tree` is `{ files: Set<string>, read(path): string }`, with paths relative to the repo root. */
export function validateDocSizes(tree, maxBytes) {
  const pages = [...tree.files].filter(isPage);
  const failures = pages
    .filter((file) => Buffer.byteLength(tree.read(file).replaceAll("\r\n", "\n")) > maxBytes)
    .map((file) => ({
      file,
      issue: `over ${maxBytes} bytes. Shorten it or split it into focused pages`,
    }));
  return { failures, checkedCount: pages.length };
}

function main(argv) {
  const all = parseAll(NAME, argv);
  if (!all && isMerging()) return 0;
  const { failures, checkedCount } = validateRepo(
    (tree) => validateDocSizes(tree, MAX_BYTES),
    isPage,
    all,
  );
  return report(NAME, failures, {
    ok: all && `${plural(checkedCount, "page")} checked (limit ${MAX_BYTES} bytes).`,
    help: HELP,
  });
}

await runCheck(NAME, import.meta.url, main);
