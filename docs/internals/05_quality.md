---
description: What each Quality setting runs, what it costs, how far it is from High, and which speedups were tried and dropped.
related:
  - docs/internals/04_circuits.md
---

# Quality settings

Quality trades CPU for less aliasing. Solving the circuit takes most of the CPU, and oversampling multiplies that cost, but oversampling is also what keeps the clipping from aliasing.

## Mackie channel

| Setting | What runs | Difference from High, on bass |
| --- | --- | --- |
| High | The circuit at 4x | The reference |
| Normal | The circuit at 3x | Octave bands within 0.04 dB |
| Eco | The circuit at 2x | Octave bands within 0.08 dB |
| Lite | A formula at 4x | Within 1.2 dB up to Drive 0.6, 1.7 dB at 0.9, and 5.2 dB at full Drive |

Those differences are for the 1604-VLZ Pro. The CR1604-VLZ is as close to its own High: octave bands within 0.03 dB at Normal, 0.09 dB at Eco, and for Lite 0.7 dB up to Drive 0.6 and 6.6 dB at full Drive. Set `MIXER=vlz`.

CPU in the plugins, as a share of one core of an Apple M3, at Drive 0.6:

| Mixer | Setting | Bass: mono | Bass: stereo | Bright saw: mono | Bright saw: stereo |
| --- | --- | --- | --- | --- | --- |
| 1604-VLZ Pro | High | 32% | 39% | 56% | 84% |
| | Normal | 24% | 29% | 47% | 70% |
| | Eco | 18% | 22% | 34% | 52% |
| CR1604-VLZ | High | 26% | 27% | 46% | 60% |
| | Normal | 19% | 21% | 37% | 49% |
| | Eco | 13% | 14% | 27% | 36% |
| Both | Lite | under 1% | under 1% | under 1% | under 1% |

- **Stereo** means two different sides, which the plugins [solve together](./adr/0002-solve-stereo-together.md). It costs 1.1 to 1.5 times as much as mono, and more on bright sound, because the two sides then need different numbers of solver steps. Two identical sides cost the same as mono.
- **Moving Drive costs more.** On a stereo track it adds up to about a fifth: the Pro at Normal goes from 30% to 35% on bass and from 71% to 78% on the saw.
- **How it was measured:** processor cycles in the C++ core at 44.1 kHz in blocks of 128, against 4.05 GHz, in December 2026. The bass is `19-bass-6a`, and the saws are 3,500 and 3,513 Hz, peaking at −6 dBFS. A DAW's meter reads higher when the core runs slower. No script in the repo repeats it.
- **The difference** comes from `node tools/quality.ts`, on the four bass samples at Drive 0 to 1. Pass it a config file to measure Lite; the format is at the top of the script.
- **Bright, hard-driven sound costs most,** because the solver needs more steps while the op-amps hit their rails. You can't cap that without changing High's sound.
- **Lite** is the line pad, the preamp gain with the gain leg's capacitor as a real one, a hard clip at the output amp's rail, and auto level.

Aliasing on the saw, from November 2026. No script in the repo repeats it:

| Setting | Drive 0.72 | Drive 1 |
| --- | --- | --- |
| High | −45 dB | −28 dB |
| Normal | −49 dB | −25 dB |
| Eco | −31 dB | −21 dB |

So Eco suits bass and darker sounds.

## Colour circuits

The plugins run these at 4x in High, and at 2x in both Normal and Eco. Lite is a formula: a few filters and a smooth clipper matched to the full circuit, with its own auto-level table.

## Constraints & traps

- **Every setting has the same 15-sample delay.** Switching never moves a track, so keep it that way.
- **Eco is the default everywhere but the core.** The plugins start at Eco, on mono and stereo tracks alike, because a bright stereo track costs up to 1.5 times as much as a mono one. The web app starts the Mackies at Eco too, because Normal can drop out in a browser, and always runs the other circuits at 2x, with no Quality control. The core uses no oversampling unless you ask for it.
- **The Mackie at Normal can drop out in a browser.** The CPU table above is for the C++ core, and the JS costs more. On a busy M3, Chrome kept up at Drive 0.4 but not from 0.72 up. Eco kept up at every Drive, so the page starts there. To check, read `playbackStats` on the page's `AudioContext`; a Node render that is faster than real time doesn't prove it.

## Tried and dropped

Read this before you tune the solver. These were measured in November 2026.

| Idea | Why it was dropped |
| --- | --- |
| EQ and fader without oversampling | Changes the top octave by about 0.3 dB at high Drive |
| The whole circuit at 1x | Aliasing at −14 dB |
| Skipping the op-amp clamps away from the rails | 5 to 15% faster, but not on bright clipping, where it matters |
| Column-major matrix solve | 20% faster on x86, 10% slower on an M1 |
| Extrapolating Newton's starting point | Slower on bright sound |
| Keeping the Jacobian longer | More steps, and slower overall |
| Stopping Newton on a predicted error | Only saves time with a loose test, which moves the output to about −70 dB |
