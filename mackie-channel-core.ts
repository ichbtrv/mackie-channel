/*
 * mackie-channel-core.ts
 *
 * Circuit-level model of one input channel of two Mackie mixers, solved node
 * by node: the 1604-VLZ Pro (the default) and the CR1604-VLZ before it. Only
 * the preamp, stage A, differs. The `mixer` option picks one; see MIXERS.
 *
 * 1604-VLZ Pro: every part and connection is from its schematics (pod board
 * 990-219-00 rev B, sheet 1, and main board 990-220-00 rev A, sheet 1).
 * CR1604-VLZ: every part and connection is from the schematic in its service
 * manual ("CR1604-VLZ, channel", page 3, and "pod section sheet 1", page 4).
 * The lo cut, EQ and fader there are the same as on the Pro.
 * See docs/internals/04_circuits.md.
 * No Web Audio, no DOM: it runs in an AudioWorklet or Node, and ports line
 * for line to C++.
 * Its C++ twin is plugin/Source/MackieChannelCore.cpp (the VST3): change the
 * two together and rerun plugin/tools/nulltest.sh.
 * circuit-solver.ts solves the netlists.
 *
 * Stages (see STAGES below for the full netlists with designators)
 *   A  Pod board: line jack J68 / mic input network, Q24/Q8 2SA1084 input
 *      pair, Q64/Q80/Q63 MMBT4403 current sources with the D80 bias string,
 *      U17A/U25A NJM2068 servo amps, TRIM R162 + R1 + C1 + L1 gain leg,
 *      U33A NJM2068 differential output amp.
 *      On the CR1604-VLZ: J103 / mic input network, Q103/Q104 2SA1084 each with
 *      an IMBTA06 (Q101/Q102), TRIM R162 + R108 + C103 gain leg, U101A NJM4560.
 *   B  Main board: C94/R167 and C121/R137 coupling, LO CUT U104A (SW101),
 *      mid EQ U101A/U101B, hi/low EQ U105A, all NJM4560.
 *      The CR1604-VLZ's C104/R111 coupling sits where C94/R167 is, same values.
 *   C  Main board: C120, fader R107, C113, U103A NJM4560 (+10 dB).
 * OMITTED, because they act only far above the audio band and cannot be
 * represented at the model's sample rate anyway (corner frequencies at the
 * circuit impedances in brackets):
 *   C110, C79, C367 470p RF filter at the input bases (~95 kHz)
 *   C315, C316 1n on the phantom feed (~135 kHz)
 *   L1 4.7uH ferrite in the gain leg (112 kHz with R1; -0.13 dB at 20 kHz at full gain)
 *   C158, C182 10p, C214, C237 150p, C123 20p, C112 10p, C103 220p
 *     op-amp stability caps (200 kHz to 6 MHz)
 *   Op-amp slew rate: the slowest part (NJM4560, 4 V/us) crosses its whole
 *     28 V swing in 7 us, under one sample at 96 kHz.
 *   CR1604-VLZ preamp: C105, C106, C120, C128, C129 330p RF filters.
 *   CR1604-VLZ D101, D102 DL4148 from the op-amp inputs down to -16 V: reverse
 *     biased up to full scale on either input, `node tools/clamp-diodes.ts`.
 * Metering taps (OL/-20 LED comparators, R138) and everything after U103A
 * (pan, mix buses) are not part of the channel path modelled here.
 *
 * Stages are joined at op-amp outputs. Each op-amp output drives the next
 * stage as a voltage source; the loading of the next stage on that output is
 * not fed back (the closed-loop output impedance is milliohms against loads
 * of 5 kOhm and up).
 */
import { Circuit, Netlist, type Bjt, type Diode, type OpAmp } from './circuit-solver.ts';

// ===========================================================================
// Device data. Where a number is not from a datasheet or published model it
// is marked ASSUMED, with the reason.
// ===========================================================================
const MODELS = {
  // MMBT4403 / 2N4403: Fairchild SPICE model (LTspice standard.bjt).
  MMBT4403: { type: 'pnp', Is: 650.6e-18, Bf: 216.2, Br: 3.578, Vaf: 115.7 },
  // 2SA1084: Hitachi low-noise PNP. hFE grades D 250-500, E 400-800 (datasheet).
  // No SPICE model is published. Bf = 400 (grade boundary). Is ASSUMED 1e-13,
  // typical of large-area low-noise small-signal PNPs. Both have almost no
  // effect: the servo loop fixes the collector currents, so Is only shifts
  // Vbe by a common-mode amount. Br and Vaf ASSUMED from the 4403 family.
  '2SA1084': { type: 'pnp', Is: 1e-13, Bf: 400, Br: 4, Vaf: 100 },
  // IMBTA06 = MMBTA06: Diodes Incorporated SPICE model (DI_MMBTA06), its DC core only.
  MMBTA06: { type: 'npn', Is: 50.8e-15, Bf: 479, Br: 4, Vaf: 161 },
  // DL4148 = 1N4148 (MELF). LTspice standard.dio model.
  '1N4148': { Is: 2.52e-9, N: 1.752 },
  // Op-amps. GBW / slew / gain / swing are datasheet typicals. Swing is
  // given at +/-15 V, so the headroom to each rail is taken from it and
  // applied to the +/-16 V rails. Compensation capacitance sets the internal
  // scale only (gm = 2*pi*GBW*Cc, slew current = SR*Cc), it does not change
  // the transfer function. Output resistance ASSUMED 50 Ohm (not given in
  // either datasheet; typical for this class of bipolar output stage).
  NJM2068: { gbw: 27e6, sr: 6e6, a0: Math.pow(10, 110 / 20), headroom: 1.5, cc: 30e-12, rout: 50 },
  NJM4560: { gbw: 10e6, sr: 4e6, a0: Math.pow(10, 100 / 20), headroom: 1.0, cc: 30e-12, rout: 50 },
} satisfies Record<string, Bjt | Diode | OpAmp>;

