/*
 * colour-circuits-core.ts
 *
 * More colouring circuits, modelled part by part like the Mackie channel:
 *
 *   ts808  Ibanez TS808 Tube Screamer: 2SC1815 input buffer, JRC4558
 *          non-inverting clipper with 1N914 diodes in the feedback, tone stage,
 *          output buffer. Drive = the 500K DRIVE pot.
 *   fuzz   Dallas Arbiter Fuzz Face: two AC128 germanium PNPs, 9 V positive
 *          ground. Drive = the 1K FUZZ pot.
 *   tweed  Fender 5F1 Champ preamp: two 12AX7 triode stages with the 1M VOLUME
 *          pot between them, into the 6V6 grid. Drive = the VOLUME pot.
 *
 * circuit-solver.ts solves the netlists.
 * The C++ twin is plugin/Source/ColourCircuitsCore.cpp (the VST3): change the
 * two together and rerun plugin/tools/nulltest.sh.
 *
 * Values are from the published schematics and circuit analyses
 * (electrosmash.com Fuzz Face and Tube Screamer analyses, Fender 5F1 layout
 * as described by robrobinette.com and ampbooks.com). Device parameters marked
 * ASSUMED are typical values, not measured parts.
 *
 * Same API shape as MackieChannel: new ColourCircuit(sampleRate, { model,
 * drive, oversample, autoLevel, outputDb }), process(input, output),
 * setParams({...}), info().
 */
import { Circuit, Netlist, type Bjt, type Diode, type OpAmp, type Triode } from './circuit-solver.ts';
import { PRESET_TAPS, takeParams } from './mackie-channel-core.ts';

const MODELS = {
  // JRC4558: GBW 3 MHz, A0 100 dB (datasheet typicals). Swing headroom
  // ASSUMED 1.5 V to each rail on a 9 V single supply.
  JRC4558: { gbw: 3e6, sr: 1.7e6, a0: Math.pow(10, 100 / 20), headroom: 1.5, cc: 30e-12, rout: 50 },
  // 1N914 = 1N4148 die (LTspice standard.dio model).
  '1N914': { Is: 2.52e-9, N: 1.752 },
  // 2SC1815 GR: hFE 200-400. Is ASSUMED 1e-14 (typical small-signal NPN).
  '2SC1815': { type: 'npn', Is: 1e-14, Bf: 300, Br: 3, Vaf: 100 },
  // AC128 germanium PNP. Electrosmash gives beta 70-80 for Q1 and 110-130 for
  // Q2 in a good-sounding unit. Is ASSUMED 2e-7 (germanium Vbe ~0.2 V at
  // 0.3 mA), chosen so Q2's collector sits near the -4.5 V a Fuzz Face is
  // biased to. Leakage is not modelled separately.
  AC128_Q1: { type: 'pnp', Is: 2e-7, Bf: 75, Br: 5, Vaf: 40 },
  AC128_Q2: { type: 'pnp', Is: 2e-7, Bf: 120, Br: 5, Vaf: 40 },
  // 12AX7 Koren parameters (Koren 1996 / Duncan tube data). Grid conduction
  // ASSUMED: about 1.5 kOhm above +0.2 V, smooth 0.1 V knee.
  '12AX7': { mu: 100, ex: 1.4, kg1: 1060, kp: 600, kvb: 300, rgk: 1500, vg0: 0.2, gw: 0.1 },
  // 6V6 grid-cathode junction as a diode, for where the preamp drives it
  // into grid current. ASSUMED.
  GRID6V6: { Is: 1e-8, N: 2 },
} satisfies Record<string, Bjt | Diode | OpAmp | Triode>;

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
// Circuits
// ===========================================================================
// audio ("A") taper: 10% of the track at mid rotation
function aTaper(rot: number) { const b = 81; return (Math.pow(b, rot) - 1) / (b - 1); }
// a pot as two variable resistors either side of the wiper; ratio = wiper's
// share of the track measured from endB
function potRV(n: Netlist, endA: string, wiper: string, endB: string, total: number, ratio: () => number) {
  n.RV(endA, wiper, () => Math.max(1, total * (1 - ratio())));
  n.RV(wiper, endB, () => Math.max(1, total * ratio()));
}

