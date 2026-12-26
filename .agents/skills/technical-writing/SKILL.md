---
name: technical-writing
description: Write, edit or review docs so that every claim matches the source and a reader can act on it. Use when adding or changing pages under docs/ or the README, when a code change makes a doc untrue, or when asked to review or tidy docs. To fill TODO(maintainer) items, use fill-docs.
---

# Write and review docs

Readers, people and agents alike, land in the middle of a page, take what they need and leave. Every claim has to be true, and every section has to make sense by itself.

The rules for docs are in `AGENTS.md`, under "Documentation": what belongs in which folder, when a change needs a doc, links and frontmatter. Read them first. This file is the procedure.

## 1. Decide if and where

- Does this need writing down? Most code changes don't.
- Search `docs/` for a page that already covers it. Change that page before you add one.
- Name the reader and what they want to do. If you have two readers, you probably have two pages.

## 2. Check the facts

Look up every claim before you write it, in this order:

1. The code, its types and its tests.
2. What the program does: run the command, read its `--help`.
3. Config, scripts and CI files.
4. Existing docs, commits and issues. They tell you what someone meant, not what is true now.

Don't write from memory, even about a well-known tool: check the version this project uses. If you can't confirm something, leave it out, or write `TODO(maintainer): <question>`. Don't describe planned behavior as if it exists.

## 3. Write

- **Start with the answer.** The first sentence of a page or section says what it is for or what to do.
- **Put the common case first,** then options, then what can go wrong.
- **Use the reader's words.** For the project's own terms, use the one in `docs/internals/00_glossary.md`, and always the same one.
- **Be plain.** Short sentences, active voice, present tense. Speak to the reader as "you".
- **Be exact.** Copy names, flags and defaults from the source. Say "fails after 30 seconds", not "may take a while".
- **Make examples work.** Run each one, or say which you couldn't run.
- **Say why** where the reason isn't obvious, above all for decisions and traps.
- **Cut** praise, filler, introductions that say what is coming, summaries of what was just said, and words like "simply" and "easily".

When you edit, change what is wrong or unclear and leave good sentences alone. Replace old text; don't add a second version beside it. Keep the writer's meaning, including their doubts.

## 4. Review

Read the whole page from the top, not just your change:

1. **True:** check each claim, command, name and default against its source. In a review, do this first and give the evidence for each problem.
2. **Usable:** could the reader do the task with only this page?
3. **Consistent:** search the other docs for the same fact. Fix what now contradicts it.
4. **Lasting:** remove counts, file lists and descriptions of code that will be wrong in a month. Link to the source.
5. **Findable:** the `description` in the frontmatter says what the page covers, and another page links to it. If you moved or renamed a page or heading, fix the links to it.

## 5. Run the checks

`sh .githooks/run-checks --all` runs the docs checks this project has turned on: descriptions, page size, links, pages nothing links to, and code samples. If one fails, fix the page. Split a page that is too long by reader or task; never raise the limit.

If you changed what a page under `docs/internals/` covers, check that `docs/docs-map` still points the right code at it.

## 6. Hand back

Say which pages you changed and why, how you checked the claims, and what you couldn't confirm. Commit or push only if the developer asked.