// ===========================================================================
// The schematic, stage by stage
// ===========================================================================
const VCC = 16, VEE = -16; // +/-16 VA (pod), +/-16 V (main board)

// Pot model: a 3-terminal pot of total R with wiper ratio a (0 = end "a").
function pot(net: Netlist, endA: string, wiper: string, endB: string, total: number, ratio: () => number) {
  net.R(endA, wiper, () => Math.max(1e-3, total * ratio()));
  net.R(wiper, endB, () => Math.max(1e-3, total * (1 - ratio())));
}

type Input = 'line' | 'mic';
interface StageAValues { input: Input; trimOhms: number }
interface StageBValues { loCut: boolean; hi: number; mid: number; low: number; freqOhms: number }
interface StageCValues { faderRatio: number }

function stageA(P: StageAValues) {
  const n = new Netlist();
  n.V('in', 'SRC');         // jack voltage (line: tip; mic: pin 2 relative to pin 3 / 2)
  n.V('inN', 'SRCN');       // cold side (line: ring, grounded by a TS plug)
  n.V('vcc', 'VCC'); n.V('vee', 'VEE');
  if (P.input === 'line') {
    // J68 TRS line input
    n.C('SRC', 'LTh', 47e-6); n.R('LTh', 'Bh', 5620);      // C142, R220
    n.C('SRCN', 'LTc', 47e-6); n.R('LTc', 'Bc', 5620);     // C126, R212
    // mic side with nothing plugged: C349/C350 into the phantom feed
    n.C('Bh', 'MPh', 47e-6); n.C('Bc', 'MPc', 47e-6);
  } else {
    // J84 XLR: R556/R540 6.81 Ohm, L48 common-mode choke (transparent to
    // differential signal), C349/C350
    n.R('SRC', 'MPh', 6.81); n.R('SRCN', 'MPc', 6.81);
    n.C('MPh', 'Bh', 47e-6); n.C('MPc', 'Bc', 47e-6);
    n.R('Bh', '0', 1e9); n.R('Bc', '0', 1e9);
  }
  // phantom feed R523/R524 6K81 to the phantom bus (phantom off: bus at ground)
  n.R('MPh', '0', 6810); n.R('MPc', '0', 6810);
  // base networks: R197/R168 1K50 to ground, C110/C79 470p, C367 470p
  n.R('Bh', '0', 1500); n.R('Bc', '0', 1500);
  // input pair
  n.Q('Ch', 'Bh', 'Eh', MODELS['2SA1084']);   // Q24
  n.Q('Cc', 'Bc', 'Ec', MODELS['2SA1084']);   // Q8
  n.R('Ch', 'VEE', 2490); n.R('Cc', 'VEE', 2490);  // R371, R372
  // bias string R483, D80, R484
  n.R('VCC', 'DA', 2490); n.D('DA', 'BIAS', MODELS['1N4148']); n.R('BIAS', 'VEE', 20000);
  // current sources Q64 (hot), Q80 (cold), reference Q63
  n.Q('Sh', 'BIAS', 'SEh', MODELS.MMBT4403); n.R('SEh', 'VCC', 2490); n.C('SEh', 'BIAS', 0.01e-6); n.R('Sh', 'Eh', 470); // Q64 R427 C383 R324
  n.Q('Sc', 'BIAS', 'SEc', MODELS.MMBT4403); n.R('SEc', 'VCC', 2490); n.C('SEc', 'BIAS', 0.01e-6); n.R('Sc', 'Ec', 470); // Q80 R428 C384 R284
  n.Q('REF', 'BIAS', 'SEr', MODELS.MMBT4403); n.R('SEr', 'VCC', 2490); n.R('REF', 'VEE', 2490);                         // Q63 R426 R236(0R)+R267
  // gain leg between the emitters: C1 1000u, TRIM R162 + R1 3R32 (L1 4.7uH: see OMITTED)
  n.C('Ec', 'G1', 1000e-6);
  n.RV('G1', 'Eh', () => P.trimOhms + 3.32);
  // servo amps and feedback
  n.U('U17A', 'REF', 'Cc', 'Oc', MODELS.NJM2068, VCC, VEE);
  n.U('U25A', 'REF', 'Ch', 'Oh', MODELS.NJM2068, VCC, VEE);
  n.R('Oc', 'Ec', 5110); n.R('Oh', 'Eh', 5110);                                          // R268, R323
  // U33A differential amp
  n.R('Oc', 'D33n', 10000); n.R('Oh', 'D33p', 10000);         // R492, R425
  n.R('D33p', '0', 5110);                                    // R370
  n.R('O33', 'D33n', 5110);                                   // R482
  n.U('U33A', 'D33p', 'D33n', 'O33', MODELS.NJM2068, VCC, VEE);
  n.out('pre_hot', 'Oh'); n.out('pre_cold', 'Oc'); n.out('diff', 'O33');
  return n;
}