interface CircuitValues { drive: number; fuzz: number; gvol: number; vol: number }
interface CircuitSpec {
  name: string; desc: string; fullScaleVolts: number; supplies: number[];
  setDrive(P: CircuitValues, d: number): void;
  build(P: CircuitValues): Netlist;
}
const CIRCUITS = {
  ts808: {
    name: 'Tube Screamer',
    desc: 'Ibanez TS808: JRC4558 op-amp with 1N914 diodes in its feedback, mid-hump tone stage.',
    fullScaleVolts: 1.0, // 0 dBFS = 1 V peak at the input jack (a hot pickup)
    supplies: [9],
    // DRIVE pot P1 500K log, in series with R6 51K
    setDrive(P, d) { P.drive = 500e3 * aTaper(d); },
    build(P) {
      const n = new Netlist();
      n.V('in', 'IN'); n.V('vcc', 'VCC');
      // 4.5 V bias: R32/R33 10K divider, C17 100u
      n.R('VCC', 'VB', 10e3); n.R('VB', '0', 10e3); n.C('VB', '0', 100e-6, true);
      // input buffer: R1 1K, C1 0.02u, R2 510K bias, Q1 emitter follower, R3 10K
      n.R('IN', 'I1', 1e3); n.C('I1', 'B1', 0.02e-6); n.R('B1', 'VB', 510e3);
      n.Q('VCC', 'B1', 'E1', MODELS['2SC1815']); n.R('E1', '0', 10e3);
      // clipping amp U1A: C2 1u, R5 10K to bias, R4 4K7 + C3 0.047u to ground,
      // feedback R6 51K + DRIVE, C4 51p, D1/D2 1N914 anti-parallel
      n.C('E1', 'P', 1e-6); n.R('P', 'VB', 10e3);
      n.R('N', 'M', 4.7e3); n.C('M', '0', 0.047e-6);
      n.R('O1', 'F', 51e3); n.RV('F', 'N', () => Math.max(1, P.drive));
      n.C('O1', 'N', 51e-12);
      n.D('O1', 'N', MODELS['1N914']); n.D('N', 'O1', MODELS['1N914']);
      n.U('U1A', 'P', 'N', 'O1', MODELS.JRC4558, 9, 0);
      // tone: R7 1K + C5 0.22u low-pass, U1B with the 20K TONE pot between its
      // inputs, wiper through R10 220R + C6 0.22u to AC ground. Tone at noon.
      n.R('O1', 'T1', 1e3); n.C('T1', '0', 0.22e-6);
      n.R('T1', 'TP', 1e3); n.R('TP', 'VB', 10e3);
      n.R('TP', 'TW', 10e3); n.R('TW', 'TN', 10e3);
      n.R('TW', 'TR', 220); n.C('TR', 'VB', 0.22e-6);
      n.R('O2', 'TN', 1e3);
      n.U('U1B', 'TP', 'TN', 'O2', MODELS.JRC4558, 9, 0);
      // output: C7 1u to the 100K LEVEL pot (full up), C8 to Q3 biased by
      // 510K, R13 10K emitter, 100R + C9 10u, 10K load
      n.C('O2', 'L1', 1e-6); n.R('L1', '0', 100e3);
      n.C('L1', 'B3', 1e-6); n.R('B3', 'VB', 510e3);
      n.Q('VCC', 'B3', 'E3', MODELS['2SC1815']); n.R('E3', '0', 10e3);
      n.R('E3', 'OX', 100); n.C('OX', 'OUT', 10e-6); n.R('OUT', '0', 10e3);
      n.out('out', 'OUT'); n.out('clip', 'O1');
      return n;
    },
  },

  fuzz: {
    name: 'Fuzz Face',
    desc: 'Dallas Arbiter Fuzz Face: two AC128 germanium transistors, 9 V positive ground.',
    fullScaleVolts: 1.0,
    supplies: [-9],
    // Drive turns up the FUZZ pot (1K linear) and the guitar's own volume
    // pot together. Backing the guitar volume off is how a Fuzz Face is
    // cleaned up: it lowers the level and raises the source impedance the
    // germanium input sees.
    setDrive(P, d) { P.fuzz = 1 - Math.pow(1 - d, 3); P.gvol = aTaper(0.7 + 0.3 * d); },
    build(P) {
      const n = new Netlist();
      n.V('in', 'IN'); n.V('vee', 'VEE');
      // source: a passive pickup (ASSUMED 8K) through a 250K audio volume pot
      n.R('IN', 'PU', 8e3);
      potRV(n, 'PU', 'I0', '0', 250e3, () => P.gvol);
      n.C('I0', 'B1', 2.2e-6);                                  // C1 2.2u
      n.Q('C1', 'B1', '0', MODELS.AC128_Q1); n.R('C1', 'VEE', 33e3); // Q1, R1 33K
      n.Q('C2', 'C1', 'E2', MODELS.AC128_Q2);                   // Q2
      n.R('C2', 'X', 8.2e3); n.R('X', 'VEE', 470);              // R3 8K2, R2 470R
      n.R('E2', 'B1', 100e3);                                   // R4 100K feedback
      potRV(n, 'E2', 'W', '0', 1000, () => P.fuzz);             // FUZZ 1K
      n.C('W', '0', 20e-6);                                     // C2 20u from the wiper
      n.C('X', 'OUT', 0.01e-6); n.R('OUT', '0', 500e3);         // C3 10n, VOLUME 500K full up
      n.out('out', 'OUT'); n.out('clip', 'C2');
      return n;
    },
  },

  tweed: {
    name: 'Tweed Champ',
    desc: 'Fender 5F1 Champ preamp: two 12AX7 stages with the volume pot between them, into the 6V6 grid.',
    fullScaleVolts: 1.0,
    supplies: [250, 20],
    // VOLUME 1M audio taper. Drive 0 is a low (clean) setting, not off.
    setDrive(P, d) { P.vol = aTaper(0.2 + 0.8 * d); },
    build(P) {
      const n = new Netlist();
      n.V('in', 'IN'); n.V('bp', 'BP'); n.V('vk6', 'K6');
      // V1A: 68K grid stopper, 100K plate, 1K5 cathode with 25u bypass
      n.R('IN', 'G1', 68e3);
      n.TRI('P1', 'G1', 'K1', MODELS['12AX7']);
      n.C('G1', 'P1', 1.7e-12); n.C('G1', 'K1', 1.6e-12); // 12AX7 Cgp, Cgk
      n.R('P1', 'BP', 100e3); n.R('K1', '0', 1500); n.C('K1', '0', 25e-6);
      // coupling 0.022u into the VOLUME pot; the wiper is V1B's grid
      n.C('P1', 'VT', 0.022e-6);
      potRV(n, 'VT', 'G2', '0', 1e6, () => P.vol);
      // V1B: 100K plate, 1K5 cathode unbypassed (the feedback point; the
      // output-transformer feedback itself is not modelled)
      n.TRI('P2', 'G2', 'K2', MODELS['12AX7']);
      n.C('G2', 'P2', 1.7e-12); n.C('G2', 'K2', 1.6e-12);
      n.R('P2', 'BP', 100e3); n.R('K2', '0', 1500);
      // 0.022u into the 6V6 grid: 220K grid leak, grid-cathode diode at the
      // 6V6 cathode-bias voltage (about +20 V on its 470R)
      n.C('P2', 'OUT', 0.022e-6); n.R('OUT', '0', 220e3);
      n.D('OUT', 'G6', MODELS.GRID6V6); n.R('G6', 'K6', 1000);
      n.out('out', 'OUT'); n.out('clip', 'P2');
      return n;
    },
  },
} satisfies Record<string, CircuitSpec>;
type Model = keyof typeof CIRCUITS;

