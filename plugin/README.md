# Colourbox (VST3)

The circuit models in `../mackie-channel-core.js` and `../colour-circuits-core.js` as a VST3 effect. The Mackie is a [1604-VLZ Pro](../docs/internals/04_circuits.md#which-mixer-this-is). This page is for building and changing the plugin. To use it, read the [user guide](../docs/user/README.md).

## Build

```sh
cmake -S plugin -B plugin/build -DCMAKE_BUILD_TYPE=Release
cmake --build plugin/build --target Colourbox_VST3 -j8
```

The plugin lands in `plugin/build/Colourbox_artefacts/Release/VST3/Colourbox.vst3`. Nothing is installed.

You need the tools in [Local development](../docs/operations/00_development.md#prerequisites). JUCE is read from `~/Developer/Plugins/JUCE`; pass `-DJUCE_DIR=...` to use another copy.

### Install

> [!WARNING]
> This replaces any `Colourbox.vst3` in `~/Library/Audio/Plug-Ins/VST3/Johnny Hawk/`. Colourbox also has the same plugin code as the older **VLZ Channel Drive**, so a DAW may load only one of the two.

```sh
cmake -S plugin -B plugin/build -DCOLOURBOX_INSTALL=ON
cmake --build plugin/build --target Colourbox_VST3 -j8
```

CMake remembers the option, so every later build in that folder installs too. Configure with `-DCOLOURBOX_INSTALL=OFF` to stop.

### Editor snapshot

To see the editor without a DAW, build the `snapshot` target. It writes a PNG at the Drive setting you give:

```sh
plugin/build/snapshot_artefacts/Release/snapshot knob.png 0.35
```

## Null test

This compares the VST3 in `plugin/build` with the JS cores. It never loads an installed plugin.

```sh
cmake --build plugin/build --target Colourbox_VST3 vst3null -j8
plugin/tools/nulltest.sh
```

It renders each bass sample through both, for every circuit, at several Quality and Drive settings, and prints what is left after subtracting. A perfect match reads `residual peak -inf` and `identical 100.00%`.

| Where | Result |
| --- | --- |
| Linux x86-64 | The Mackie matched exactly in every case. So did the colour circuits at 4x with Drive still |
| Linux x86-64, Tube Screamer with Drive moving | 85 samples differ, by −144.5 dBFS at most. Cause not found |
| Apple M3, Node 26.15.1 | Everything the script runs matches exactly |

To find where a port goes wrong, use `tools/corerender.cpp`. It runs the C++ core without JUCE. Compare it with `tools/jsrender.js`, and set `CIRCUIT=ts808`, `fuzz` or `tweed` on both for a colour circuit.

**Use Drive values that a float holds exactly,** such as 0.25 or 0.5, when you compare those two. A host sends Drive as a 32-bit float, so `jsrender.js` rounds it and `corerender` doesn't.

## How it works

- **Sound:** `Source/MackieChannelCore.cpp` and `Source/ColourCircuitsCore.cpp` repeat the JS statement by statement, in the same order of floating-point operations. When a JS core changes, make the same change here and run the null test.
- **Mono:** the input is averaged to one channel, and the result goes to every output.
- **Changing Circuit or Quality:** the new circuit is built on the message thread, then crossfaded in over 20 ms.
- **High under load:** during playback, the Mackie at High times itself. Above about 80% of real time it hands its state to Normal. It returns after a second in which High would have used under 60%. An offline bounce always runs High.
- **Delay:** 15 samples in every setting, reported to the host.
- **Picture:** the knob and rings are a web page, built into the plugin so it works offline. The rings come from a table of each circuit's output for a 100 Hz sine at −12 dBFS, at 21 Drive settings. They don't follow the audio, or a later change to a circuit.

## Constraints & traps

- **Don't change the codes or parameter ids,** or saved sets lose their settings. They are plugin code `Vlzd`, manufacturer `Jhny`, bundle id `com.johnny.vlzchanneldrive`, and the parameters `drive`, `quality` and `circuit`.
- **Rounding has to match V8.** `Source/JsMath.cpp` computes `exp`, `log`, `log1p` and `pow` as Node 26.15.1 does, because the Mac's own versions can differ in the last bit. The cores are built with `-ffp-contract=off`. `JsMath.cpp` turns contraction back on, as V8's build does. Newer engines can round differently: Chrome 159 already does, and one Mackie render at High differed from Node's by −150.5 dBFS at most. A Node update could break the null test the same way.
- **`web/graphics.html` is generated.** Edit the files in `web/src/`, then run `python3 plugin/web/src/make-graphics.py`.
- **The picture can fail silently.** Set `COLOURBOX_READY_FILE` to a path, and the editor writes that file once the picture is drawn.