// Stage A of the CR1604-VLZ. Each side is a PNP with an NPN doing the heavy lifting;
// their currents are subtracted at U101A's inputs.
function stageAVlz(P: StageAValues) {
  const n = new Netlist();
  n.V('in', 'SRC'); n.V('inN', 'SRCN');
  n.V('vcc', 'VCC'); n.V('vee', 'VEE');
  if (P.input === 'line') {
    // J103 TRS line input
    n.C('SRC', 'LTh', 47e-6); n.R('LTh', 'Bh', 10000);     // C109, R114
    n.C('SRCN', 'LTc', 47e-6); n.R('LTc', 'Bc', 10000);    // C110, R115
  } else {
    // J101 XLR
    n.R('SRC', 'MPh', 4.7); n.R('SRCN', 'MPc', 4.7);       // R123, R124
  }
  n.C('MPh', 'Bh', 47e-6); n.C('MPc', 'Bc', 47e-6);        // C102, C101
  n.R('MPh', '0', 6810); n.R('MPc', '0', 6810);            // R102, R101 (phantom off: bus at ground)
  n.R('Bh', '0', 1300); n.R('Bc', '0', 1300);              // R166, R146
  n.Q('Ch', 'Bh', 'Eh', MODELS['2SA1084']);                // Q103
  n.Q('Eh', 'Ch', 'Nn', MODELS.MMBTA06); n.R('Ch', 'Nn', 510); // Q101, R103
  n.Q('Cc', 'Bc', 'Ec', MODELS['2SA1084']);                // Q104
  n.Q('Ec', 'Cc', 'Np', MODELS.MMBTA06); n.R('Cc', 'Np', 510); // Q102, R104
  n.R('Eh', 'VCC', 2490); n.R('Ec', 'VCC', 2490);          // R106, R107
  // gain leg between the emitters: TRIM R162 + R108, C103
  n.RV('Eh', 'G1', () => P.trimOhms + VLZ_RG_MIN); n.C('G1', 'Ec', 470e-6);
  n.R('Nn', 'VEE', 825); n.R('Np', 'VEE', 825);            // R105, R110
  n.R('Np', '0', 3920); n.R('O1', 'Nn', 3920);             // R145, R109
  n.U('U101A', 'Np', 'Nn', 'O1', MODELS.NJM4560, VCC, VEE);
  n.out('diff', 'O1');
  return n;
}

function stageB(P: StageBValues) {
  const n = new Netlist();
  n.V('in', 'O33'); n.V('vcc', 'VCC'); n.V('vee', 'VEE');
  n.C('O33', 'INS', 47e-6); n.R('INS', '0', 10000);          // C94, R167 (insert jack, nothing plugged)
  n.C('INS', 'C121', 47e-6); n.R('C121', '0', 20000);        // C121, R137
  // LO CUT network U104A (always loads INS)
  n.C('INS', 'LCa', 0.22e-6); n.R('LCa', '0', 5100);          // C106, R104
  n.C('LCa', 'LCb', 0.22e-6); n.R('LCb', 'LCo', 1300);        // C105, R105
  n.C('LCb', 'LCc', 0.22e-6); n.R('LCc', '0', 62000);         // C104, R103
  n.U('U104A', 'LCc', 'LCo', 'LCo', MODELS.NJM4560, VCC, VEE);
  n.C('LCo', 'LCd', 47e-6); n.R('LCd', '0', 20000);           // C107, R106
  // SW101: select the EQ input
  if (P.loCut) n.R('LCd', 'EQI', 1e-3); else n.R('C121', 'EQI', 1e-3);
  // mid EQ: U101B difference stage
  n.R('EQI', 'N6', 10000); n.R('N6', 'EQO', 10000);           // R122, R123
  n.U('U101B', 'VA', 'N6', 'EQO', MODELS.NJM4560, VCC, VEE);
  // MID pot R120 10K lin between EQI and EQO, wiper into the sweep network
  pot(n, 'EQI', 'MW', 'EQO', 10000, () => P.mid);
  n.C('MW', 'M7', 0.0047e-6);                                // C114
  n.R('M7', 'M8', () => P.freqOhms);                         // R121A
  n.R('M8', 'G', 6200);                                      // R135
  n.R('VA', 'M9', 6200); n.R('M9', 'G', () => P.freqOhms);   // R136, R121B
  n.C('VA', 'G', 0.0022e-6);                                 // C115
  n.R('P', '0', 3900); n.R('P', 'VA', 5100);                 // R134, R133
  n.U('U101A', 'P', 'G', 'VA', MODELS.NJM4560, VCC, VEE);
  // HI: C110, R119 50K lin, C111 ; LOW: R117, R118 50K lin, R125, C109, C108
  n.C('EQO', 'H1', 0.0068e-6); pot(n, 'H1', 'HW', 'H2', 50000, () => P.hi); n.C('H2', 'POST', 0.0068e-6);
  n.R('HW', 'M', 3900);                                      // R124
  n.R('EQO', 'L1', 5600); pot(n, 'L1', 'LW', 'L2', 50000, () => P.low); n.R('L2', 'POST', 5600);
  n.C('L1', 'LW', 0.033e-6); n.C('LW', 'L2', 0.033e-6);      // C109, C108
  n.R('LW', 'M', 10000);                                     // R126
  n.R('M', 'POST', 1e6);                                     // R127
  n.U('U105A', '0', 'M', 'POST', MODELS.NJM4560, VCC, VEE);
  n.out('locut', 'LCo'); n.out('eqmid', 'EQO'); n.out('va', 'VA'); n.out('post', 'POST');
  return n;
}

function stageC(P: StageCValues) {
  const n = new Netlist();
  n.V('in', 'POST'); n.V('vcc', 'VCC'); n.V('vee', 'VEE');
  n.C('POST', 'F1', 47e-6);                                  // C120
  pot(n, 'F1', 'FW', '0', 10000, () => 1 - P.faderRatio);    // R107 (ratio = wiper/top)
  n.C('FW', 'F2', 47e-6); n.R('F2', '0', 100000);            // C113, R131
  n.R('F3', '0', 510); n.R('FO', 'F3', 1100);                 // R102, R101
  n.U('U103A', 'F2', 'F3', 'FO', MODELS.NJM4560, VCC, VEE);
  n.out('fader', 'FO');
  return n;
}

// ===========================================================================
// Controls that are not on the schematic
// ===========================================================================
const RFB = 5110, RG_MIN = 3.32;
// Auto level: channel loudness against Drive, K-weighted (BS.1770), averaged
// over the four bundled bass samples, line input, 0 dBFS = +18 dBu, in dB at
// Drive 0, 0.05 ... 1 (tools/autolevel.ts). Shifted by +0.23 dB so Drive 0 is
// exactly unity at 1 kHz (-14.96 dB small-signal gain); the measured value
// there was 0.23 dB lower because of the coupling caps' low-end roll-off.
const AUTO_LEVEL_DB = [-15.19, -13.54, -11.63, -9.48, -7.14, -4.63, -1.98, 0.78, 3.62, 6.27, 8.23, 9.57,
  10.48, 11.11, 11.55, 11.91, 12.23, 12.53, 12.8, 13.06, 13.32].map((v) => v + 0.23);