const AUTO_LEVEL_SUFFIX = { lite: 'Lite', lite2: 'Lite2' } as const;
type ColourQuality = keyof typeof AUTO_LEVEL_SUFFIX;
type AutoLevelKey = `${Model}${'' | (typeof AUTO_LEVEL_SUFFIX)[ColourQuality]}`;

// Auto level: loudness of each circuit against Drive (K-weighted, the four
// bundled bass samples), dB at Drive 0, 0.05 ... 1, measured by
// tools/colour-autolevel.ts (QUALITY=lite for the Lite tables). The output is scaled by the inverse, so the
// loudness stays where the dry signal was.
const AUTO_LEVEL_DB: Record<AutoLevelKey, number[]> = {
  ts808: [-0.98,  -0.95,  -0.93,  -0.89,  -0.85,  -0.81,  -0.76,  -0.7,  -0.64,  -0.57,  -0.5,  -0.43,  -0.36,  -0.29,  -0.22,  -0.16,  -0.11,  -0.06,  -0.01,  0.02,  0.06],
  fuzz: [-13.9,  -12.92,  -11.59,  -10.38,  -9.35,  -8.49,  -7.75,  -7.12,  -6.58,  -6.12,  -5.71,  -5.34,  -5,  -4.68,  -4.39,  -4.16,  -3.98,  -3.87,  -3.82,  -3.87,  -4.06],
  ts808Lite: [-0.8,  -0.77,  -0.74,  -0.7,  -0.66,  -0.61,  -0.55,  -0.48,  -0.4,  -0.32,  -0.22,  -0.12,  -0.02,  0.09,  0.19,  0.29,  0.39,  0.49,  0.57,  0.65,  0.72],
  fuzzLite: [-14.46,  -13.16,  -11.89,  -10.69,  -9.59,  -8.61,  -7.76,  -7.03,  -6.41,  -5.88,  -5.43,  -5.03,  -4.68,  -4.36,  -4.08,  -3.85,  -3.67,  -3.53,  -3.42,  -3.33,  -3.22],
  tweedLite: [26.35,  28.58,  30.54,  32.31,  33.97,  35.53,  37.04,  38.47,  39.81,  41.01,  42.05,  42.91,  43.62,  44.2,  44.67,  45.06,  45.37,  45.64,  45.86,  46.06,  46.23],
  ts808Lite2: [-0.83,  -0.81,  -0.78,  -0.75,  -0.72,  -0.68,  -0.64,  -0.59,  -0.53,  -0.48,  -0.41,  -0.35,  -0.29,  -0.23,  -0.17,  -0.12,  -0.07,  -0.03,  0.01,  0.04,  0.07],
  fuzzLite2: [-14.46,  -13.15,  -11.88,  -10.67,  -9.57,  -8.6,  -7.75,  -7.02,  -6.41,  -5.88,  -5.43,  -5.03,  -4.68,  -4.36,  -4.08,  -3.86,  -3.68,  -3.54,  -3.43,  -3.35,  -3.24],
  tweedLite2: [26.86,  29.01,  30.67,  32.01,  33.14,  34.08,  34.87,  35.54,  36.11,  36.61,  37.05,  37.44,  37.78,  38.09,  38.37,  38.62,  38.85,  39.06,  39.27,  39.49,  39.63],
  tweed: [26.99,  29.23,  31.15,  32.88,  34.46,  35.86,  37.05,  38.02,  38.79,  39.42,  39.94,  40.37,  40.75,  41.08,  41.38,  41.66,  41.93,  42.22,  42.54,  42.95,  43.62],
};
function autoLevelGain(model: AutoLevelKey, rot: number) {
  const t = AUTO_LEVEL_DB[model]; if (!t) return 1;
  const x = Math.min(1, Math.max(0, rot)) * (t.length - 1), i = Math.min(t.length - 2, Math.floor(x)), f = x - i;
  return Math.pow(10, -(t[i] + f * (t[i + 1] - t[i])) / 20);
}

