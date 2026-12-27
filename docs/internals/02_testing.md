---
description: What to test, how to prove a fix, and which commands to run.
---

# Testing

There is no test runner or linter. CI runs the type check and builds the web app. The other checks are scripts that print measurements. **Apart from `taps.ts`, they exit 0 whatever the numbers say** (`nulltest.sh` fails only on its `rejoin` check, and `render-hash.ts` only on a missing sample, an error in a core, or NaN or Infinity in the output), so read the output and compare it with a run from before your change.

## Commands

| Command | Use it for |
| --- | --- |
| `pnpm typecheck` | A wrong option, Quality, mixer, circuit or part name, and a core that uses a DOM or Node API. It covers the web app too. Needs `pnpm install` |
| `node tools/unit.ts` | The solver on tiny circuits: an inverting amp and a PNP bias point. The PNP reads 0.76 V, although the script says to expect about 0.65 |
| `node tools/test.ts` | Mackie gain against theory, and distortion, at several Drive settings. Gain falls short of theory where the signal clips |
| `node tools/eq.ts` | EQ and lo cut frequency response |
| `node tools/slew.ts` | Clicks when Drive jumps |
| `node tools/quality.ts` | Each Quality preset against the 4x reference, and its speed |
| `node tools/colour-thd.ts` | Gain and harmonics of the colour circuits |
| `node tools/render-hash.ts` | One hash of the raw output per circuit, Quality and Drive. For a change that must not alter the sound. See [Render hashes](#render-hashes) |
| `node tools/clamp-diodes.ts` | Whether the CR1604-VLZ's clamp diodes, which the model leaves out, would conduct |
| `node tools/taps.ts` | The oversampling filter taps are the same in both JS cores and the C++. Exits 1 if they aren't |
| `plugin/tools/nulltest.sh` | The VST3 in `plugin/build` against the JS cores. Needs a [plugin build](../../plugin/README.md#build) first |

The Mackie scripts measure the 1604-VLZ Pro. Set `MIXER=vlz` for the CR1604-VLZ, and run both after a change to a shared stage or the solver. `render-hash.ts` and `nulltest.sh` always cover both.

## What to test

- **A change to a JS core:** the scripts above for that core, before and after. For the shared solver, run them for both cores. Then port it to the C++ twin and run the null test.
- **A change to the C++ only:** the null test. `TwoLaneSolver.cpp` runs only on tracks whose sides differ, so run the `stereo` part, on both mixers. Every line should read `residual peak -inf` and `identical 100.00%`, apart from the `rejoin right` and `rejoin switch` lines and the known differences in the [plugin README](../../plugin/README.md#null-test).
- **A change meant only for speed:** the output must stay the same. Compare the [render hashes](#render-hashes) from before and after, not just the measurements.
- **A web app or worklet change:** open the page with `pnpm dev`, and again from `pnpm build` and `pnpm preview`, and play a sample. The dev server doesn't bundle the worklet, so it can work there and fail in the build. Nothing automated covers how the app behaves. Also turn the knob in Firefox, letting go outside the window: it doesn't always report the release.

## Render hashes

Save the output of `node tools/render-hash.ts` before a refactor, run it again after, and `diff` the two. It takes a minute or two. Use the same machine and Node version for both, and never commit the hashes: math functions differ between JavaScript engines.

A match doesn't cover:

- anything after the first 0.3 seconds of each sample, or other sample rates
- controls other than Quality and Drive: mic input, lo cut, EQ, fader, output level, auto level off, and changing circuit mid-stream
- the solver's sub-step fallback, which none of these renders reach. The null test's `sub` rows do
- the browser worklet and the C++

## Proving a fix

Every fix needs proof that it works: a test that fails before the fix and passes after it, a repro command, or before/after output. Say what the proof was when you hand back.

Proof isn't automatically a permanent test. Keep a new test only when both hold:

1. It catches a realistic regression that existing checks miss.
2. Users would hit it, or it guards the match between the JS and the C++.

Extend an existing script before adding a new one. Zero new tests is a valid outcome.

## Async & timing

No sleeps or polling. The cores are synchronous: `process()` returns finished output, so there is nothing to wait for. Remember to trim the latency that `info().latencySamples` reports before you compare renders.

## Fixtures & test data

- `samples/` holds the four bass samples that the scripts, the null test and the web app use. The auto-level tables were measured on them, so replacing one makes the tables stale.
- `renders/` holds committed output for listening. No script reads it. Refresh it with [`tools/render.ts`](../../tools/render.ts) and [`tools/colour-render.ts`](../../tools/colour-render.ts).

## Related

- [Development setup](../operations/00_development.md)
- [Scripts](./03_scripts.md)