// The same for the CR1604-VLZ (MIXER=vlz node tools/autolevel.ts), shifted by +0.24 dB
// to its small-signal gain at Drive 0 and 1 kHz, -10.52 dB.
const VLZ_AUTO_LEVEL_DB = [-10.76, -8.03, -5.31, -2.58, 0.14, 2.86, 5.51, 7.6, 9.07, 10.09, 10.81, 11.32,
  11.69, 11.99, 12.25, 12.48, 12.69, 12.88, 13.04, 13.19, 13.31].map((v) => v + 0.24);
function autoLevelGain(rot: number, mixer: Mixer = 'vlzpro') {
  const T = MIXERS[mixer].autoLevelDb;
  const x = Math.min(1, Math.max(0, rot)) * (T.length - 1), i = Math.min(T.length - 2, Math.floor(x)), t = x - i;
  return Math.pow(10, -(T[i] + t * (T[i + 1] - T[i])) / 20);
}
const DRIVE_TICK = 5e-3; // s between stage A rebuilds while Drive glides
// CR1604-VLZ: R162 is a 5K special-taper part ("5KZY"), curve not in the manual.
// ASSUMED: gain linear in dB with rotation.
const VLZ_RF = 3920, VLZ_RE = 2490, VLZ_RG_MIN = 4.7; // R109 = R145, R106 = R107, R108
const vlzGain = (rg: number) => VLZ_RF * (2 / rg + 1 / VLZ_RE);
const VLZ_GAIN_MIN = vlzGain(5000 + VLZ_RG_MIN), VLZ_GAIN_MAX = vlzGain(VLZ_RG_MIN);
// 1604-VLZ Pro: R162 is a 10K special-taper part ("10KZY"), curve not published. ASSUMED:
// reverse log with 3% of the track left at mid rotation, from the panel markings in the
// owner's manual (pages 11 and 50): "U" at 10:00 and "-10dBV" at 12:00.
const TRIM_OHMS = 10000, TRIM_BASE = 1045;
function trimResistance(rotation: number, mixer: Mixer = 'vlzpro') {
  const r = Math.min(1, Math.max(0, rotation));
  if (mixer === 'vlz') {
    const g = Math.exp(Math.log(VLZ_GAIN_MIN) + r * (Math.log(VLZ_GAIN_MAX) - Math.log(VLZ_GAIN_MIN)));
    return Math.max(0, 2 / (g / VLZ_RF - 1 / VLZ_RE) - VLZ_RG_MIN);
  }
  return TRIM_OHMS * cTaper(r, TRIM_BASE);
}
// FREQ R121 is a 500K dual "C" (reverse log) taper. Standard C law: 10% of
// the resistance at mid rotation, measured from the clockwise end. A larger b leaves less.
function cTaper(rot: number, b = 81) { return (Math.pow(b, 1 - rot) - 1) / (b - 1); }

// ===========================================================================
// Oversampler (linear-phase polyphase FIR)
// ===========================================================================
function designLowpass(taps: number, cutoff: number, factor: number) {
  const h = new Float64Array(taps), beta = 8, m = taps - 1;
  const i0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; };
  const fc = cutoff / factor / 2; let sum = 0;
  for (let n = 0; n < taps; n++) {
    const x = n - m / 2, sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x), r = 2 * n / m - 1;
    h[n] = sinc * i0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / i0(beta); sum += h[n];
  }
  for (let n = 0; n < taps; n++) h[n] /= sum;
  return h;
}
const PRESET_TAPS: Record<number, number[]> = {
  2: [
    0.000003768475875123898, 0.00021740286420269666, 0.0001370621490944989, -0.0011790811994223697,
    -0.0012770814685644952, 0.0032635631043555677, 0.0053752449042718045, -0.0057931657731240425,
    -0.015477407246869355, 0.005750101554395023, 0.03550006087302841, 0.004023068203589484, -0.07290798187059733,
    -0.04418060894294502, 0.17469532262221607, 0.41184973175049405, 0.41184973175049405, 0.17469532262221607,
    -0.04418060894294502, -0.07290798187059733, 0.004023068203589484, 0.03550006087302845, 0.005750101554395018,
    -0.015477407246869355, -0.0057931657731240425, 0.0053752449042718045, 0.0032635631043555677,
    -0.0012770814685644952, -0.0011790811994223697, 0.000137062149094499, 0.00021740286420269666,
    0.000003768475875123898,
  ],
  3: [
    -0.000004955775434727787, 0.00006664018688429107, 0.00020140607061280386, 0.0001726052602657224,
    -0.000293709798980267, -0.001020043248277904, -0.0011110212361265777, 0.0003600121978190348,
    0.002911953873494088, 0.00403043029368932, 0.000958540206440683, -0.005763715669846084, -0.010549348585382971,
    -0.006276634369875612, 0.008048889052746557, 0.02231579743978282, 0.020308552705318207, -0.0057237691681233695,
    -0.041899863119511, -0.05488166024353409, -0.013088409153241618, 0.08628947079662794, 0.20641981676859908,
    0.28852901551605353, 0.28852901551605353, 0.20641981676859908, 0.08628947079662794, -0.013088409153241618,
    -0.05488166024353409, -0.041899863119511, -0.0057237691681233695, 0.020308552705318225, 0.02231579743978282,
    0.008048889052746557, -0.006276634369875607, -0.010549348585382977, -0.005763715669846084, 0.000958540206440683,
    0.004030430293689323, 0.002911953873494088, 0.0003600121978190348, -0.0011110212361265777,
    -0.0010200432482779054, -0.000293709798980267, 0.0001726052602657224, 0.00020140607061280353,
    0.0000666401868842912, -0.000004955775434727787,
  ],
  4: [
    -0.000006415156909004024, 0.00002329078477458462, 0.00009566882087739444, 0.00017162561225298928,
    0.00015615556158384217, -0.00004950052308819164, -0.00044586262119449726, -0.0008482761256450544,
    -0.000908914340294778, -0.00030137255850896786, 0.000989331777642097, 0.0024509062280782985,
    0.0031190209244722584, 0.002042418551750035, -0.001014475699242959, -0.005033179159551577,
    -0.007829643268565306, -0.006986221081267708, -0.0013499622040126214, 0.007668700024412417, 0.01591595367536596,
    0.01796287572264302, 0.009907195065566999, -0.007704257484824271, -0.028463176571474975, -0.041403253804011095,
    -0.0350218095953918, -0.002571965996030322, 0.05375484262733791, 0.1219635207963486, 0.18358225863166283,
    0.2201345213852439, 0.2201345213852439, 0.18358225863166283, 0.1219635207963486, 0.05375484262733791,
    -0.002571965996030322, -0.0350218095953918, -0.041403253804011095, -0.028463176571474975, -0.007704257484824271,
    0.009907195065566999, 0.01796287572264302, 0.01591595367536596, 0.007668700024412423, -0.0013499622040126214,
    -0.006986221081267708, -0.007829643268565306, -0.005033179159551582, -0.001014475699242959,
    0.002042418551750036, 0.0031190209244722584, 0.0024509062280783003, 0.000989331777642097,
    -0.00030137255850896786, -0.000908914340294778, -0.0008482761256450555, -0.00044586262119449726,
    -0.00004950052308819171, 0.00015615556158384217, 0.0001716256122529896, 0.00009566882087739444,
    0.00002329078477458468, -0.000006415156909004024,
  ],
};

