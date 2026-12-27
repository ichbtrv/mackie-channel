---
description: Build the web app with Vite and pnpm, bundle the AudioWorklet from ES modules, run the TypeScript cores directly in Node, and share one solver.
issue: https://github.com/ichbtrv/mackie-channel/issues/8
status: accepted
last_updated: 2026-12-26
---

# 0001. Web toolchain

## Context

The cores, scripts and pages move to TypeScript ([#8](https://github.com/ichbtrv/mackie-channel/issues/8)), and one React 19 and Tailwind CSS app replaces both pages ([#9](https://github.com/ichbtrv/mackie-channel/issues/9)). Those choices are made. This ADR settles how the code is built, loaded and checked.

- **The worklet is the main risk.** The pages build it from `factory.toString()`, so a core can't import anything, and a helper added by a compiler breaks it only in the browser. The pages then catch the error and fall back to a ScriptProcessor, which hides the break.
- **The sound must not change.** Renders stay byte-identical, and the order of floating-point operations is shared with the C++ twins.
- **GitHub Pages is off for this fork.** Existing `circuits.html` links point to upstream's site, which we can't redirect.

## Decision

| Point | Choice |
| --- | --- |
| Bundler | Vite, with its React and Tailwind plugins |
| Package manager | pnpm, with a committed lockfile and its version pinned in `package.json` |
| Worklet | Its own ES module entry, imported with `?worker&url` |
| Node scripts | Node runs the `.ts` files itself, from 24.12 |
| Solver | One shared module: the Mackie solver plus the triode |
| Type check | `tsc` in CI, with a stricter pass for the cores |

**Worklet.** The cores become ES modules. A worklet file imports them and registers the processor, and Vite bundles it into one self-contained script. The app passes that script's URL to `addModule()`. Nothing calls `toString()` on code, and the cores drop their `factory` export. The ScriptProcessor fallback goes too: if the worklet can't load, the app says why.

**Pages.** A GitHub Actions workflow builds the site and deploys it from `main`. Asset paths are relative (`base: './'`), so the site works under any repo name. `circuits.html` becomes a static page that redirects to the app. The manifest and its icons are copied unprocessed, because Vite renames the manifest and breaks its relative icon paths.

**Scripts.** `node tools/test.ts` works with nothing installed, and `plugin/tools/jsrender.ts` loads the same core files. The scripts become ES modules. Imports name the `.ts` extension, and enums, namespaces with code and parameter properties are out, because Node only strips types. `erasableSyntaxOnly` makes `tsc` reject them.

**Type check.** CI runs `tsc` and the Vite build on every pull request. The second `tsc` pass covers only the cores, without DOM or Node types, so a core that touches either fails.

### One solver

The two JS solvers differ in four ways:

| Difference | Effect on the output |
| --- | --- |
| Only the colour copy has the triode | None for circuits without one |
| Only the Mackie copy skips exact zeros in its matrix products | None: the other terms are summed in the same order |
| Only the Mackie copy has an adjustable Newton tolerance | None: its default is the colour copy's fixed `1e-18` |
| Op-amp models are looked up by name in each core's own table | None, once the netlist passes the model itself |

The C++ twins already share one solver of this shape. Each core keeps its own parts, circuits, tables and oversampler.

## Boundaries and invariants

- The cores and solver import only each other. They use no DOM, Web Audio or Node API.
- Only the worklet entry runs a core on audio. The app holds no DSP.
- React, Tailwind and Vite never reach the scripts or the plugin.
- A migration step is done when its renders match those of the commit before it, on the same machine and Node version. Hashes aren't committed, because math functions differ between JavaScript engines.

## Migration

Each step is one pull request that leaves `main` working. Changes already in progress on the cores and pages land first.

1. **Render check.** Add a script that prints a hash for each circuit, Quality, Drive and Drive glide. It runs on today's code.
2. **ES modules and Vite, still JavaScript.** Convert the cores, scripts and `jsrender` together, load both current pages through Vite with the bundled worklet, and add the CI build and Pages workflow. This tests the main risk alone.
3. **TypeScript.** Rename and type the cores and scripts, and add the type check.
4. **Shared solver.** Remove the colour copy.
5. **The app (#9).** Add React and Tailwind, replace both pages, and turn `circuits.html` into the redirect.

Steps 2 to 4 must print the same hashes and leave the null test's results unchanged. After steps 2 and 5, also play a sample in a browser, because the hashes don't cover the worklet.

## Evidence

A throwaway prototype used the real cores, converted by script with type checking off, on Vite 8.4, TypeScript 7.1 and Node 26.15.

- **Renders:** 340 renders matched byte for byte between today's cores, ES modules with separate solvers, and the shared solver. They cover the start of all four samples, every circuit, five oversampling or Quality settings for the Mackie and four for the others, four Drive values and a glide. The shared solver also matched today's on Node 24.14 in a smaller test.
- **Worklet:** in Chrome 159, WebKit 27.2 and Firefox 162, the bundled worklet matched today's `toString()` worklet sample for sample. That was one setting per circuit, on both the dev server and a minified build served under `/mackie-channel/`.
- **Engines differ:** the same Mackie render differed from Node in 45 to 216 of 19,200 samples, by at most 8.4e-7. Today's worklet differs in the same way.

Not proven: how much work the types are, the Pages deployment, and the solver's sub-step fallback, which no render reached. Speed showed no clear change, but the machine was too busy to measure it well. Measure it in step 4.

## Alternatives

- **esbuild with the Tailwind CLI:** fewer packages, but we would write the dev server, HTML and asset handling that Vite includes.
- **npm, Yarn or Bun:** the maintainer chose pnpm. npm comes with Node, so it would have been one tool less to install.
- **Keep `factory.toString()`:** rules out imports, and so a shared solver, and depends on what the compiler emits.
- **Vite's plain `?url` import for the worklet:** in the prototype it shipped the raw TypeScript, with its imports unresolved.
- **`tsx`, or compiling before running scripts:** adds a dependency or a build step to every measurement and null test.
- **Separate solver copies:** protected the Mackie core from the colour work, but every solver fix must be made twice, and the C++ already shares one.
- **Convert everything in one pull request:** a changed render could come from any part of it.

## Consequences

- A solver change is made once in JS and once in C++, and now affects every circuit, so check them all.
- The pages need pnpm, `pnpm install`, and a dev server or a build. Serving the repo root no longer works.
- The scripts and null test still need only Node, but now 24.12 or newer.
- The app needs HTTPS or `localhost`, because browsers offer AudioWorklet only there. Opening it over plain HTTP from another device won't play.
- The browser floor becomes Tailwind 4's: Chrome 111, Safari 16.4 and Firefox 128.
- The Pages source has to be GitHub Actions. That is a repo setting, which no file shows.