const DRIVE_TICK = 5e-3;
const DEFAULTS = { model: 'ts808' as Model, drive: 0.3, driveSlewMs: 30, outputDb: 0, autoLevel: true };
type ColourParams = typeof DEFAULTS;
type ColourOptions = Partial<ColourParams> & { quality?: ColourQuality; oversample?: number };
type Samples = Float32Array | Float64Array;

// ===========================================================================
// Lite: each circuit reduced to a few filters and a smooth clipper, run at 4x
// (quality: 'lite'). Not a circuit solve. The filter corners come from the
// parts, the gains and clip levels from the full model (small-signal gain at
// 1 kHz, output swing at full drive), and each has its own auto-level table.
// Only exp and arithmetic, so the C++ twin rounds the same.
// ===========================================================================
const tanhE = (u: number) => (u > 20 ? 1 : u < -20 ? -1 : 1 - 2 / (Math.exp(2 * u) + 1));
const sclip = (u: number, lo: number, hi: number) => (u > 0 ? hi * tanhE(u / hi) : lo * tanhE(u / lo)); // soft limits +hi / -lo
// harder knee: u / (1 + (u/L)^4)^(1/4), limits +hi / -lo
const hclip = (u: number, lo: number, hi: number) => { const r = u / (u > 0 ? hi : lo), r2 = r * r; return u / Math.pow(1 + r2 * r2, 0.25); };
const bend = (u: number, k: number) => u + k * u * u; // square-law bend, on a clipped (bounded) signal so it stays monotonic
const pole = (fc: number, T: number) => Math.exp(-2 * Math.PI * fc * T); // one-pole low-pass coefficient
// Fuzz Face small-signal gain at 1 kHz against Drive, dB, measured from the full model
const FUZZ_LITE_GAIN_DB = [-12.94, -11.42, -9.81, -8.11, -6.3, -4.37, -2.31, -0.1, 2.28, 4.85, 7.62, 10.62, 13.85, 17.32, 20.97, 24.69, 28.33, 31.75, 35.09, 38.65, 45.17];
function tableAt(t: number[], rot: number) {
  const x = Math.min(1, Math.max(0, rot)) * (t.length - 1), i = Math.min(t.length - 2, Math.floor(x)), f = x - i;
  return t[i] + f * (t[i + 1] - t[i]);
}
const TS_LITE_TRIM = Math.pow(10, -2.2 / 20);  // the tone stage's loss at noon (lines the 1 kHz gain up)
const TWEED_A1 = 55, TWEED_A2 = 26;            // stage gains (V1A bypassed, V1B with 1K5 unbypassed)
const TWEED_BEND = 0.1, TWEED_BEND2 = 0.03;    // square-law bend of each stage (V1B's is flattened by its cathode feedback)