class Oversampler {
  declare factor: number; declare tpp: number; declare taps: number;
  declare h: Float64Array; declare out: Float64Array;
  declare upBuf: Float64Array; declare upPos: number;
  declare downBuf: Float64Array; declare downPos: number;

  constructor(factor: number, tpp = 16) {
    this.factor = factor; this.tpp = tpp; this.taps = factor * tpp;
    const preset = tpp === 16 && PRESET_TAPS[factor];
    this.h = preset ? Float64Array.from(preset) : designLowpass(this.taps, 0.9, factor);
    this.upBuf = new Float64Array(tpp * 2); this.upPos = 0;
    this.downBuf = new Float64Array(this.taps * 2); this.downPos = 0;
    this.out = new Float64Array(factor);
  }
  up(x: number) {
    const L = this.factor, P = this.tpp, h = this.h;
    if (L === 1) { this.out[0] = x; return this.out; }
    this.upPos = (this.upPos + 1) % P; this.upBuf[this.upPos] = x; this.upBuf[this.upPos + P] = x;
    for (let p = 0; p < L; p++) { let a = 0; for (let k = 0; k < P; k++) a += h[p + k * L] * this.upBuf[this.upPos + P - k]; this.out[p] = a * L; }
    return this.out;
  }
  down(arr: Float64Array) {
    if (this.factor === 1) return arr[0];
    const N = this.taps, h = this.h;
    for (let i = 0; i < arr.length; i++) { this.downPos = (this.downPos + 1) % N; this.downBuf[this.downPos] = arr[i]; this.downBuf[this.downPos + N] = arr[i]; }
    let a = 0; for (let k = 0; k < N; k++) a += h[k] * this.downBuf[this.downPos + N - k];
    return a;
  }
  // up and down filters together delay by taps - factor fast samples: tpp - 1 at the base rate
  get latency() { return this.factor === 1 ? 0 : this.tpp - 1; }
}

// ===========================================================================
// Channel
// ===========================================================================
// Quality presets: the whole circuit at 4x ('high', the reference, Newton to
// 1e-9 V), 3x or 2x (Newton to 1e-8 V). Less oversampling means more aliasing
// on bright, heavily driven material. 'lite' is not the circuit: a formula of
// its gain, the C1 shelf and the rail clip, at 4x. Every preset has the same
// latency (15 samples). tools/quality.ts measures each against 'high'.
interface QualityPreset { os: number; tol: number; lite?: boolean; lite2?: boolean }
const QUALITY = {
  high: { os: 4, tol: 1e-16 },
  normal: { os: 3, tol: 1e-16 },
  eco: { os: 2, tol: 1e-16 },
  lite: { os: 4, tol: 1e-16, lite: true }, // no circuit solve: see _processLite
  lite2: { os: 4, tol: 1e-16, lite: true, lite2: true }, // experimental: the gain leg's current limit (see _processLite)
} satisfies Record<string, QualityPreset>;
type Quality = keyof typeof QUALITY;
const DEFAULTS = {
  drive: 0.3,            // TRIM rotation 0..1
  driveSlewMs: 30,       // Drive smoothing time constant in ms (0 = jump)
  input: 'line' as Input,         // 'line' (J68, unbalanced TS plug) or 'mic' (J84, balanced)
  fullScaleVolts: 0.7746 * Math.pow(10, 18 / 20) * Math.SQRT2, // 0 dBFS = +18 dBu (EBU R68)
  loCut: false,
  eqHigh: 0.5, eqMid: 0.5, eqLow: 0.5, eqFreq: 0.5, // pot rotations, 0.5 = centre detent
  faderDb: 0,            // 0 = "U" mark, max +10
  outputDb: 0,
  autoLevel: true,       // output follows Drive so loudness stays about the same
};
type ChannelParams = typeof DEFAULTS;
type ChannelOptions = Partial<ChannelParams> & { quality?: Quality; oversample?: number; mixer?: Mixer };
type Samples = Float32Array | Float64Array;

function takeParams<T extends object>(p: T, o: Partial<T>) {
  const changed: Extract<keyof T, string>[] = [];
  for (const k in p) { const v = o[k]; if (v !== undefined && v !== p[k]) { p[k] = v; changed.push(k); } }
  return changed;
}

