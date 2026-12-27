---
description: What each project script does and when to use it.
---

# Scripts

Plain Node scripts with no dependencies, so they run without `pnpm install`. Run them from the repo root. The ones that check a change are in [Testing](./02_testing.md).

## Common scripts

| Script | What it does | When to use it |
| --- | --- | --- |
| `node tools/render.js in.wav out.wav <drive>` | Renders a file through the Mackie | To listen offline, or to refresh `renders/` |
| `node tools/colour-render.js <model> in.wav out.wav <drive>` | The same for `ts808`, `fuzz` or `tweed` | To listen offline, or to refresh `renders/colour/` |
| `node tools/autolevel.js` | Measures the Mackie auto-level table | After a change to its gain or calibration |
| `node tools/colour-autolevel.js` | Measures the colour circuits' tables | After a change to one of those circuits |
| `node tools/taps.js --write` | Writes `OversamplerTaps.h` from the Mackie core | After a change to the oversampling filter |
| `node tools/bench.js` | Times each Mackie stage alone | When tuning the solver |
| `node tools/render-hash.js` | Prints [hashes of the raw output](./02_testing.md#render-hashes) | Before and after a refactor |
| `node tools/picture-table.js` | Compares the plugin picture's harmonics table with the circuits. `--write vlz` replaces one circuit's part | After a change to a circuit |
| `python3 plugin/web/src/make-graphics.py` | Builds `plugin/web/graphics.html` | After an edit in `plugin/web/src/` |

`tools/dbg*.js`, `dc*.js` and `lin.js` are probes for a single solver problem: convergence, bias point and small-signal gain. The scripts in `plugin/tools/` are described in the [plugin README](../../plugin/README.md#null-test).

## Gotchas

- **The Mackie scripts run the 1604-VLZ Pro** unless you set `MIXER=vlz`.
- **The auto-level scripts only print.** Paste the table into the JS core, then into its C++ twin.
- **The render scripts overwrite** the output file without asking, and write 16-bit mono.
- **`autolevel.js` and `test.js` run without oversampling.** The renders and the plugin don't.
- **`nulltest.sh` tests the VST3 in `plugin/build`,** not an installed one. It doesn't build, so build after every change or it tests the old plugin.
- **Options that aren't arguments are environment variables.** They are listed in [Local development](../operations/00_development.md#environment-variables).