type LiteState = ReturnType<typeof liteInit>;
function liteInit(model: Model, T: number) {
  const s = new Float64Array(6); // filter states
  const a = {
    in: pole(15.6, T),            // TS: C1 0.02u into the 510K bias; Fuzz: C1 2.2u; Tweed: unused
    hp: pole(720, T),             // TS: R4 4K7 + C3 47n
    tone: pole(723, T),           // TS: R7 1K + C5 0.22u
    miller: pole(14000, T),       // Tweed: 68K stopper into V1A's Miller capacitance
    out: pole(model === 'tweed' ? 33 : model === 'fuzz' ? 32 : 1.6, T), // output coupling
  };
  return { vd: 0, s, a, fb: 0, g: 0 };
}
function liteFb(P: CircuitValues, T: number) { return pole(1 / (2 * Math.PI * (51e3 + P.drive) * 51e-12), T); } // TS: C4 across the feedback


// one lite step at the oversampled rate: x in volts at the input jack, returns volts out
function liteStep(model: Model, L: LiteState, P: CircuitValues, x: number) {
  const st = L.s, a = L.a;
  if (model === 'ts808') {
    const x1 = x - (st[0] = st[0] + (1 - a.in) * (x - st[0]));          // input coupling high-pass
    const xh = x1 - (st[1] = st[1] + (1 - a.hp) * (x1 - st[1]));        // 4K7 + 47n leg
    const g = (51e3 + P.drive) / 4.7e3;
    const v = (st[2] = st[2] + (1 - L.fb) * (g * xh - st[2]));          // C4 in the feedback
    const o1 = x1 + sclip(v, 0.42, 0.40);                               // D1/D2 limit the feedback voltage
    const t = (st[3] = st[3] + (1 - a.tone) * (o1 - st[3]));
    return t * TS_LITE_TRIM;
  }
  if (model === 'fuzz') {
    const x1 = x - (st[0] = st[0] + (1 - a.in) * (x - st[0]));
    const y = hclip(L.g * x1, 0.28, 0.20);                              // Q2 saturates one way, cuts off the other
    return y - (st[1] = st[1] + (1 - a.out) * (y - st[1]));
  }
  // tweed
  const x1 = (st[0] = st[0] + (1 - a.miller) * (x - st[0]));
  // each stage: cutoff below and grid current above, then the triode's square-law bend
  const y1 = -TWEED_A1 * bend(hclip(x1, 1.8, 1.0), TWEED_BEND);         // V1A
  const v2 = P.vol * y1;
  const y2 = -TWEED_A2 * bend(hclip(v2, 3.0, 5.0), TWEED_BEND2);        // V1B through the VOLUME pot
  const y3 = y2 > 0 ? 25 * tanhE(y2 / 25) : y2;                         // 6V6 grid current
  return y3 - (st[1] = st[1] + (1 - a.out) * (y3 - st[1]));
}

