---
description: The main components, how they fit together, and the decisions behind them.
---

# Architecture

Two TypeScript circuit-simulation cores that share one solver, with no dependencies. A web app, a set of Node scripts and, through C++ twins, a VST3 plugin all run the same models.

## Overview

A core describes each circuit as a netlist of real parts, and the solver solves it for every oversampled sample. How the solver works, what is modelled and what is left out are in [Circuits](./04_circuits.md) and the headers of the solver and the cores.

```mermaid
flowchart LR
  Solver[Shared solver] --> JS[JS cores] --> Web[Web app]
  JS --> Tools[Node scripts]
  JS -. ported by hand .-> CPP[C++ twins]
  CPP --> VST[Colourbox VLZ and VLZ Pro VST3s]
  JS --> Null[Null test]
  VST --> Null
```

## Components

### JS cores and solver

[`mackie-channel-core.ts`](../../mackie-channel-core.ts) and [`colour-circuits-core.ts`](../../colour-circuits-core.ts) own the sound: netlists, oversampling, auto level and Quality presets. [`circuit-solver.ts`](../../circuit-solver.ts) solves the netlists of both. All three may import only each other. They must not touch the DOM, Web Audio or Node APIs, and `pnpm typecheck` fails if they do.

### Web app

[`src/`](../../src/app.tsx) is one React page with every circuit. It owns the controls, playback, meters and scope, and holds no DSP: its readouts come from a core's `info()`. Vite serves and builds it, and each push to `main` deploys it to GitHub Pages. Why it is built this way is in [ADR 0001](./adr/0001-web-toolchain.md).

[`player.ts`](../../src/player.ts) owns the settings, the audio graph and what is playing. React reads its state and never holds a copy. [`circuit-worklet.ts`](../../src/circuit-worklet.ts) runs the cores on the audio, and crossfades when the circuit or Quality changes. [`worklet-node.ts`](../../src/worklet-node.ts) loads it.

### C++ twins

[`MackieChannelCore.cpp`](../../plugin/Source/MackieChannelCore.cpp) and [`ColourCircuitsCore.cpp`](../../plugin/Source/ColourCircuitsCore.cpp) repeat the JS in the same order of floating-point operations. [`JsMath.cpp`](../../plugin/Source/JsMath.cpp) computes `exp`, `log`, `log1p` and `pow` as Node's V8 does. [`TwoLaneSolver.cpp`](../../plugin/Source/TwoLaneSolver.cpp) is a second version of the solver, for the two Mackies of a stereo track at once. They must not use JUCE.

### Plugin

[`PluginProcessor.cpp`](../../plugin/Source/PluginProcessor.cpp) owns the parameters, the crossfade between circuits or Quality settings, and the step down from High under load. [`ChannelPair.h`](../../plugin/Source/ChannelPair.h) runs one circuit per channel, or one for both while left and right are identical. [`PluginEditor.cpp`](../../plugin/Source/PluginEditor.cpp) hosts the knob and picture, a web page compiled into the plugin. Details are in the [plugin README](../../plugin/README.md).

### Scripts

[`tools/`](./03_scripts.md) renders and measures the JS cores. [`plugin/tools/`](../../plugin/README.md#null-test) compares the plugin against them.

## Data flow

1. One core takes one channel. The plugin gives left and right a core each. The web app and scripts average the input to mono.
2. The core scales samples to volts, upsamples, and steps stage A, then B, then C. Each stage's op-amp output drives the next as a voltage source.
3. It downsamples and applies the auto-level gain.
4. The plugin sends each result to its own side. The web app sends the mono result to both.

In the browser this runs in an AudioWorklet. There is no fallback: if the worklet can't load, the page says why.

## Key decisions

- **Circuits are solved, not shaped.** Clipping, asymmetry and recovery come from the parts. Lite is the one deliberate exception.
- **The C++ port is meant to match the JS bit for bit.** That makes any difference a bug, not a matter of taste. It rules out tidying the arithmetic on one side only. Where it has been checked, and the one known difference, are in the [plugin README](../../plugin/README.md#null-test).
- **Every circuit uses the same solver, in both languages.** A fix is made once in JS and once in C++, but it can change any circuit, so check them all. In JS the solver is its own file. In C++ it is part of the Mackie core, and `TwoLaneSolver.cpp` repeats it for stereo, so a fix goes there too. The reasons are in [ADR 0001](./adr/0001-web-toolchain.md#one-solver).
- **Two plugins, one source.** The CR1604-VLZ and the Pro are separate plugins, so a session names the mixer it was made with. Only the identity and the mixer differ, set in [`plugin/CMakeLists.txt`](../../plugin/CMakeLists.txt). In the cores, `MIXERS` holds everything else that differs; stages B and C are shared.
- **Every Quality setting has the same latency.** Switching never moves a track in a DAW.
- **High steps down to Normal only when live.** An offline bounce always runs High.
- **Stereo is two mono channels, with no mono switch.** Drive, Quality and Circuit are shared, and High steps down for both sides together, so the two sides never run different circuits.
- **The plugin solves a stereo Mackie's two sides together, bit-exact.** The reasons are in [ADR 0002](./adr/0002-solve-stereo-together.md). The two circuits own all the state between blocks, so linking, crossfades and changes of Quality know nothing about it.
- **Two circuits become one again only when live.** Waiting for their states to match bit for bit could take forever, so they go back once the outputs are within −132 dBFS. That limits the step at that moment, not how far the right side is from a circuit of its own later, which depends on where the solver stops. A bounce stays exact and pays for both. How it works is in the [plugin README](../../plugin/README.md#how-it-works).

Before you tune the solver, read what was [tried and dropped](./05_quality.md#tried-and-dropped).

## Constraints & traps

- **The order of floating-point operations is part of the contract.** Reordering a sum or allowing fused multiply-add breaks the null test. The C++ cores are built with `-ffp-contract=off` for this reason.
- **Node and Vite only strip the types,** so a class field needs `declare`. Without it the field is real code, which sets it to `undefined` before the constructor runs.
- **Import a worklet with `?worker&url`.** Vite then bundles it and the cores into one script. With plain `?url`, the build ships the file with its imports unresolved.
- **The oversampling filter taps are a table, not a formula.** `Math.sin` can differ in the last bit from one JavaScript engine build to another, and that made Normal and Eco differ from the C++. `PRESET_TAPS` in the Mackie core is the source. The colour core imports it and `OversamplerTaps.h` holds a copy, and `node tools/taps.ts` checks both. Any factor other than 2, 3 or 4 is still computed at run time and may not match.
- **The auto-level tables are measurements.** A change to gain, calibration or a circuit makes them stale. Measure again with the scripts in [Scripts](./03_scripts.md).
- **The plugin picture has its own baked-in harmonics table.** It doesn't follow a change to a circuit. Check and rewrite it with `node tools/picture-table.ts`.
- **`plugin/web/graphics.html` is generated.** Edit `plugin/web/src/` and run `make-graphics.py`.

## Related

- [Circuits](./04_circuits.md)
- [Quality settings](./05_quality.md)
- [Glossary](./00_glossary.md)
- [Testing](./02_testing.md)
