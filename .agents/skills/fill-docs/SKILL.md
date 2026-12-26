---
name: fill-docs
description: Fill the TODO(maintainer) items in AGENTS.md, README.md and docs/ with the developer - draft from the code, then interview them one topic at a time for what the code can't show. Use right after init-bruv, or when asked to fill, finish or write the project docs or README.
---

# Fill the project docs

`init-bruv` left TODO(maintainer) placeholders in `AGENTS.md`, `README.md` and `docs/`. Fill them with the developer: take what the code can tell you from the code, and ask the developer only for what the code can't show.

## 0. Know where you are

If the prompt that started you says that `init-bruv` started this session, it takes care of git after the session ends. Don't stage, commit or push, and stay on the current branch.

Otherwise the git hooks block commits on a protected branch. If `git branch --show-current` prints one and the repo has commits, run `git switch -c docs/fill-docs` before you write anything.

## 1. Read before you ask

1. List the open items with `init-bruv doctor`, or `grep -rn "TODO(maintainer)" AGENTS.md README.md docs`. Hits inside backticks are quoted in instructions, not work to do.
2. Read the code, manifests, scripts, configs and CI files. Find the language, framework, commands, folder layout, services and env var names.
3. Sort each TODO into one of two groups:
   - **The code can confirm it:** commands, scripts, ports, env var names, folder layout, components, test setup, how to install and run it. Write a draft now.
   - **Only the developer knows it:** who the project is for, principles, non-goals, hazards, past regressions, where work is tracked, names of the maintainers and users.

Never ask a question the code already answers. Never write behavior you didn't confirm.

## 2. Interview one topic at a time

Go in this order, and skip any topic with no open TODOs:

1. **Purpose** (`docs/PROJECT.md`): who uses mackie-channel, what for, and what it deliberately doesn't do.
2. **Principles** (`AGENTS.md`, "What makes mackie-channel special?"): the few things it never compromises on and what each rules out. Also surfaces and platforms.
3. **People and vocabulary:** who "we" and "user" are in AGENTS.md "Terminology", and the domain terms for `docs/internals/00_glossary.md`.
4. **Hazards** (AGENTS.md "Ways to hurt yourself"): destructive mistakes that are easy to make here, and the safe alternative to each.
5. **Architecture** (`docs/internals/01_architecture.md`): confirm your draft of the components and data flow, then ask for the key decisions and traps.
6. **Working on it** (`docs/internals/02_testing.md`, `03_scripts.md`, `docs/operations/00_development.md`, AGENTS.md "Verifying", "Dev servers and test data", "Plans and work artifacts", "Repository layout"): confirm your drafts, and ask only for the gaps. Delete the AGENTS.md "Security" rules that have no matching surface in the code.
7. **README and user help** (`README.md`, `docs/user/README.md`): what people can do with mackie-channel, how they install and start it. Skip the user guide if the project has no end users.

For each topic:

- Ask at most three questions in a round. Use your harness's question tool if it has one; otherwise ask in plain text.
- Lead with a concrete draft from the code and ask the developer to confirm or correct it. Ask open questions only when you have nothing to draft from.
- Offer "skip for now" and "doesn't apply". On skip, keep the TODO. On doesn't apply, delete the section.
- Write the answers into the files before you move on to the next topic, so an interrupted session keeps its progress.

## 3. Write it well

- Replace each TODO(maintainer) line with the answer. Keep the developer's facts and tighten their wording.
- Keep `AGENTS.md` short. Every line should prevent a mistake an agent would otherwise make. Put background in `docs/PROJECT.md` or `docs/internals/`.
- `README.md` is for a human arriving at the repo: what it is in a sentence or two, how to install and run it, and links into `docs/`. Agent rules stay in `AGENTS.md`.
- The glossary lives only in `docs/internals/00_glossary.md`. Never create a root `GLOSSARY.md`.
- If an area has decisions or traps worth their own doc, add `docs/internals/NN_<area>.md`, then add a `<glob> <doc>` rule for its code to `docs/docs-map` and a row to AGENTS.md "Internal docs by area".
- Links between docs are relative repo paths to files that exist.
- Keep the `description` in each page's frontmatter true to what the page now covers. A new page needs one too, and a link from another doc.

## 4. Hand back

1. Run `init-bruv doctor` if it's installed, and fix every ✗ it reports.
2. Tell the developer which files you changed and list the TODO(maintainer) items left open.
3. If `init-bruv` started this session, ask the developer to quit it now. Then `init-bruv` makes the first commit of a new repo, or shows the command that commits everything in a repo with history. Tell them to start other work after that, because files changed in this session count as part of the setup.
4. Otherwise ask the developer whether to commit. If they agree, `git add` only the files you changed or created, and name the same files after `--`: `git commit -m "docs: fill project docs from the code" -- <files>`. Without the names, `git commit` also takes whatever the developer had staged. Push or open a pull request only if the developer asks.

## When nobody can answer

In a run without a developer to ask (for example `claude -p` or `codex exec`), skip the interview and don't commit. Write what the code confirms. Delete a section only when the code shows that it doesn't apply, such as ports in a library. Keep the section and its TODO(maintainer) for everything else, and end your reply with the questions you would have asked, each with your best guess, so the developer can review the diff and fill the gaps.