// 'lite2' (experimental): the same reductions, but the one nonlinear node in
// each circuit is solved with its reactive parts, so they interact:
//   TS     the clipping diodes, C4 and the feedback resistor are solved together
//          against the 4K7 + 47n leg (one node, Newton): clipping changes the tone
//   Fuzz   Q1's base current on the clipping side charges C1 2.2u, so the bias
//          shifts with playing: gating and sputter, recovering as C1 discharges
//   Tweed  grid current through each coupling cap (into V1B and the 6V6) charges
//          it and shifts the bias: blocking, sag and recovery
const TS2 = { R4: 4.7e3, C3: 0.047e-6, C4: 51e-12, Is: 2.52e-9, nvt: 1.752 * 0.025852 };
function tsFeedback(L: LiteState, P: CircuitValues, i: number, T: number) {
  // solve i = vd/Rf + C4 (vd - vd0)/T + 2 Is sinh(vd/nVt) for vd (backward Euler on C4)
  const g = 1 / (51e3 + P.drive) + TS2.C4 / T, rhs = i + TS2.C4 / T * L.vd, nvt = TS2.nvt, k = 2 * TS2.Is;
  let v = L.vd;
  for (let it = 0; it < 12; it++) {
    const e = Math.exp(v / nvt), sh = (e - 1 / e) / 2, ch = (e + 1 / e) / 2;
    const f = g * v + k * sh - rhs, df = g + k * ch / nvt;
    let dv = -f / df;
    if (dv > 0.05) dv = 0.05; else if (dv < -0.05) dv = -0.05;
    v += dv;
    if (dv < 1e-9 && dv > -1e-9) break;
  }
  L.vd = v;
  return v;
}
function liteStep2(model: Model, L: LiteState, P: CircuitValues, x: number, T: number) {
  const st = L.s, a = L.a;
  if (model === 'ts808') {
    const x1 = x - (st[0] = st[0] + (1 - a.in) * (x - st[0]));
    // the leg R4 + C3 from the inverting input (at x1) to ground, backward Euler
    const kc = T / (TS2.R4 * TS2.C3);
    st[1] = (st[1] + kc * x1) / (1 + kc);
    const i = (x1 - st[1]) / TS2.R4;
    const o1 = x1 + tsFeedback(L, P, i, T);
    const t = (st[3] = st[3] + (1 - a.tone) * (o1 - st[3]));
    return t * TS_LITE_TRIM;
  }
  if (model === 'fuzz') {
    // C1 as an explicit cap: the input high-pass, plus base current on the clipping side
    const x1 = x - st[0];
    const u = L.g * x1, y = hclip(u, 0.28, 0.20);
    const over = u > 0 ? (u - y) / L.g : 0;                              // drive beyond the clip, in input volts
    st[0] = st[0] + (1 - a.in) * (x - st[0]) + T * over / (10e3 * 2.2e-6); // C1 charges through about 10K of source
    return y - (st[1] = st[1] + (1 - a.out) * (y - st[1]));
  }
  // tweed. Signals are relative to each grid's bias; grid current starts 1 V above it.
  const x1 = (st[0] = st[0] + (1 - a.miller) * (x - st[0]));
  const g1 = x1 > 1 ? 1 + (x1 - 1) * (1500 / (1500 + 68e3)) : x1;       // V1A grid through the 68K stopper
  const y1 = -TWEED_A1 * bend(hclip(g1, 1.8, 8), TWEED_BEND);
  // V1B: 0.022u coupling cap into the VOLUME pot, the wiper drives the grid
  const rs = 38e3 * P.vol + 1e6 * P.vol * (1 - P.vol);                   // source impedance at the wiper
  let v2 = P.vol * y1 - st[2];
  let ig = 0;
  if (v2 > 1) { ig = (v2 - 1) / (rs + 1500); v2 = 1 + ig * 1500; }
  st[2] += T * (ig - st[2] / (1e6 + 38e3)) / 0.022e-6;                   // charges with grid current, leaks through the pot
  const y2 = -TWEED_A2 * bend(hclip(v2, 3.0, 8), TWEED_BEND2);
  // 6V6 grid: 0.022u into 220K, grid current above its bias (+20 V on the 470R)
  let v3 = y2 - st[3], ig3 = 0;
  if (v3 > 20) { ig3 = (v3 - 20) / (38e3 + 1000); v3 = 20 + ig3 * 1000; }
  st[3] += T * (ig3 - st[3] / (220e3 + 38e3)) / 0.022e-6;
  return v3 - (st[1] = st[1] + (1 - a.out) * (v3 - st[1]));
}