class MackieChannel {
  declare fs: number; declare mixer: Mixer; declare mx: MixerSpec;
  declare quality: Quality | null; declare os: number; declare tol: number; declare lite: boolean; declare lite2: boolean;
  declare T: number; declare ovs: Oversampler; declare osBuf: Float64Array;
  declare p: ChannelParams; declare P: StageAValues & StageBValues & StageCValues;
  declare driveNow: number; declare driveMid: number;
  declare slewA: number; declare slewTick: number; declare slewCount: number;
  declare inGain: number; declare outGainBase: number; declare outGain: number;
  declare uA: Float64Array; declare uB: Float64Array; declare uC: Float64Array;
  declare A: Circuit; declare B: Circuit; declare C: Circuit;
  declare ixA: { hot: number; cold: number; diff: number };
  declare ixB: { post: number; mid: number; va: number };
  declare ixC: { fader: number };
  declare topoKey?: string; declare changed?: { A?: boolean; B?: boolean; C?: boolean }; declare pending: boolean;
  declare vc: number;
  declare peaks: { pre: number; diff: number; eq: number; fader: number };
  declare iters: number; declare steps: number;

  // opts: DEFAULTS, plus quality or oversample, and mixer ('vlzpro' or 'vlz', fixed for the channel's life)
  constructor(sampleRate: number, opts: ChannelOptions = {}) {
    this.fs = sampleRate;
    this.mixer = opts.mixer === undefined ? 'vlzpro' : opts.mixer;
    if (!Object.prototype.hasOwnProperty.call(MIXERS, this.mixer)) throw new Error(`unknown mixer '${this.mixer}'. Use one of: ${Object.keys(MIXERS).join(', ')}.`);
    if (this.mixer !== 'vlzpro' && opts.quality === 'lite2') throw new Error("quality 'lite2' only exists for mixer 'vlzpro'. Use 'lite'.");
    this.mx = MIXERS[this.mixer];
    // quality preset (QUALITY below); without one, opts.oversample at full precision
    const preset = opts.quality && QUALITY[opts.quality];
    const Q: QualityPreset = preset || { os: opts.oversample || 1, tol: 1e-18 };
    this.quality = opts.quality && preset ? opts.quality : null;
    this.os = Q.os; this.tol = Q.tol; this.lite = !!Q.lite; this.lite2 = !!Q.lite2;
    this.T = 1 / (this.fs * this.os); // the circuit runs at fs * os
    this.ovs = new Oversampler(this.os);
    this.p = Object.assign({}, DEFAULTS);
    takeParams(this.p, opts);
    this.P = { input: this.p.input, trimOhms: 0, loCut: false, hi: 0, mid: 0, low: 0, freqOhms: 0, faderRatio: 0 }; // circuit-level values read by the netlists
    this.driveNow = this.driveMid = this.p.drive; // smoothed TRIM rotation the circuit actually sees
    this.slewCount = 0;
    this._derive();
    this.uA = new Float64Array(4); this.uB = new Float64Array(3); this.uC = new Float64Array(3);
    this.uA[2] = this.uB[1] = this.uC[1] = VCC; this.uA[3] = this.uB[2] = this.uC[2] = VEE;
    if (this.lite) this.vc = 0; else this._build(true);
    this.osBuf = new Float64Array(this.os);
    this.peaks = { pre: 0, diff: 0, eq: 0, fader: 0 };
    this.iters = 0; this.steps = 0;
    this.pending = false;
  }

  _derive() {
    const p = this.p, P = this.P;
    P.trimOhms = trimResistance(this.driveNow, this.mixer);
    // Drive slew: two one-poles in series (tau/2 each) on the rotation, so the
    // glide starts and ends gently. The trim is exact every sample through the variable-
    // resistor port; stage A's matrices are rebuilt every DRIVE_TICK.
    const tau = Math.max(0, p.driveSlewMs) / 1000;
    this.slewA = tau > 0 ? 1 - Math.exp(-2 * this.T / tau) : 1;
    this.slewTick = Math.max(1, Math.round(DRIVE_TICK / this.T));
    P.input = p.input; P.loCut = !!p.loCut;
    // pot ratio 0 is the boost end on all three EQ pots; controls are clockwise rotation
    P.hi = 1 - p.eqHigh; P.low = 1 - p.eqLow; P.mid = 1 - p.eqMid;
    P.freqOhms = Math.max(50, 500000 * cTaper(p.eqFreq));
    // fader: U103A gain is 1 + R101/R102; "U" puts the wiper at 1/gain
    const ampGain = 1 + 1100 / 510;
    P.faderRatio = p.faderDb <= -90 ? 0 : Math.min(1, Math.pow(10, p.faderDb / 20) / ampGain);
    this.inGain = p.fullScaleVolts;
    this.outGainBase = Math.pow(10, p.outputDb / 20) / p.fullScaleVolts;
    this.outGain = this.outGainBase * (p.autoLevel ? autoLevelGain(this.driveNow, this.mixer) : 1);
  }

  _build(fresh: boolean) {
    const P = this.P;
    const key = P.input + '|' + P.loCut;
    if (fresh || key !== this.topoKey) {
      // topology change: new circuits, settle each to its operating point
      this.topoKey = key;
      this.A = new Circuit(this.mx.stageA(P), this.T);
      this.B = new Circuit(stageB(P), this.T);
      this.C = new Circuit(stageC(P), this.T);
      this.A.tol = this.B.tol = this.C.tol = this.tol;
      this.uA[0] = this.uA[1] = 0; this.uB[0] = 0; this.uC[0] = 0;
      this.A.settle(this.uA, this.T);
      this.uB[0] = this.A.y[this.A.outNames.indexOf('diff')];
      this.B.settle(this.uB, this.T);
      this.uC[0] = this.B.y[this.B.outNames.indexOf('post')];
      this.C.settle(this.uC, this.T);
      const diff = this.A.outNames.indexOf('diff'), pre = (k: string) => { const i = this.A.outNames.indexOf(k); return i < 0 ? diff : i; };
      this.ixA = { hot: pre('pre_hot'), cold: pre('pre_cold'), diff };
      this.ixB = { post: this.B.outNames.indexOf('post'), mid: this.B.outNames.indexOf('eqmid'), va: this.B.outNames.indexOf('va') };
      this.ixC = { fader: this.C.outNames.indexOf('fader') };
    } else {
      // value change only: rebuild the affected stages' matrices, keep the state
      const k = this.changed || {};
      if (k.A) this.A.setT(this.T);
      if (k.B) this.B.setT(this.T);
      if (k.C) this.C.setT(this.T);
    }
    this.changed = {};
  }

