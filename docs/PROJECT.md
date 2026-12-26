---
description: Who mackie-channel is for, what it does, and what it deliberately doesn't do.
---

# mackie-channel

A circuit simulation of one input channel of a Mackie 1604-VLZ Pro, used as an overdrive. The interface is one **Drive** knob, which is the channel's TRIM pot. Three more circuits, a Tube Screamer, a Fuzz Face and a Tweed Champ preamp, share the same knob.

The parts match the 1604-VLZ Pro service manual. The wiring of the preamp's gain leg hasn't been checked against a Pro schematic, and nothing has been compared with a real desk. [Circuits](./internals/04_circuits.md) has the details.

## Who it's for

Electronic music producers who want the overdrive of a Mackie channel on bass and synths. They use it in a DAW as the Colourbox VST3, or try it in the browser first.

## Principles

- **The sound comes from the circuit.** Clipping, asymmetry and recovery come from solving the real parts, never from a waveshaper that imitates them. Lite is the one exception, and it is labelled as a formula.
- **Assumptions are marked.** A value that has no published source is marked as assumed, never passed off as measured.

## Non-goals

- **Other plugin formats and platforms.** The plugin is a VST3 for Macs with Apple silicon. There are no AU, AAX, Windows or Intel Mac builds.