class ColourCircuit {
  declare fs: number; declare lite: boolean; declare lite2: boolean;
  declare os: number; declare T: number; declare ovs: Oversampler; declare osBuf: Float64Array;
  declare p: ColourParams; declare P: CircuitValues; declare def: CircuitSpec;
  declare alKey: AutoLevelKey;
  declare driveNow: number; declare driveMid: number;
  declare slewA: number; declare slewTick: number; declare slewCount: number;
  declare inGain: number; declare outGainBase: number; declare outGain: number;
  declare L: LiteState;
  declare cir: Circuit; declare u: Float64Array; declare ixOut: number; declare ixClip: number; declare dc: number;
  declare steps: number; declare peak: number;

  constructor(sampleRate: number, opts: ColourOptions = {}) {
    this.fs = sampleRate;
    this.lite = opts.quality === 'lite' || opts.quality === 'lite2'; this.lite2 = opts.quality === 'lite2';
    this.os = this.lite ? 4 : opts.oversample || 1;
    this.T = 1 / (this.fs * this.os);
    this.ovs = new Oversampler(this.os);
    this.p = Object.assign({}, DEFAULTS);
    takeParams(this.p, opts);
    this.osBuf = new Float64Array(this.os);
    this.steps = 0; this.peak = 0;
    this._build();
  }

  _build() {
    const def: CircuitSpec = this.def = CIRCUITS[this.p.model];
    if (!def) throw new Error('unknown circuit ' + this.p.model);
    this.P = { drive: 0, fuzz: 0, gvol: 0, vol: 0 };
    this.driveNow = this.driveMid = this.p.drive;
    def.setDrive(this.P, this.driveNow);
    this.alKey = `${this.p.model}${this.lite2 ? AUTO_LEVEL_SUFFIX.lite2 : this.lite ? AUTO_LEVEL_SUFFIX.lite : ''}`;
    if (this.lite) {
      this.L = liteInit(this.p.model, this.T); this._liteDrive();
      this.slewCount = 0; this._derive(); return;
    }
    this.cir = new Circuit(def.build(this.P), this.T);
    this.u = Float64Array.from([0, ...def.supplies]);
    this.cir.settle(this.u, this.T);
    this.ixOut = this.cir.outNames.indexOf('out'); this.ixClip = this.cir.outNames.indexOf('clip');
    // remove the DC operating point at the output (the coupling caps would,
    // but slowly after power-up)
    this.dc = this.cir.y[this.ixOut];
    this.slewCount = 0;
    this._derive();
  }

  _liteDrive() {
    const L = this.L;
    if (this.p.model === 'ts808') L.fb = liteFb(this.P, this.T);
    if (this.p.model === 'fuzz') L.g = Math.pow(10, tableAt(FUZZ_LITE_GAIN_DB, this.driveNow) / 20);
  }

