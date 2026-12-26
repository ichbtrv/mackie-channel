---
description: How to install and use the Colourbox plugin, with answers to common questions.
---

# Colourbox

Colourbox puts the overdrive of a Mackie mixer channel on any track in your DAW, with one Drive knob. It also has a Tube Screamer, a Fuzz Face and a Tweed Champ preamp.

To hear it before you install anything, try the [web page](https://johnnyhawk02.github.io/mackie-channel/).

## Install

You need a Mac with Apple silicon and a DAW that loads VST3 plugins. There is no download yet, so you build it yourself.

> [!WARNING]
> Do you already have **VLZ Channel Drive**? Your DAW sees it and Colourbox as the same plugin, so it may load only one of them. Move the old one out of your plug-ins folder and keep a copy. **VLZ Channel Drive Stereo** is a separate plugin and isn't affected.

1. Follow the [build steps](../../plugin/README.md#build), including the step that installs the plugin.
2. Rescan plugins in your DAW, then add **Colourbox** to a track.

## Use it

1. Pick a circuit in the top row.
2. Drag up on the picture to turn up Drive. Hold Shift for fine moves, and double-click to go back to 0.
3. If your computer struggles, pick a lower Quality in the bottom row.

The rings around the knob show the harmonics each circuit adds to a test tone at that Drive setting. They don't react to your track.

## Questions

**Which Quality should I use?**
Start with High, the default. If your computer struggles, try Normal, then Eco. Eco suits bass and darker sounds, because bright sounds at high Drive can pick up audible aliasing. Lite uses the least CPU, but it only approximates the circuit and sounds different at high Drive.

**Why does it use so much CPU?**
It solves the whole circuit many times for every sample. Bright sounds at high Drive cost the most. During playback, the Mackie at High drops to Normal when it can't keep up, and returns by itself. An offline bounce always uses High.

**Why is my stereo track mono now?**
A mixer channel is mono, so Colourbox mixes left and right together and sends the result to both sides.

**Why doesn't it get louder when I turn up Drive?**
The output is levelled as you turn the knob, so you hear the change in tone and not just in volume.

**Will changing Quality shift my track in time?**
No. Every setting has the same small delay, which your DAW compensates for.

**Can my old VLZ Channel Drive sets still open?**
Yes, they open in Colourbox, because it is the same plugin under a new name. Sets that use VLZ Channel Drive Stereo still need that plugin.
