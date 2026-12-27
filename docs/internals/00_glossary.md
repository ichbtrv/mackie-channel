---
description: The project's own vocabulary, one line per term.
---

# Glossary

Shared vocabulary for mackie-channel. One line per term. This is not a feature index, and it is the only glossary: never add a root `GLOSSARY.md`.

## Product

- **Drive** — the one knob, 0 to 1 in code. On the Mackie it is the TRIM pot's rotation; on each colour circuit it is that circuit's own gain control. _Avoid:_ gain, trim (except for the physical pot).
- **Colourbox VLZ**, **Colourbox VLZ Pro** — the two VST3 plugins in [`plugin/`](../../plugin/README.md), one per mixer, built from one source. **Colourbox** alone means both. _Avoid:_ VLZ Channel Drive and VLZ Channel Drive Stereo, which are older plugins, not built here.
- **Mackie** — the mixer circuit: the [CR1604-VLZ or the 1604-VLZ Pro](./04_circuits.md#which-mixers-these-are). In a plugin's Circuit list, that plugin's own mixer.
- **Mixer** — which of the two Mackies: `vlz` for the CR1604-VLZ, `vlzpro` for the 1604-VLZ Pro. _Avoid:_ "the VLZ" alone in prose, because both are VLZs.
- **Circuit** — which model the plugin runs: Mackie, Tube Screamer, Fuzz Face or Tweed Champ. In solver code, `Circuit` is the class that solves one netlist.
- **Colour circuits** — the three non-Mackie models in [`colour-circuits-core.ts`](../../colour-circuits-core.ts): `ts808`, `fuzz` and `tweed`.
- **Quality** — the preset that trades CPU against aliasing: High, Normal, Eco or Lite. High is the reference the others are measured against.
- **Lite** — the Quality preset that replaces the circuit solve with a formula. `lite2` is an experimental variant that the web app and the plugin don't offer.
- **Auto level** — an output gain that follows Drive, so loudness stays about the same as Drive is turned up. It comes from a measured table.
- **Drive slew** — the smoothing that makes Drive glide instead of step. _Avoid:_ op-amp slew rate, which is a different thing and isn't modelled.
- **Partials** — the plugin's picture: one ring per harmonic of the output, around the Drive knob.

## Model

- **Core** — a DSP file with no UI, Web Audio or JUCE code in it. There are two in TypeScript, called the JS cores, and each has a C++ twin. They share one solver, `circuit-solver.ts`.
- **Twin** — the C++ port of a JS core, statement by statement, in [`plugin/Source/`](../../plugin/Source/MackieChannelCore.cpp).
- **Null test** — rendering the same input through the JS core and the VST3 and subtracting. A perfect port leaves a residual of `-inf`. See [`nulltest.sh`](../../plugin/tools/nulltest.sh).
- **Netlist** — the list of parts and the nodes they connect, which the solver turns into matrices.
- **Stage A, B, C** — the Mackie channel split at op-amp outputs: preamp (pod board), lo cut and EQ, then fader (both main board).
- **Port** — one nonlinear device junction the solver iterates on.
- **ASSUMED** — a source marker for a device value that has no datasheet or published model behind it.
- **0 dBFS calibration** — the voltage a full-scale sample stands for: +18 dBu for the Mackie, 1 V peak for the colour circuits.

## Related

- [Architecture](./01_architecture.md)
- [Circuits](./04_circuits.md)
