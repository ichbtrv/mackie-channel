---
description: How to install, run and troubleshoot the project locally.
---

# Local development

## Prerequisites

- **Web pages:** a browser and any static file server.
- **Scripts:** Node. No version is pinned.
- **Plugin:** macOS on Apple silicon, CMake 3.22 or newer, a C++17 compiler and JUCE 8.0.10 in `~/Developer/Plugins/JUCE`.
- **Plugin picture:** Python 3, only to rebuild it.

## Install

Nothing to install: there is no `package.json` and there are no dependencies outside the plugin.

## Running

Serve the repo root, then open the page:

```sh
python3 -m http.server 8000
```

| Page | URL |
| --- | --- |
| Mackie channel | `http://localhost:8000/` |
| Colour circuits | `http://localhost:8000/circuits.html` |

Any port works. To build the plugins, follow the [plugin README](../../plugin/README.md#build). The build doesn't install them unless you turn on `COLOURBOX_INSTALL`.

## Sample audio

The four WAV files in `samples/` are committed and load from the buttons on each page. You can also drop your own file on a page; it stays in the browser.

## Environment variables

All optional. Only scripts and debugging use them.

| Name | Purpose | Read by |
| --- | --- | --- |
| `AUTOLEVEL` | `0` turns auto level off | `render.js`, `colour-render.js` |
| `MIXER` | Picks the Mackie: `vlz` or `vlzpro` (the default) | The Mackie scripts in `tools/`, `jsrender.js`, `corerender` |
| `QUALITY` | Picks a Quality preset | `colour-*.js`, `vst3null` |
| `CIRCUIT` | Picks a circuit | `plugin/tools/` |
| `DRIVES`, `VERBOSE` | Drive settings to measure; print every row | `quality.js` |
| `AMP` | Test signal level in volts | `lin.js` |
| `SR` | Sample rate of the raw input | `corerender`, `jsrender.js` |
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

- **A sample button says it couldn't load.** The page was opened as a local file. Serve it, or drop a WAV on the page.
- **CMake can't find JUCE.** Pass `-DJUCE_DIR=/path/to/JUCE`.
- **The null test shows a residual after a JS change.** The C++ twin is missing the change, or the plugin wasn't rebuilt.
- **The browser drops out at high Drive.** Pick a lower Quality on `index.html`. `circuits.html` has no Quality control, so lower Drive there or pick another circuit: the Mackie costs the most. Bright, hard-driven audio costs the most CPU.
