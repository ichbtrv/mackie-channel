---
description: How to install and use the Colourbox plugins, with answers to common questions.
---

# Colourbox

Colourbox puts the overdrive of a Mackie mixer channel on any track in your DAW, with one Drive knob. It also has a Tube Screamer, a Fuzz Face and a Tweed Champ preamp.

There are two plugins, one for each mixer:

- **Colourbox VLZ** is the original CR1604-VLZ.
- **Colourbox VLZ Pro** is the 1604-VLZ Pro that came after it.

Only the Mackie circuit differs, and you can use both in one project.

To hear it before you install anything, try the [web page](https://ichbtrv.github.io/mackie-channel/).

## Install

You need a Mac with Apple silicon and a DAW that loads VST3 plugins. There is no download yet, so you build it yourself.

> [!WARNING]
> Projects saved with the earlier **Colourbox**, **VLZ Channel Drive** or **VLZ Channel Drive Stereo** won't open in these plugins. Your DAW sees them as different plugins. Keep the old plugin installed for those projects. The new ones install next to it.

1. Follow the [build steps](../../plugin/README.md#build), including the step that installs the plugins.
2. Rescan plugins in your DAW, then add **Colourbox VLZ** or **Colourbox VLZ Pro** to a track.

## Use it

1. Pick a circuit in the top row.
2. Drag up on the picture to turn up Drive. Hold Shift for fine moves, and double-click to go back to 0.
3. If your computer can take it, pick a higher Quality in the bottom row.

The rings around the knob show the harmonics each circuit adds to a test tone at that Drive setting. They don't react to your track.

## Questions

**Which plugin should I use?**
Try both on your track. The original has less range: its gain starts about 4 dB higher than the Pro's and ends about 5 dB lower, so full Drive pushes it less hard. At full Drive it also keeps less low bass.

**Which Quality should I use?**
Start with Eco, the default. It suits bass and darker sounds. Bright sounds at high Drive can pick up audible aliasing, so try Normal or High for those. Lite uses the least CPU, but it only approximates the circuit and sounds different at high Drive.

**Why does it use so much CPU?**
It solves the whole circuit many times for every sample. Bright sounds at high Drive cost the most, and a stereo track costs more than a mono one: up to about one and a half times as much on the Mackie, and twice on the other circuits. During playback, the Mackie at High drops to Normal when it can't keep up, and returns by itself. An offline bounce always uses High.

**Does it work in stereo?**
Yes. Left and right each go through their own mixer channel, with the same Drive, so your track keeps its width. There is nothing to switch on. When both sides are the same, Colourbox runs one channel for both, so a mono track costs no more on a stereo track than on a mono one.

**Why doesn't it get louder when I turn up Drive?**
The output is levelled as you turn the knob, so you hear the change in tone and not just in volume.

**Will changing Quality shift my track in time?**
No. Every setting has the same small delay, which your DAW compensates for.

**Can my old Colourbox or VLZ Channel Drive projects open in the new plugins?**
No. They still need the plugin they were saved with, so keep it installed. To move a track over, add Colourbox VLZ Pro and set the same Drive, Quality and circuit by hand: its sound is the same as the old Colourbox.
