---
description: Keep JS and C++ bit-exact, and cut the plugin's stereo cost by solving left and right together.
issue: https://github.com/ichbtrv/mackie-channel/issues/7
status: proposed
last_updated: 2026-12-27
---

# 0002. Solve left and right together, and stay bit-exact

## Context

A stereo track with different sides runs two circuits. On an Apple M3 at Drive 0.6, the 1604-VLZ Pro at Eco takes about 36% of a core on bass and 67% on a bright saw. At Normal the saw takes 92%, so one track can fill a core.

[#7](https://github.com/ichbtrv/mackie-channel/issues/7) assumed that the fastest options need a tolerance in the null test instead of an exact match. Prototypes of a whole channel show they don't.

**Where the time goes,** as a share of instructions, across both mixers at Eco and Normal, Drive 0.1, 0.6 and 1:

| Part | Bass | Bright saw |
| --- | --- | --- |
| Triangular solves | 22 to 29% | 24 to 28% |
| Transistors, diodes and clamps | 16 to 22% | 17 to 23% |
| Matrix products for capacitors and outputs | 18 to 30% | 10 to 26% |
| Port currents times the port matrix | 9 to 13% | 8 to 13% |
| Building and factoring the Jacobian | 0 to 7% | 0 to 26% |
| Oversampling filters | under 1% | under 1% |
| The rest: Newton control, limiting, copying | 13 to 20% | 9 to 18% |

The preamp is 60 to 88% of the total. It takes 2.3 to 4.1 device evaluations per step on bass, and 3.0 to 6.3 on the saw.

## Decision

1. **JS and C++ stay bit-exact.** The null test keeps its present limits.
2. **The plugin solves left and right together,** one side in each half of a two-lane SIMD register. Each side does the same operations in the same order as now, so its output doesn't change. The JS cores don't change.
3. **CPU target** for a stereo track with different sides, on either Mackie, at 44.1 kHz and Drive 0.6:

| Setting | Bass: now | Bass: target | Saw: now | Saw: target |
| --- | --- | --- | --- | --- |
| Eco | 36% | 25% | 67% | 55% |
| Normal | 48% | 30% | 92% | 75% |

The "now" figures are the Pro's, the dearer of the two. The prototype reached 22%, 29%, 52% and 70%, in the table's order.

Percentages are processor cycles as a share of an M3 performance core at 4.05 GHz. A DAW's meter reads higher when the core runs slower. The bass is `19-bass-6a`, with its own two sides. The saws are 3,500 and 3,513 Hz, band-limited, peaking at −6 dBFS.

## Boundaries and invariants

- Each side equals a circuit of its own, bit for bit, wherever it does today. The two sides may need different numbers of Newton steps, pivots and refactors, so each keeps its own.
- A side that fails to converge falls back to the present sub-step code alone. Real audio does this: `beta-bass-11a` at full Drive on the CR1604-VLZ.
- A mono bus, and two identical sides, still run one circuit.
- The solver stays shared, so the colour circuits must still match exactly.

## Alternatives

Measured on the Pro at Eco and Drive 0.6. "Largest change" is against today's output, over both mixers, Eco and Normal, and Drive 0.1, 0.6 and 1.

| Option | Cycles: bass | Cycles: saw | Largest change |
| --- | --- | --- | --- |
| **Left and right together** | −39% | −22% | None |
| Relaxed floating-point rules only | −8% | −7% | −106.7 dBFS |
| Both of the above | −39% | −23% | −106.7 dBFS |
| Smaller preamp solve only | −28% | −7% | −113.5 dBFS |
| Smaller solve, left and right together | −52% | −16% | −113.5 dBFS |

- **A tolerance in the null test:** it would allow relaxed rules, which save only 1 to 4% more cycles once the sides are solved together. The limit would have to be looser than −106.7 dBFS, and could then hide a real porting mistake.
- **A smaller solve:** it leaves out op-amp clamps away from the rails, and the TRIM while it is still. Written in both languages, it could keep them bit-exact, but it changes today's output slightly. Added to solving the sides together, it helps the Pro on bass at this Drive, but makes the saw and the CR1604-VLZ slower. It could be a later decision of its own.
- **Skipping needless refactors:** there are almost none. At most 2% of steps refactor after they have already converged.

## Consequences

- The plugin gets a second, two-lane version of the solver that must follow every change to the first. The null test's `stereo` part covers it, but needs a case that reaches the sub-step fallback.
- A mono track, the web pages and a stereo track with identical sides get no faster.
- Instruction counts mislead here: they fall 44% on bass where cycles fall 39%. Check the target in cycles.
- Not measured: moving Drive, which costs 16 to 23% more instructions in today's code, the colour circuits, High, and any processor but the M3.
