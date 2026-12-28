---
description: What each circuit models, which values are assumed, what is left out, and how far it has been checked.
related:
  - docs/internals/01_architecture.md
  - docs/internals/05_quality.md
---

# Circuits

Each circuit is a netlist of real parts, solved for every oversampled sample. This page covers what the netlists contain and how far to trust them. The part values are in the cores.

## Which mixers these are

There are two, and each has its own plugin. They differ only in the preamp: the lo cut, EQ and fader have the same parts and wiring on both schematics.

| Mixer | `mixer` option | Preamp | TRIM |
| --- | --- | --- | --- |
| CR1604-VLZ, the original | `vlz` | Two transistor pairs into one NJM4560 | 5K |
| 1604-VLZ Pro | `vlzpro`, the default | Transistor pair with current sources, servo amps and an output amp, NJM2068 | 10K |

**CR1604-VLZ.** Every part and connection of the channel is read from the schematic in its service manual: the "Channel" page, and "Pod section sheet 1", channel 1.

**1604-VLZ Pro.**

- **Source:** every part and connection of channel 1 matches the Pro's schematics: drawing 990-219-00 rev B, sheet 1, for the pod board, and 990-220-00 rev A, sheet 1, for the main board, which holds the gain leg. The title blocks say "CR1604 VLZ", but every page is headed "1604 VLZ PRO SERVICE MANUAL".
- **Doesn't match the owner's manual at full Drive:** see [The Pro's maximum gain](#the-pros-maximum-gain).

## How a circuit is solved

- **Solver:** every circuit uses [`circuit-solver.ts`](../../circuit-solver.ts). It is nodal analysis reduced to the nonlinear ports (the K-method, or DK form). Newton iteration uses SPICE junction limiting, and splits the step into smaller ones when it doesn't converge.
- **In C++ there are two copies:** `MackieChannelCore.cpp` for one circuit, and [`TwoLaneSolver.cpp`](../../plugin/Source/TwoLaneSolver.cpp) for the two Mackies of a stereo track. Change both.
- **Capacitors:** the trapezoidal rule, or backward Euler for parts far above the audio band.
- **Transistors:** the Ebers-Moll transport model with Early effect. **Diodes:** Shockley. **Triodes:** Koren's plate-current model, with a smooth diode for grid conduction.
- **Op-amps:** a macromodel with gain-bandwidth, open-loop gain, output swing and output resistance.
- **Starting point:** the supplies ramp up from zero, like switching the desk on.

## Mackie channel

The 1604-VLZ Pro preamp:

| Stage | Parts |
| --- | --- |
| Line input J68 | C142/C126 47 µF, R220/R212 5K62, R197/R168 1K50, phantom feed R523/R524 6K81 through C349/C350 |
| Preamp | Q24/Q8 2SA1084 input pair with collector loads R371/R372; current sources Q64/Q80 and reference Q63, MMBT4403; bias string R483, D80, R484; servo amps U17A/U25A NJM2068 with R268/R323 5K11; gain leg C1 1000 µF, TRIM and R1 3.32 Ω |
| Output amp | U33A NJM2068, R492/R425 10K, R370/R482 5K11 |

The CR1604-VLZ preamp:

| Stage | Parts |
| --- | --- |
| Line input J103 | C109/C110 47 µF, R114/R115 10K, R166/R146 1K30, phantom feed R102/R101 6K81 through C102/C101 |
| Input pairs | Q103/Q104 2SA1084, each with an IMBTA06 (Q101/Q102) and 510 Ω (R103/R104); fed from +16 V by R106/R107 2K49; gain leg TRIM, C103 470 µF and R108 4.7 Ω |
| Output amp | U101A NJM4560, R109/R145 3K92, R105/R110 825 Ω to −16 V |

The rest, on both:

| Stage | Parts |
| --- | --- |
| Coupling | C94/R167 (C104/R111 on the CR1604-VLZ, same values), C121/R137 |
| Lo cut | C104 to C106, R103 to R105, U104A, C107/R106 |
| EQ | Mid: U101A/B, R120, R121, C114, C115, R122, R123, R133 to R136. Hi and low: U105A, R117 to R119, R124 to R127, C108 to C111 |
| Fader | C120, R107, C113/R131, U103A with R101/R102 |

The CR1604-VLZ preamp's gain, by hand, is 3920 × (2 / Rg + 1 / 2490), where Rg is the trim plus R108. After the line pad that runs from −10.2 to 44.3 dB.

The web app and the plugins use the line input with the EQ centred, the lo cut off and the fader at U. The mic input and the other controls are only in the core.

### The Pro's maximum gain

At full Drive the parts on the schematic give about 4 dB more than the owner's manual. The minimum agrees.

| Input | From the schematic | Owner's manual |
| --- | --- | --- |
| Line | 49.0 dB | 45 dB |
| Mic | 63.9 dB | 60 dB |

- **What it can't be:** the pad, the output amp, the EQ or the fader. An error there would shift the minimum as well.
- **What it could be:** about 1.9 Ω more in the gain leg, from the pot, C1, L1 and the connectors, or a cautious round number in the manual. No document we have says which.
- **Decision:** keep the parts as drawn. Adding 1.9 Ω without a source would only be scaling the output to reach 45 dB. Measuring a real desk at full TRIM would settle it.

### The Pro's TRIM curve

The schematic calls the pot "10KZY", and we found no published curve for that code. The evidence is the 1604-VLZ Pro owner's manual (part 820-034-01):

| Marking | Position | Line gain there | Weight |
| --- | --- | --- | --- |
| "U" | 10:00 in the text on page 11, and 50° left of 12:00 in the panel drawings on pages 11 and 50. That is 0.30 to 0.34 of the turn | 0 dB | Strong: page 11 calls it unity gain |
| "-10dBV" | Centred on 12:00 | 8 to 12 dB, inferred | Weak: it is the level of the source, not a gain. The range is what lifts −10 dBV to 0 dBu, Mackie's 0 VU on page 25, or to +4 dBu |

- **Decision:** the usual reverse log law, with 3% of the track left at the middle. It reaches 0 dB at 0.33 of the turn and 10.1 dB at the middle.
- **How tight it is:** "U" allows about 2.2% to 3.4% at the middle, and "-10dBV" 2.4% to 3.9%.
- **What it rules out:** the standard 10% taper reaches 0 dB only at 0.49. Gain that rises evenly in dB reaches it at 0.23.
- **Least certain part:** the last tenth of the turn, where the gain rises 12 dB. The manual marks nothing between 12:00 and full.

### Assumed values

| Item | Value | Why |
| --- | --- | --- |
| 0 dBFS | +18 dBu at the jack (EBU R68) | The model works in volts, so a digital level needs a voltage |
| TRIM taper, Pro | Reverse log, 3% at the middle | Fits the owner's manual's panel. See [The Pro's TRIM curve](#the-pros-trim-curve) |
| TRIM taper, CR1604-VLZ | Gain changes evenly in dB as the pot turns | The manual lists "5KZY" and gives no curve. The Pro's evidence isn't evidence for this pot |
| FREQ pot taper | Reverse log, 10% at the middle | The standard C taper |
| 2SA1084 Is, Br, Vaf | 1e-13 A, 4, 100 V | No published SPICE model. Changing Is tenfold either way, Vaf to 50 V or Br to 1 moved gain and harmonics by less than 0.1 dB at 100 Hz on the Pro. On the CR1604-VLZ, Vaf at 50 V raises the second harmonic by 3 dB below clipping, where it is 45 dB down, and by 0.15 dB once it clips |
| Op-amp output resistance | 50 Ω | Typical for these parts; not in their datasheets |
| Phantom power | Off, with its bus at ground | Normal for a line input |

### Left out

- **Small capacitors that act above about 90 kHz:** C110, C79, C367, C315, C316, C158, C182, C214, C237, C123, C112 and C103. On the CR1604-VLZ's pod board: C105, C106, C120, C128 and C129. The pod and main boards reuse numbers, so the preamp's C110 isn't the EQ's.
- **L1, 4.7 µH:** worth −0.13 dB at 20 kHz at full gain.
- **Op-amp slew rate:** the slowest op-amp crosses its whole swing in under one sample at 96 kHz.
- **Clamp diodes D101 and D102 on the CR1604-VLZ.** They never conduct up to full scale on either input. Only a mic input driven 12 dB past full scale turns them on. Check with `node tools/clamp-diodes.ts`.
- **The op-amps' input range.** When the CR1604-VLZ clips hard, U101A's inputs come within about 3 V of the −16 V rail. A real NJM4560 may misbehave there, and the model doesn't.
- **Clamp diodes D56, D9, D40 and D24 on the Pro,** from the input transistors' bases to the ±16 V rails, and the RF beads L31 and L32.
- **The load of the next stage on the preamp's output.** The stages are solved one after another, so U33A drives no load. The real load, estimated at 1.5K, would make it clip about 0.3 dB earlier.
- **Meter taps, with R138 and R109, and everything after U103A.**

### What the checks show

| Check | Result | Command |
| --- | --- | --- |
| Bias, Pro | Both servo outputs settle at 0.63 V, and the output at 0 V | `node tools/dc.ts` |
| Bias, CR1604-VLZ | The output settles at 0 V | `MIXER=vlz node tools/dc.ts` |
| Clean gain at 1 kHz, Pro | Below theory by up to 0.33 dB on line and 0.38 dB on mic | `node tools/test.ts`, except at Drive 1, where its signal clips |
| Clean gain at 1 kHz, CR1604-VLZ | Below theory by 0.33 dB at Drive 0, 0.48 dB at 0.7 and 1.32 dB at 1 | `MIXER=vlz node tools/test.ts` |
| EQ | High ±15 dB at 12 kHz, low ±15 dB at 80 Hz, mid ±15 dB | `node tools/eq.ts` |
| Lo cut | −4.5 dB at 80 Hz, −31 dB at 30 Hz | `node tools/eq.ts` |

The first 0.32 dB of each gain gap is the EQ and fader stages, on both mixers. The CR1604-VLZ's extra loss at high Drive is its transistor pairs: they add about 0.55 Ω to a gain leg that is only 4.7 Ω at full Drive.

**Nothing has been compared with a real desk.** To do that:

1. Play a 1 kHz sine at a known level into the line input, with the trim at several marked positions.
2. Record the direct out.
3. Compare the gain and the second and third harmonics with what `tools/test.ts` prints for the same level.

If the gain is wrong between the ends of the trim, suspect the taper first: `trimResistance` in the core.

## Colour circuits

| Circuit | What is modelled | Drive is |
| --- | --- | --- |
| Tube Screamer, TS808 | 2SC1815 input buffer, JRC4558 clipper with 1N914 diodes in the feedback, tone stage at noon, output buffer | The 500K DRIVE pot |
| Fuzz Face | Two AC128 germanium transistors, 9 V positive ground, fed by a passive pickup through a 250K volume pot | The FUZZ pot and the guitar's volume together |
| Tweed Champ, Fender 5F1 preamp | Two 12AX7 stages on 250 V, into the 6V6 grid | The 1M VOLUME pot between the stages |

- 0 dBFS is 1 V peak at the circuit's input.
- The values come from published schematics and analyses, named at the top of [the core](../../colour-circuits-core.ts). Assumed device values are marked `ASSUMED` there.
- The Champ's power stage and output transformer are not modelled.

## Drive and auto level

- **Auto level** lowers the output as Drive goes up, so you hear the tone change and not just the volume. Each circuit has a measured table: the K-weighted loudness (BS.1770) of the four bass samples at 21 Drive settings.
- **It only holds for what it was measured on:** the line input, at the calibration above. `autoLevel: false` turns it off.
- **Either Mackie at Drive 0** is at unity at 1 kHz, and 0.4 dB down at 20 Hz from the coupling capacitors and EQ.
- **Drive slew** smooths a Drive change over 30 ms. In `node tools/slew.ts`, a jump without it clicks at anything from 7 dB below the signal's peak to level with it. With it, every click is at least 69 dB below.