  setParams(o: Partial<ChannelParams> = {}) {
    const stageOf: Partial<Record<keyof ChannelParams, 'A' | 'B' | 'C'>> = { input: 'A', loCut: 'B', eqHigh: 'B', eqMid: 'B', eqLow: 'B', eqFreq: 'B', faderDb: 'C' };
    this.changed = this.changed || {};
    const changed = takeParams(this.p, o);
    for (const k of changed) { const stage = stageOf[k]; if (stage) this.changed[stage] = true; }
    if (!changed.length) return;
    this._derive();
    this.pending = true; // applied at the start of the next block
  }

  info() {
    // readouts follow the knob (the target), not the gliding value
    const mx = this.mx, rg = trimResistance(this.p.drive, this.mixer) + mx.rgMin, gain = mx.preGain(rg);
    const pad = this.p.input === 'mic' ? 1 : mx.linePad;
    return {
      mixer: this.mixer,
      trimOhms: rg - mx.rgMin, gainLegOhms: rg, driveNow: this.driveNow,
      autoLevelDb: this.p.autoLevel ? 20 * Math.log10(autoLevelGain(this.p.drive, this.mixer)) : 0,
      preGainDb: 20 * Math.log10(gain),
      channelGainDb: 20 * Math.log10(pad * gain),
      padDb: 20 * Math.log10(pad),
      c1CornerHz: 1 / (2 * Math.PI * rg * mx.gainLegCap),
      latencySamples: this.ovs.latency,
      quality: this.quality, oversample: this.os,
      avgIterations: this.steps && !this.lite ? this.A.iters / this.steps : 0,
      substeps: this.lite ? 0 : this.A.substeps + this.B.substeps + this.C.substeps,
      unconverged: this.lite ? 0 : this.A.fails + this.B.fails + this.C.fails,
    };
  }

  readPeaks() { const p = this.peaks; this.peaks = { pre: 0, diff: 0, eq: 0, fader: 0 }; return p; }

  process<O extends Samples>(input: Samples, output: O, n = input.length): O {
    if (this.lite) return this._processLite(input, output, n);
    if (this.pending) { this.pending = false; this._build(false); }
    const os = this.os, buf = this.osBuf, A = this.A, B = this.B, C = this.C, pk = this.peaks;
    const uA = this.uA, uB = this.uB, uC = this.uC, ia = this.ixA, ib = this.ixB, ic = this.ixC;
    const mic = this.p.input === 'mic', target = this.p.drive;
    let gliding = this.driveNow !== target;
    for (let s = 0; s < n; s++) {
      const up = this.ovs.up(input[s] * this.inGain);
      for (let k = 0; k < os; k++) {
        const v = up[k];
        if (gliding) {
          const a = this.slewA, m1 = this.driveMid += (target - this.driveMid) * a;
          let d = this.driveNow + (m1 - this.driveNow) * a;
          if (Math.abs(target - d) < 1e-5 && Math.abs(target - m1) < 1e-5) { d = this.driveMid = target; gliding = false; }
          this.driveNow = d;
          this.P.trimOhms = trimResistance(d, this.mixer);
          if (this.p.autoLevel) this.outGain = this.outGainBase * autoLevelGain(d, this.mixer);
          if (!gliding || ++this.slewCount >= this.slewTick) { this.slewCount = 0; A.setT(this.T); }
          else A.updateRV();
        }
        if (mic) { uA[0] = 0.5 * v; uA[1] = -0.5 * v; } else { uA[0] = v; uA[1] = 0; }
        A.step(uA); this.steps++;
        const ya = A.y;
        const ph = Math.max(Math.abs(ya[ia.hot]), Math.abs(ya[ia.cold])); if (ph > pk.pre) pk.pre = ph;
        const d = ya[ia.diff]; if (Math.abs(d) > pk.diff) pk.diff = Math.abs(d);
        uB[0] = d; B.step(uB);
        const yb = B.y;
        const pe = Math.max(Math.abs(yb[ib.post]), Math.abs(yb[ib.mid]), Math.abs(yb[ib.va])); if (pe > pk.eq) pk.eq = pe;
        uC[0] = yb[ib.post]; C.step(uC);
        const f = C.y[ic.fader]; if (Math.abs(f) > pk.fader) pk.fader = Math.abs(f);
        buf[k] = f;
      }
      output[s] = this.ovs.down(buf) * this.outGain;
    }
    return output;
  }

