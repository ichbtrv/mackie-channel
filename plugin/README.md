# Colourbox VLZ and Colourbox VLZ Pro (VST3)

The circuit models in `../mackie-channel-core.ts` and `../colour-circuits-core.ts`, with their solver `../circuit-solver.ts`, as two VST3 effects, built from one source. This page is for building and changing them. To use them, read the [user guide](../docs/user/README.md).

| Plugin | Its [Mackie](../docs/internals/04_circuits.md#which-mixers-these-are) | Target | Plugin code | Bundle id |
| --- | --- | --- | --- | --- |
| Colourbox VLZ | CR1604-VLZ | `ColourboxVLZ` | `Cbvz` | `com.johnny.colourboxvlz` |
| Colourbox VLZ Pro | 1604-VLZ Pro | `ColourboxVLZPro` | `Cbvp` | `com.johnny.colourboxvlzpro` |

## Build

```sh
cmake -S plugin -B plugin/build -DCMAKE_BUILD_TYPE=Release
cmake --build plugin/build --target ColourboxVLZ_VST3 ColourboxVLZPro_VST3 -j8
```

The plugins land in `plugin/build/<target>_artefacts/Release/VST3/`. Nothing is installed.

You need the tools in [Local development](../docs/operations/00_development.md#prerequisites). JUCE is read from `~/Developer/Plugins/JUCE`; pass `-DJUCE_DIR=...` to use another copy.

### Install

> [!WARNING]
> This replaces any `Colourbox VLZ.vst3` and `Colourbox VLZ Pro.vst3` in `~/Library/Audio/Plug-Ins/VST3/Johnny Hawk/`. It doesn't touch the older plugins, which have other names and codes.

```sh
cmake -S plugin -B plugin/build -DCOLOURBOX_INSTALL=ON
cmake --build plugin/build --target ColourboxVLZ_VST3 ColourboxVLZPro_VST3 -j8
```

CMake remembers the option, so every later build in that folder installs too. Configure with `-DCOLOURBOX_INSTALL=OFF` to stop.

### Editor snapshot

To see the editor without a DAW, build `ColourboxVLZ_snapshot` or `ColourboxVLZPro_snapshot`. It writes a PNG at the Drive setting you give, without the web picture:

```sh
plugin/build/ColourboxVLZ_snapshot_artefacts/Release/ColourboxVLZ_snapshot knob.png 0.35
```

## Null test

This compares both VST3s in `plugin/build` with the JS cores. It never loads an installed plugin.

```sh
cmake --build plugin/build --target ColourboxVLZ_VST3 ColourboxVLZPro_VST3 vst3null -j8
plugin/tools/nulltest.sh
```

It renders each bass sample through each plugin and the JS, for every circuit, at several Quality and Drive settings, and prints what is left after subtracting. A perfect match reads `residual peak -inf` and `identical 100.00%`.

| Part | What it covers | Should read |
| --- | --- | --- |
| `mono` | The same input on both sides | Exact |
| `stereo` | Left and right that differ, that part in mid-stream and come together again, a mono bus, the default settings, and Circuit and Quality changes, one of them during a crossfade. The `sub` rows are at full Drive, where `beta-bass-11a` on the CR1604-VLZ makes the solver sub-step on each side | Exact |
| `rejoin` | Live playback, when the two sides become the same for good | Left exact. Right close but not exact, with no fixed limit. The `switch` lines give the step at the change to one circuit. The script stops with an error if that is over −132 dBFS or the change never comes |

The full run is slow. To split it up, set `MIXERS`, `SAMPLES` and `PARTS`, and run several side by side:

```sh
MIXERS=vlz SAMPLES="19-bass-6a" PARTS="stereo rejoin" plugin/tools/nulltest.sh
```

| Where | Result |
| --- | --- |
| Linux x86-64, before the CR1604-VLZ was added | The Mackie matched exactly in every case. So did the colour circuits at 4x with Drive still |
| Linux x86-64, Tube Screamer with Drive moving | 85 samples differ, by −144.5 dBFS at most. Cause not found |
| Apple M3, Node 26.15.1, both plugins | Everything the script runs matches exactly |

To find where a port goes wrong, use `tools/corerender.cpp`. It runs the C++ core without JUCE. Compare it with `tools/jsrender.ts`. Set `MIXER=vlz` on both for the CR1604-VLZ, and `CIRCUIT=ts808`, `fuzz` or `tweed` on both for a colour circuit.

**Use Drive values that a float holds exactly,** such as 0.25 or 0.5, when you compare those two. A host sends Drive as a 32-bit float, so `jsrender.ts` rounds it and `corerender` doesn't.

## How it works

- **Sound:** `Source/MackieChannelCore.cpp` and `Source/ColourCircuitsCore.cpp` repeat the JS statement by statement, in the same order of floating-point operations. When a JS core or the solver changes, make the same change here and run the null test. A solver change is made twice, because `Source/TwoLaneSolver.cpp` has it too.
- **Stereo:** each channel has its own circuit, under the same controls. A mono bus has one.
- **Two Mackies are solved together:** left in one half of a SIMD register and right in the other, in `Source/TwoLaneSolver.cpp`. Each side does the operations of a circuit of its own, in the same order, so the output is the same bit for bit. Why is in [ADR 0002](../docs/internals/adr/0002-solve-stereo-together.md). The colour circuits still run one side after the other.
- **Processors without that code** run the Mackies one after the other too. It needs clang on 64-bit Arm. To test the other path on a Mac, add `-DCMAKE_CXX_FLAGS=-DCOLOURBOX_TWO_LANES=0`.
- **One circuit while both sides are the same:** the left circuit runs and its output is copied. When a block has any difference, the right circuit first becomes an exact copy of the left one, then both run. So each side gives what a circuit of its own would, and there is no step to hear.
- **Back to one circuit:** only in live playback, after a second in which the inputs were identical and the two outputs stayed within −132 dBFS of each other. So the change itself adds a step of at most −132 dBFS. In the null test it took 3 to 19 seconds, because the coupling capacitors have to forget the difference. A bounce keeps both circuits, so it stays exact.
- **After that, the right side isn't exact any more.** It is a copy of the left, and two circuits with the same input can differ by more than −132 dBFS for a moment, without any change to one circuit. The solver stops once it is close enough, and two nearly equal circuits can stop at different points. Measured on the four samples at Eco and Drive 0.5, the right side was at most this far from a circuit of its own: −132.5 dBFS on the 1604-VLZ Pro, −133.6 dBFS on the CR1604-VLZ and −138.5 dBFS on the colour circuits. The Pro reached −110.0 dBFS at 17.2 dB of line gain, which is Drive 0.62. Those are measurements, not limits.
- **Changing Circuit or Quality:** the new circuit is built on the message thread, then crossfaded in over 20 ms.
- **High under load:** during playback, the Mackie at High times itself, both channels together. Above about 80% of real time both hand their state to Normal. It returns after a second in which High would have used under 60%. An offline bounce always runs High.
- **Delay:** 15 samples in every setting, reported to the host.
- **Picture:** the knob and rings are a web page, built into the plugin so it works offline. The rings come from a table of each circuit's output for a 100 Hz sine at −12 dBFS, at 21 Drive settings. They don't follow the audio, or a later change to a circuit. The page holds both mixers' tables, and the editor tells it which plugin it is in.

## Constraints & traps

- **Don't change the codes, bundle ids or parameter ids,** or saved sets lose their settings. The codes and ids are in the table at the top. The manufacturer is `Jhny`, and the parameters are `drive`, `quality` and `circuit`. Keep the Circuit list's order and length too.
- **A state without a parameter leaves it alone,** so in a new instance it gets the default. Without the `quality` field, that is Eco. Changing a default changes how such a state sounds.
- **`copyStateFrom` must copy everything the next sample depends on.** When you add state to a core, add it to that class's `live()` list. The null test's `split` rows catch most omissions, but not state that only the solver's sub-step fallback uses.
- **The two sides' trims can differ while Drive moves.** When a step falls back to sub-steps, the sub-step circuit restamps the trim value it shares with the main one, so that side's trim is slightly off until the next rebuild, at most 5 ms later. The JS does the same. `TwoLaneSolver.cpp` therefore reads each side's own.
- **Never reuse an older plugin's identity.** `Vlzd` with `com.johnny.vlzchanneldrive` (VLZ Channel Drive, and Colourbox before it was split in two) and `Vlzs` with `com.johnny.vlzchanneldrivestereo` (VLZ Channel Drive Stereo) are installed and used in real sessions. A DAW would take a plugin with either code for the old one. The cost of the new codes is that sessions saved with those plugins don't open in the new ones.
- **Rounding has to match V8.** `Source/JsMath.cpp` computes `exp`, `log`, `log1p` and `pow` as Node 26.15.1 does, because the Mac's own versions can differ in the last bit. The cores are built with `-ffp-contract=off`. `JsMath.cpp` turns contraction back on, as V8's build does. Newer engines can round differently: Chrome 159 already does, and one Mackie render at High differed from Node's by −150.5 dBFS at most. A Node update could break the null test the same way.
- **`web/graphics.html` is generated.** Edit the files in `web/src/`, then run `python3 plugin/web/src/make-graphics.py`.
- **The picture can fail silently.** Set `COLOURBOX_READY_FILE` to a path, and the editor writes that file once the picture is drawn.