  _derive() {
    const p = this.p, tau = Math.max(0, p.driveSlewMs) / 1000;
    this.slewA = tau > 0 ? 1 - Math.exp(-2 * this.T / tau) : 1;
    this.slewTick = Math.max(1, Math.round(DRIVE_TICK / this.T));
    this.inGain = this.def.fullScaleVolts;
    this.outGainBase = Math.pow(10, p.outputDb / 20) / this.def.fullScaleVolts;
    this.outGain = this.outGainBase * (p.autoLevel ? autoLevelGain(this.alKey, this.driveNow) : 1);
  }

  setParams(o: Partial<ColourParams> = {}) {
    const modelChange = o.model !== undefined && o.model !== this.p.model;
    takeParams(this.p, o);
    if (modelChange) this._build(); else this._derive();
  }

  info() {
    return {
      name: this.def.name, desc: this.def.desc, latencySamples: this.ovs.latency, driveNow: this.driveNow,
      autoLevelDb: this.p.autoLevel ? 20 * Math.log10(autoLevelGain(this.alKey, this.p.drive)) : 0,
      avgIterations: this.steps && !this.lite ? this.cir.iters / this.steps : 0,
      substeps: this.lite ? 0 : this.cir.substeps, unconverged: this.lite ? 0 : this.cir.fails,
    };
  }

  _processLite<O extends Samples>(input: Samples, output: O, n: number) {
    const os = this.os, buf = this.osBuf, L = this.L, P = this.P, model = this.p.model, target = this.p.drive;
    let gliding = this.driveNow !== target;
    for (let s = 0; s < n; s++) {
      const up = this.ovs.up(input[s] * this.inGain);
      for (let k = 0; k < os; k++) {
        if (gliding) {
          const a = this.slewA, m1 = this.driveMid += (target - this.driveMid) * a;
          let d = this.driveNow + (m1 - this.driveNow) * a;
          if (Math.abs(target - d) < 1e-5 && Math.abs(target - m1) < 1e-5) { d = this.driveMid = target; gliding = false; }
          this.driveNow = d;
          this.def.setDrive(P, d); this._liteDrive();
          if (this.p.autoLevel) this.outGain = this.outGainBase * autoLevelGain(this.alKey, d);
        }
        buf[k] = this.lite2 ? liteStep2(model, L, P, up[k], this.T) : liteStep(model, L, P, up[k]);
      }
      output[s] = this.ovs.down(buf) * this.outGain;
    }
    return output;
  }

  readPeaks() { const p = this.peak; this.peak = 0; return { clip: p }; }

  process<O extends Samples>(input: Samples, output: O, n = input.length): O {
    if (this.lite) return this._processLite(input, output, n);
    const os = this.os, buf = this.osBuf, C = this.cir, u = this.u, io = this.ixOut, ic = this.ixClip;
    const target = this.p.drive;
    let gliding = this.driveNow !== target;
    for (let s = 0; s < n; s++) {
      const up = this.ovs.up(input[s] * this.inGain);
      for (let k = 0; k < os; k++) {
        if (gliding) {
          const a = this.slewA, m1 = this.driveMid += (target - this.driveMid) * a;
          let d = this.driveNow + (m1 - this.driveNow) * a;
          if (Math.abs(target - d) < 1e-5 && Math.abs(target - m1) < 1e-5) { d = this.driveMid = target; gliding = false; }
          this.driveNow = d;
          this.def.setDrive(this.P, d);
          if (this.p.autoLevel) this.outGain = this.outGainBase * autoLevelGain(this.alKey, d);
          if (!gliding || ++this.slewCount >= this.slewTick) { this.slewCount = 0; C.setT(this.T); }
          else C.updateRV();
        }
        u[0] = up[k];
        C.step(u); this.steps++;
        const pc = Math.abs(C.y[ic]); if (pc > this.peak) this.peak = pc;
        buf[k] = C.y[io] - this.dc;
      }
      this.dc += 1e-5 * (C.y[io] - this.dc) * os; // very slow DC tracker (about 0.3 Hz)
      output[s] = this.ovs.down(buf) * this.outGain;
    }
    return output;
  }
}

export { ColourCircuit, CIRCUITS, MODELS, DEFAULTS, AUTO_LEVEL_DB, AUTO_LEVEL_SUFFIX };
export type { ColourOptions, ColourParams, ColourQuality, Model };