  // 'lite': the channel reduced to a formula. Line pad, then the preamp's gain
  // 1 + 2 R268 / (trim + R1 + 1/sC1) with C1 as a real capacitor (so the bass
  // shelf follows the knob without clicks), then U33A's rail as a hard clip,
  // then auto level. The rest of the path is flat with the EQ centred, apart
  // from liteTrim, which lines the 1 kHz gain up with the circuit (R127
  // in the EQ and R131 loading the fader). Line input only. The gain, cap and rail
  // are the mixer's own (MIXERS).
  _processLite<O extends Samples>(input: Samples, output: O, n: number) {
    const os = this.os, buf = this.osBuf, pk = this.peaks, T = this.T, target = this.p.drive;
    const mx = this.mx, pad = mx.linePad * this.inGain, L = mx.limits.diff, kc = T / mx.gainLegCap;
    let gliding = this.driveNow !== target, rg = trimResistance(this.driveNow, this.mixer) + mx.rgMin, vc = this.vc, pmax = 0;
    for (let s = 0; s < n; s++) {
      const up = this.ovs.up(input[s] * pad);
      for (let k = 0; k < os; k++) {
        if (gliding) {
          const a = this.slewA, m1 = this.driveMid += (target - this.driveMid) * a;
          let d = this.driveNow + (m1 - this.driveNow) * a;
          if (Math.abs(target - d) < 1e-5 && Math.abs(target - m1) < 1e-5) { d = this.driveMid = target; gliding = false; }
          this.driveNow = d; rg = trimResistance(d, this.mixer) + mx.rgMin;
          if (this.p.autoLevel) this.outGain = this.outGainBase * autoLevelGain(d, this.mixer);
        }
        const v = up[k];
        let d;
        if (this.lite2) {
          // lite2: the parts interact. The gain-leg current i (through TRIM and C1) can
          // only be fed by the servo amps and the current sources: once a servo hits its
          // rail and the input transistor cuts off, i stops at ISRC + (L - |v|) / RFB.
          // C1 then charges with that limited current, so heavy notes shift the bias
          // and the clip recovers unevenly. Then each servo and U33A clips on its own.
          const vl = (vc + kc * v / rg) / (1 + kc / rg);
          let i = (v - vl) / rg;
          const im = ISRC + (L - Math.abs(v)) / RFB;
          if (i > im) i = im; else if (i < -im) i = -im;
          vc = (i === (v - vl) / rg) ? vl : vc + kc * i;
          let oh = v + RFB * i, oc = -RFB * i;
          if (oh > L) oh = L; else if (oh < -L) oh = -L;
          if (oc > L) oc = L; else if (oc < -L) oc = -L;
          d = (RFB / 10000) * (oh - oc);
        } else {
          vc = (vc + kc * v / rg) / (1 + kc / rg);      // C1, backward Euler
          d = mx.liteGain(v, vc, rg);
        }
        if (d > L) d = L; else if (d < -L) d = -L;
        const ad = Math.abs(d); if (ad > pmax) pmax = ad;
        buf[k] = d;
      }
      output[s] = this.ovs.down(buf) * this.outGain * mx.liteTrim;
    }
    this.vc = vc;
    if (pmax > pk.diff) pk.diff = pk.eq = pk.fader = pmax;
    const pp = mx.litePre(pmax, L); if (pp > pk.pre) pk.pre = pp;
    return output;
  }
}
const ISRC = 1.4e-3; // Q64/Q80 current sources: (VCC - BIAS - Vbe) / R427

// swing limits per stage in volts, for meters
const MAIN_LIMITS = { eq: VCC - MODELS.NJM4560.headroom, fader: VCC - MODELS.NJM4560.headroom };
const LIMITS = { pre: VCC - MODELS.NJM2068.headroom, diff: VCC - MODELS.NJM2068.headroom, ...MAIN_LIMITS };
// series resistor into the base resistor || the phantom feed
const linePad = (series: number, base: number) => (1 / (1 / base + 1 / 6810)) / (series + 1 / (1 / base + 1 / 6810));

// Lite only: what the two transistor pairs add to the CR1604-VLZ's gain leg. Per side
// (re + 984 / Bf) / (1 + gain of Q101): (20 + 2.5) / 82, from the solved bias currents.
const VLZ_PAIR_OHMS = 0.55;

// What differs between the two mixers. Stages B and C are shared.
// The CR1604-VLZ has one op-amp in its preamp, so its `pre` and `diff` peaks are the same.
interface MixerSpec {
  name: string; stageA: (P: StageAValues) => Netlist; autoLevelDb: number[];
  limits: { pre: number; diff: number; eq: number; fader: number };
  rgMin: number; gainLegCap: number; linePad: number;
  preGain: (rg: number) => number;
  liteGain: (v: number, vc: number, rg: number) => number;
  litePre: (peak: number, L: number) => number;
  liteTrim: number;
}
const MIXERS = {
  vlzpro: {
    name: 'Mackie 1604-VLZ Pro', stageA, limits: LIMITS, autoLevelDb: AUTO_LEVEL_DB,
    rgMin: RG_MIN, gainLegCap: 1000e-6, linePad: linePad(5620, 1500),
    preGain: (rg) => (1 + 2 * RFB / rg) * 5110 / 10000,
    liteGain: (v, vc, rg) => (RFB / 10000) * (v + 2 * RFB * (v - vc) / rg),
    litePre: (peak, L) => Math.min(L, peak / (2 * RFB / 10000)),
    liteTrim: Math.pow(10, -0.3 / 20),
  },
  vlz: {
    name: 'Mackie CR1604-VLZ', stageA: stageAVlz, autoLevelDb: VLZ_AUTO_LEVEL_DB,
    limits: { pre: VCC - MODELS.NJM4560.headroom, diff: VCC - MODELS.NJM4560.headroom, ...MAIN_LIMITS },
    rgMin: VLZ_RG_MIN, gainLegCap: 470e-6, linePad: linePad(10000, 1300),
    preGain: vlzGain,
    liteGain: (v, vc, rg) => VLZ_RF * (v / VLZ_RE + 2 * (v - vc) / (rg + VLZ_PAIR_OHMS)),
    litePre: (peak) => peak,
    liteTrim: Math.pow(10, -0.33 / 20),
  },
} satisfies Record<string, MixerSpec>;
type Mixer = keyof typeof MIXERS;

export { MackieChannel, QUALITY, Oversampler, PRESET_TAPS, MIXERS, stageA, stageAVlz, stageB, stageC, takeParams, trimResistance, MODELS, LIMITS, DEFAULTS };
export type { ChannelOptions, ChannelParams, Input, Mixer, Quality, StageAValues, StageBValues, StageCValues };
