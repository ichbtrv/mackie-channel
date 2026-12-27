---
description: How to install, run and troubleshoot the project locally.
---

# Local development

## Prerequisites

- **Web pages:** Node, a browser and [pnpm](https://pnpm.io/installation). pnpm switches itself to the version in `package.json`.
- **Scripts:** Node 24.12 or newer. The null test needs [the version it was matched to](../../plugin/README.md#constraints--traps).
- **Plugin:** macOS on Apple silicon, CMake 3.22 or newer, a C++17 compiler and JUCE 8.0.10 in `~/Developer/Plugins/JUCE`.
- **Plugin picture:** Python 3, only to rebuild it.

## Install

Only the web pages and the type check need this:

```sh
pnpm install
```

## Running

```sh
pnpm dev
```

| Page | URL |
| --- | --- |
| Mackie channel | `http://localhost:5173/` |
| Colour circuits | `http://localhost:5173/circuits.html` |

If that port is taken, Vite uses the next one and prints it. Opening the HTML files directly, or serving the repo root with another server, doesn't work.

`pnpm build` writes the site to `dist/`, and `pnpm preview` serves it. [`pages.yml`](../../.github/workflows/pages.yml) builds every pull request, and deploys `main` to GitHub Pages.

To build the plugins, follow the [plugin README](../../plugin/README.md#build). The build doesn't install them unless you turn on `COLOURBOX_INSTALL`.

## Sample audio

The four WAV files in `samples/` are committed and load from the buttons on each page. You can also drop your own file on a page; it stays in the browser.

## Environment variables

All optional. Only scripts and debugging use them.

| Name | Purpose | Read by |
| --- | --- | --- |
| `AUTOLEVEL` | `0` turns auto level off | `render.ts`, `colour-render.ts` |
| `MIXER` | Picks the Mackie: `vlz` or `vlzpro` (the default) | The Mackie scripts in `tools/`, `jsrender.ts`, `corerender` |
| `QUALITY` | Picks a Quality preset. The colour scripts take only `lite` or `lite2` | `colour-*.ts`, `vst3null` |
| `CIRCUIT` | Picks a circuit | `plugin/tools/` |
| `DRIVES`, `VERBOSE` | Drive settings to measure; print every row | `quality.ts` |
| `AMP` | Test signal level in volts | `lin.ts` |
| `SR` | Sample rate of the raw input | `corerender`, `jsrender.ts` |
| `VST3` | Path of the plugin to test. `nulltest.sh` sets it | `vst3null` |
| `LIVE` | `1` runs the plugin as if played live | `vst3null` |
| `RIGHT`, `OUT_RIGHT`, `CHANNELS`, `SWITCH` | The right channel's files, a mono bus, and changes in mid-stream | `vst3null` |
| `MIXERS`, `SAMPLES`, `PARTS` | Run only part of the null test | `nulltest.sh` |
| `BUILD`, `CONFIG` | Another build folder and configuration to test | `nulltest.sh` |
| `COLOURBOX_READY_FILE` | File the editor writes once its picture is drawn | Plugin |

## Git hooks

After a fresh clone, turn on the repo's git hooks:

```sh
git config core.hooksPath .githooks
```

This turns off any hooks you already have in `.git/hooks`. To keep those, run `init-bruv doctor` instead, which shows how to run both.

## Troubleshooting

- **The page says the circuit didn't load.** The message holds the browser's reason. Browsers offer AudioWorklet only over HTTPS or on `localhost`, so plain HTTP from another device doesn't work.
- **The buttons on a page do nothing.** It was opened as a local file or from another server. Run `pnpm dev`.
- **CMake can't find JUCE.** Pass `-DJUCE_DIR=/path/to/JUCE`.
- **The null test shows a residual after a JS change.** The C++ twin is missing the change, or the plugin wasn't rebuilt.
- **The browser drops out at high Drive.** Pick a lower Quality on `index.html`. `circuits.html` has no Quality control, so lower Drive there or pick another circuit: the Mackie costs the most. Bright, hard-driven audio costs the most CPU.
