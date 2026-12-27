/*
 * circuit-solver.ts
 *
 * The solver both JS cores share: Netlist holds a circuit's parts, and Circuit
 * solves them one time step at a time. The parts and circuits are in the cores.
 * No Web Audio, no DOM: it runs in an AudioWorklet or Node, and ports line
 * for line to C++.
 * Its C++ twin is Netlist and Circuit in plugin/Source/MackieChannelCore.cpp:
 * change the two together and rerun plugin/tools/nulltest.sh.
 *
 * How it works
 * ------------
 * Each stage is a netlist of the real parts. The netlist is turned into a
 * modified-nodal-analysis system once per control change; every linear part
 * (resistors, capacitors, inductors, sources, op-amp output buffers) is folded
 * into fixed matrices, leaving a small nonlinear system in the device port
 * voltages only (the "DK" / nodal K-method). That system is solved by Newton
 * iteration every oversampled sample. Capacitors and inductors are discretised
 * with the trapezoidal rule, or backward Euler for the ones whose time constant
 * is far above the audio band (RF filters, op-amp compensation), which keeps
 * the stiff parts stable.
 *
 * Devices
 *   BJT     Ebers-Moll transport model with Early effect (Gummel-Poon
 *           DC core without high-injection terms).
 *   Diode   Shockley.
 *   Op-amp  Macromodel: input transconductance into an integrator node
 *           (datasheet gain-bandwidth and open-loop gain), clamp to the
 *           datasheet output swing, output resistance. Clipping, loop
 *           break-up and recovery come out of the circuit.
 *   Triode  Koren plate-current model plus a smooth grid-conduction diode.
 */
const VT = 0.025852; // thermal voltage at 27 C
// Op-amp output swing limit inside the macromodel: beyond the swing the
// integrator node is held by a 0.1 S conductance (tens of mV at the mA the
// input stage can push into it), with a 2 mV smooth knee.
const CLAMP_G = 0.1, CLAMP_W = 0.002;

export interface Bjt { type: 'pnp' | 'npn'; Is: number; Bf: number; Br: number; Vaf: number }
export interface Diode { Is: number; N: number }
export interface OpAmp { gbw: number; sr: number; a0: number; headroom: number; cc: number; rout: number }
export interface Triode { mu: number; ex: number; kg1: number; kp: number; kvb: number; rgk: number; vg0: number; gw: number }

// ===========================================================================
// Netlist
// ===========================================================================
type Resistance = number | (() => number);
type VariableResistor = { k: 'RV'; a: string; b: string; r: () => number; g0: number };
type NodeFields = { a?: string; b?: string; c?: string; e?: string; p?: string; n?: string; x?: string; o?: string };
type Part = NodeFields & (
  | { k: 'R'; a: string; b: string; r: Resistance }
  | VariableResistor
  | { k: 'C' | 'L'; a: string; b: string; val: number; be: boolean }
  | { k: 'V'; a: string; idx: number }
  | { k: 'D'; a: string; b: string; m: Diode }
  | { k: 'Q'; c: string; b: string; e: string; m: Bjt }
  | { k: 'TRI'; c: string; b: string; e: string; m: Triode }
  | { k: 'GM'; p: string; n: string; x: string; gm: number }
  | { k: 'CLAMP'; x: string; hi: number; lo: number }
  | { k: 'BUF'; x: string; o: string; g: number }
);
export class Netlist {
  declare els: Part[];
  declare inputs: string[];
  declare outputs: Record<string, string>;
  constructor() { this.els = []; this.inputs = []; this.outputs = {}; }
  R(a: string, b: string, r: Resistance) { this.els.push({ k: 'R', a, b, r }); }
  // variable resistor (a pot moved while running): stamped at its value from
  // the last matrix build, plus a linear port carrying the difference
  RV(a: string, b: string, r: () => number) { this.els.push({ k: 'RV', a, b, r, g0: 0 }); }
  C(a: string, b: string, c: number, stiff?: boolean) { this.els.push({ k: 'C', a, b, val: c, be: !!stiff }); }
  L(a: string, b: string, l: number, stiff?: boolean) { this.els.push({ k: 'L', a, b, val: l, be: !!stiff }); }
  V(name: string, a: string) { this.inputs.push(name); this.els.push({ k: 'V', a, idx: this.inputs.length - 1 }); }
  D(a: string, b: string, m: Diode) { this.els.push({ k: 'D', a, b, m }); }
  Q(c: string, b: string, e: string, m: Bjt) { this.els.push({ k: 'Q', c, b, e, m }); }
  // triode: plate, grid, cathode
  TRI(p: string, g: string, k: string, m: Triode) { this.els.push({ k: 'TRI', c: p, b: g, e: k, m }); }
  // op-amp: rails are the numeric supply voltages
  U(name: string, inP: string, inN: string, out: string, m: OpAmp, vcc: number, vee: number) {
    const x = name + '.x';
    // integrator stage: gm into the compensation capacitance, finite DC gain
    const gm = 2 * Math.PI * m.gbw * m.cc;
    this.C(x, '0', m.cc, true);
    this.R(x, '0', m.a0 / gm);
    this.els.push({ k: 'GM', p: inP, n: inN, x, gm });
    this.els.push({ k: 'CLAMP', x, hi: vcc - m.headroom, lo: vee + m.headroom });
    this.els.push({ k: 'BUF', x, o: out, g: 1 / m.rout });
  }
  out(name: string, node: string) { this.outputs[name] = node; }
}

// ===========================================================================
// Small dense linear algebra
// ===========================================================================
function invert(A: Float64Array, n: number) { // Gauss-Jordan, returns new Float64Array
  const M = new Float64Array(n * 2 * n);
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i * 2 * n + j] = A[i * n + j]; M[i * 2 * n + n + i] = 1; }
  const w = 2 * n;
  for (let c = 0; c < n; c++) {
    let p = c, best = Math.abs(M[c * w + c]);
    for (let r = c + 1; r < n; r++) { const v = Math.abs(M[r * w + c]); if (v > best) { best = v; p = r; } }
    if (best < 1e-300) throw new Error('singular circuit matrix (floating node?)');
    if (p !== c) for (let j = 0; j < w; j++) { const t = M[c * w + j]; M[c * w + j] = M[p * w + j]; M[p * w + j] = t; }
    const d = 1 / M[c * w + c];
    for (let j = 0; j < w; j++) M[c * w + j] *= d;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = M[r * w + c]; if (f === 0) continue;
      for (let j = 0; j < w; j++) M[r * w + j] -= f * M[c * w + j];
    }
  }
  const R = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) R[i * n + j] = M[i * w + n + j];
  return R;
}

// ===========================================================================
// Compiled circuit: v = Dh*J + Du*u + K*i  (device port voltages)
//                   vr = Ah*J + Au*u + Ai*i (reactive branch voltages)
//                   y  = Oh*J + Ou*u + Oi*i (named outputs)
// ===========================================================================
interface Port { va: number; vb: number; ia: number; ib: number }
type Device =
  | { k: 'D'; p: number; Is: number; nvt: number }
  | { k: 'Q'; p: number; Is: number; Bf: number; Br: number; Vaf: number }
  | { k: 'TRI'; p: number; m: Triode }
  | { k: 'RV'; p: number; el: VariableResistor }
  | { k: 'CL'; p: number; hi: number; lo: number };
interface Reactive { a: number; b: number; k: 'C' | 'L'; val: number; be: boolean; g: number }
export class Circuit {
  declare net: Netlist;
  declare nodeIndex: Map<string, number>;
  declare N: number; declare nn: number; declare q: number; declare m: number; declare r: number;
  declare ports: Port[]; declare devs: Device[]; declare reac: Reactive[];
  declare clampsOnly: boolean;
  declare RV: Extract<Device, { k: 'RV' }>[]; declare RVg: Float64Array;
  declare QA: Float64Array; declare TA: Float64Array; declare DA: Float64Array; declare CA: Float64Array;
  declare lim: Int8Array; declare limA: Float64Array; declare limB: Float64Array;
  declare outNames: string[]; declare outNodes: number[];
  declare T: number; declare tol: number;
  declare fine?: Circuit; declare dirty?: boolean;
  declare factored: boolean;
  declare Dh: Float64Array; declare Du: Float64Array; declare K: Float64Array;
  declare Ah: Float64Array; declare Au: Float64Array; declare Ai: Float64Array;
  declare Oh: Float64Array; declare Ou: Float64Array; declare Oi: Float64Array;
  declare sP: SparseRows; declare sR: SparseRows; declare sO: SparseRows;
  declare J: Float64Array; declare v: Float64Array; declare i: Float64Array; declare p: Float64Array;
  declare f: Float64Array; declare jac: Float64Array; declare dI: Float64Array; declare dx: Float64Array;
  declare y: Float64Array; declare vr: Float64Array; declare perm: Int32Array; declare invPiv: Float64Array;
  declare z: Float64Array;
  declare vtmp: Float64Array; declare ftmp: Float64Array; declare sx: Float64Array;
  declare physI: Float64Array; declare vSave: Float64Array; declare uPrev: Float64Array;
  declare iters: number; declare fails: number; declare substeps: number;
  declare contract: number; declare lastNorm: number;

  constructor(net: Netlist, T: number) {
    this.net = net;
    // node numbering
    const idx = new Map<string, number>(); idx.set('0', -1);
    const node = (n: string) => { let i = idx.get(n); if (i === undefined) { i = idx.size - 1; idx.set(n, i); } return i; };
    for (const e of net.els) for (const f of ['a', 'b', 'c', 'e', 'p', 'n', 'x', 'o'] as const) if (e[f] !== undefined) node(e[f]);
    for (const k in net.outputs) node(net.outputs[k]);
    this.nodeIndex = idx;
    const nn = idx.size - 1, nv = net.inputs.length, N = nn + nv;
    this.N = N; this.nn = nn; this.q = nv;
    // ports and reactive elements
    const ports: Port[] = []; // {va, vb, ia, ib}
    const devs: Device[] = [];
    const reac: Reactive[] = []; // {a, b, g, type}
    for (const e of net.els) {
      if (e.k === 'D') { devs.push({ k: 'D', p: ports.length, Is: e.m.Is, nvt: e.m.N * VT }); ports.push({ va: node(e.a), vb: node(e.b), ia: node(e.a), ib: node(e.b) }); }
      else if (e.k === 'Q') {
        const pnp = e.m.type === 'pnp';
        const B = node(e.b), C = node(e.c), E = node(e.e);
        // port1 = BE junction, port2 = BC junction, oriented forward for the polarity
        const p1 = pnp ? { va: E, vb: B, ia: E, ib: B } : { va: B, vb: E, ia: B, ib: E };
        const p2 = pnp ? { va: C, vb: B, ia: C, ib: B } : { va: B, vb: C, ia: B, ib: C };
        devs.push({ k: 'Q', p: ports.length, Is: e.m.Is, Bf: e.m.Bf, Br: e.m.Br, Vaf: e.m.Vaf });
        ports.push(p1, p2);
      } else if (e.k === 'TRI') {
        const G = node(e.b), P = node(e.c), K = node(e.e);
        // port1 = grid-cathode (grid current), port2 = plate-cathode (plate current)
        devs.push({ k: 'TRI', p: ports.length, m: e.m });
        ports.push({ va: G, vb: K, ia: G, ib: K }, { va: P, vb: K, ia: P, ib: K });
      } else if (e.k === 'CLAMP') { devs.push({ k: 'CL', p: ports.length, hi: e.hi, lo: e.lo }); ports.push({ va: node(e.x), vb: -1, ia: node(e.x), ib: -1 }); }
      else if (e.k === 'RV') { devs.push({ k: 'RV', p: ports.length, el: e }); ports.push({ va: node(e.a), vb: node(e.b), ia: node(e.a), ib: node(e.b) }); }
      else if (e.k === 'C' || e.k === 'L') reac.push({ a: node(e.a), b: node(e.b), k: e.k, val: e.val, be: e.be, g: 0 });
    }
    this.ports = ports; this.devs = devs; this.reac = reac;
    const qa: number[] = [], ta: number[] = [], da: number[] = [], ca: number[] = [], rv: Extract<Device, { k: 'RV' }>[] = [], lim = new Int8Array(ports.length);
    for (const d of devs) {
      if (d.k === 'Q') { qa.push(d.p, d.Is, d.Bf, d.Br, d.Vaf); lim[d.p] = 1; lim[d.p + 1] = 1; }
      else if (d.k === 'D') { da.push(d.p, d.Is, d.nvt); lim[d.p] = 2; }
      else if (d.k === 'RV') rv.push(d);
      else if (d.k === 'TRI') { const M = d.m; ta.push(d.p, M.mu, M.ex, M.kg1, M.kp, M.kvb, M.rgk, M.vg0, M.gw); lim[d.p] = 4; }
      else { ca.push(d.p, d.hi, d.lo); lim[d.p] = 3; }
    }
    this.clampsOnly = qa.length === 0 && ta.length === 0 && da.length === 0 && rv.length === 0;
    this.RV = rv; this.RVg = new Float64Array(rv.length); // conductance change since the last build
    this.QA = Float64Array.from(qa); this.TA = Float64Array.from(ta); this.DA = Float64Array.from(da); this.CA = Float64Array.from(ca); this.lim = lim;
    this.limA = new Float64Array(ports.length); this.limB = new Float64Array(ports.length);
    for (const d of devs) { if (d.k === 'TRI') this.limA[d.p] = d.m.vg0; if (d.k === 'D') this.limA[d.p] = d.nvt; if (d.k === 'CL') { this.limA[d.p] = d.hi; this.limB[d.p] = d.lo; } }
    this.m = ports.length; this.r = reac.length;
    this.outNames = Object.keys(net.outputs);
    this.outNodes = this.outNames.map((k) => node(net.outputs[k]));
    this.tol = 1e-18; // Newton converged when |dx|^2 < tol per port (V^2)
    this.setT(T);
  }

  gOf(re: Reactive, T: number) {
    if (re.k === 'C') return re.be ? re.val / T : 2 * re.val / T;
    return re.be ? T / re.val : T / (2 * re.val);
  }

  // (Re)build matrices for time step T with current element values.
  setT(T: number) {
    this.T = T;
    if (this.fine) this.fine.dirty = true;
    const { N, nn, net } = this;
    const node = (n: string) => {
      const i = this.nodeIndex.get(n);
      if (i === undefined) throw new Error(`node '${n}' was added to the netlist after this circuit was built. Build a new Circuit.`);
      return i;
    };
    const M = new Float64Array(N * N);
    const add = (i: number, j: number, v: number) => { if (i >= 0 && j >= 0) M[i * N + j] += v; };
    const stampG = (a: number, b: number, g: number) => { add(a, a, g); add(b, b, g); add(a, b, -g); add(b, a, -g); };
    for (const e of net.els) {
      if (e.k === 'R') stampG(node(e.a), node(e.b), 1 / (typeof e.r === 'function' ? e.r() : e.r));
      else if (e.k === 'RV') { e.g0 = 1 / e.r(); stampG(node(e.a), node(e.b), e.g0); }
      else if (e.k === 'V') { const a = node(e.a), row = nn + e.idx; add(a, row, 1); add(row, a, 1); }
      else if (e.k === 'BUF') { const o = node(e.o), x = node(e.x); add(o, o, e.g); add(o, x, -e.g); }
      else if (e.k === 'GM') { const x = node(e.x); add(x, node(e.p), -e.gm); add(x, node(e.n), e.gm); }
    }
    for (const re of this.reac) { re.g = this.gOf(re, T); stampG(re.a, re.b, re.g); }
    if (this.RVg) { this.RVg.fill(0); this.factored = false; }
    // tiny conductance to ground on every node keeps open-circuit nodes solvable
    for (let i = 0; i < nn; i++) M[i * N + i] += 1e-12;
    const S = invert(M, N);
    // incidence helpers: rows of S picked by a voltage incidence (va - vb)
    const rowDiff = (va: number, vb: number, out: Float64Array) => { for (let j = 0; j < N; j++) out[j] = (va >= 0 ? S[va * N + j] : 0) - (vb >= 0 ? S[vb * N + j] : 0); };
    const colDiff = (row: Float64Array, ia: number, ib: number) => (ia >= 0 ? row[ia] : 0) - (ib >= 0 ? row[ib] : 0);
    const { m, r, q } = this, o = this.outNodes.length;
    const tmp = new Float64Array(N);
    const build = (rows: number, getRow: (k: number, out: Float64Array) => void): [Float64Array, Float64Array, Float64Array] => {
      const H = new Float64Array(rows * r), U = new Float64Array(rows * q), I = new Float64Array(rows * m);
      for (let k = 0; k < rows; k++) {
        getRow(k, tmp);
        // rhs = -E_r^T J + U u - E_i^T i
        for (let j = 0; j < r; j++) H[k * r + j] = -colDiff(tmp, this.reac[j].a, this.reac[j].b);
        for (let j = 0; j < q; j++) U[k * q + j] = tmp[nn + j];
        for (let j = 0; j < m; j++) I[k * m + j] = -colDiff(tmp, this.ports[j].ia, this.ports[j].ib);
      }
      return [H, U, I];
    };
    [this.Dh, this.Du, this.K] = build(m, (k, t) => rowDiff(this.ports[k].va, this.ports[k].vb, t));
    [this.Ah, this.Au, this.Ai] = build(r, (k, t) => rowDiff(this.reac[k].a, this.reac[k].b, t));
    [this.Oh, this.Ou, this.Oi] = build(o, (k, t) => rowDiff(this.outNodes[k], -1, t));
    // the same products with the exact zeros left out (about half of stage A's
    // entries): rows over z = [J, u, i], summed in the same order, same result
    this.sP = sparseRows(m, [[this.Dh, r], [this.Du, q]]);
    this.sR = sparseRows(r, [[this.Ah, r], [this.Au, q], [this.Ai, m]]);
    this.sO = sparseRows(o, [[this.Oh, r], [this.Ou, q], [this.Oi, m]]);
    if (!this.J) {
      this.J = new Float64Array(r); this.v = new Float64Array(m); this.i = new Float64Array(m);
      this.p = new Float64Array(m); this.f = new Float64Array(m); this.jac = new Float64Array(m * m);
      this.dI = new Float64Array(m * 2); this.dx = new Float64Array(m); this.y = new Float64Array(o);
      this.vr = new Float64Array(r); this.perm = new Int32Array(m); this.invPiv = new Float64Array(m); this.z = new Float64Array(r + q + m);
      this.vtmp = new Float64Array(m); this.ftmp = new Float64Array(m); this.sx = new Float64Array(m); this.factored = false;
      this.physI = new Float64Array(r); this.vSave = new Float64Array(m); this.uPrev = new Float64Array(q);
      this.iters = 0; this.fails = 0; this.substeps = 0;
    }
  }

  // Evaluate device currents and their port derivatives at this.v.
  evalDevices() {
    const v = this.v, i = this.i, dI = this.dI;
    // BJTs: packed [p, Is, Bf, Br, Vaf]
    const QA = this.QA;
    for (let n = 0; n < QA.length; n += 5) {
      const p = QA[n], Is = QA[n + 1], Bf = QA[n + 2], Br = QA[n + 3], Vaf = QA[n + 4];
      const v1 = v[p], v2 = v[p + 1];
      const x1 = v1 / VT, x2 = v2 / VT;
      const e1 = x1 < 80 ? Math.exp(x1) : 5.54062238439351e34 * (1 + x1 - 80);
      const e2 = x2 < 80 ? Math.exp(x2) : 5.54062238439351e34 * (1 + x2 - 80);
      const d1 = x1 < 80 ? e1 : 5.54062238439351e34, d2 = x2 < 80 ? e2 : 5.54062238439351e34;
      const gf = Is * d1 / VT, gr = Is * d2 / VT;
      const ea = 1 - v2 / Vaf;
      const icc = Is * (e1 - e2);
      const ibf = Is / Bf * (e1 - 1), ibr = Is / Br * (e2 - 1);
      const ic = icc * ea - ibr;
      i[p] = ic + ibf + ibr; i[p + 1] = -ic;
      const dic1 = gf * ea, dic2 = -gr * ea - icc / Vaf - gr / Br;
      dI[2 * p] = dic1 + gf / Bf; dI[2 * p + 1] = dic2 + gr / Br;
      dI[2 * p + 2] = -dic1; dI[2 * p + 3] = -dic2;
    }
    // triodes (Koren 1996 plate current, smooth grid-conduction diode):
    // packed [p, mu, ex, kg1, kp, kvb, rgk, vg0, gw]
    const TA = this.TA;
    for (let n = 0; n < TA.length; n += 9) {
      const p = TA[n], mu = TA[n + 1], ex = TA[n + 2], kg1 = TA[n + 3], kp = TA[n + 4], kvb = TA[n + 5];
      const rgk = TA[n + 6], vg0 = TA[n + 7], gw = TA[n + 8];
      const vg = v[p], vp = v[p + 1];
      const zg = (vg - vg0) / gw;
      i[p] = gw / rgk * softplus(zg); dI[2 * p] = sigmoid(zg) / rgk + 1e-12; dI[2 * p + 1] = 0;
      const s = Math.sqrt(kvb + vp * vp), z = kp * (1 / mu + vg / s), Lz = softplus(z), sz = sigmoid(z);
      const e1 = vp * Lz / kp;
      if (e1 > 0) {
        const pw = Math.pow(e1, ex - 1), k2 = 2 / kg1;
        i[p + 1] = k2 * pw * e1;
        const dE1g = vp * sz / s, dE1p = Lz / kp - vp * vp * vg * sz / (s * s * s);
        dI[2 * p + 2] = k2 * ex * pw * dE1g + 0; dI[2 * p + 3] = k2 * ex * pw * dE1p + 1e-12;
      } else { i[p + 1] = 0; dI[2 * p + 2] = 0; dI[2 * p + 3] = 1e-12; }
    }
    // diodes: packed [p, Is, nVt]
    const DA = this.DA;
    for (let n = 0; n < DA.length; n += 3) {
      const p = DA[n], Is = DA[n + 1], nvt = DA[n + 2], x = v[p] / nvt;
      const e = x < 80 ? Math.exp(x) : 5.54062238439351e34 * (1 + x - 80);
      i[p] = Is * (e - 1); dI[2 * p] = Is * (x < 80 ? e : 5.54062238439351e34) / nvt + 1e-12; dI[2 * p + 1] = 0;
    }
    // variable resistors: the conductance change, a linear port
    const RV = this.RV, RVg = this.RVg;
    for (let n = 0; n < RV.length; n++) { const p = RV[n].p, g = RVg[n]; i[p] = g * v[p]; dI[2 * p] = g; dI[2 * p + 1] = 0; }
    // swing clamps: packed [p, hi, lo]
    const CA = this.CA;
    for (let n = 0; n < CA.length; n += 3) {
      const p = CA[n], a = (v[p] - CA[n + 1]) / CLAMP_W, b = (CA[n + 2] - v[p]) / CLAMP_W;
      if (a < -30 && b < -30) { i[p] = 0; dI[2 * p] = 1e-12; dI[2 * p + 1] = 0; continue; }
      i[p] = CLAMP_G * CLAMP_W * (softplus(a) - softplus(b));
      dI[2 * p] = CLAMP_G * (sigmoid(a) + sigmoid(b)) + 1e-12; dI[2 * p + 1] = 0;
    }
  }

  // residual f = v - p - K i(v) at this.v; returns squared norm
  residual(f: Float64Array) {
    const { m, K, v, i, p } = this;
    this.evalDevices();
    let nrm = 0;
    for (let k = 0; k < m; k++) {
      let s = 0; const row = k * m;
      let s0 = 0, s1 = 0, j = 0; // two interleaved partial sums (as the C++: a shorter dependency chain)
      for (; j + 1 < m; j += 2) { s0 += K[row + j] * i[j]; s1 += K[row + j + 1] * i[j + 1]; }
      if (j < m) s0 += K[row + j] * i[j];
      s = s0 + s1;
      const r = v[k] - p[k] - s; f[k] = r; nrm += r * r;
    }
    return nrm;
  }

  // Jacobian I - K dI/dv at the last evaluated point, LU-factored in place
  factor() {
    const { m, K, jac, dI, devs } = this;
    jac.fill(0);
    for (let k = 0; k < m; k++) jac[k * m + k] = 1;
    for (let di = 0; di < devs.length; di++) {
      const d = devs[di], p0 = d.p, w = d.k === 'Q' || d.k === 'TRI' ? 2 : 1;
      for (let a = 0; a < w; a++) for (let b = 0; b < w; b++) {
        const g = dI[2 * (p0 + b) + a]; if (g === 0) continue;
        const c = p0 + a, col = p0 + b;
        for (let k = 0; k < m; k++) jac[k * m + c] -= K[k * m + col] * g;
      }
    }
    luFactor(jac, m, this.perm, this.invPiv);
    this.factored = true;
  }

  // Solve one time step for inputs u. Returns iteration count.
  // Newton with a reused (chord) Jacobian while it converges fast, a fresh
  // Jacobian when it does not, and backtracking on the residual norm.
  _solve(u: Float64Array, maxIt: number) {
    const { m, r, q, J, v, p, f, dx, lim, limA, limB } = this;
    const z = this.z; z.set(J); for (let j = 0; j < q; j++) z[r + j] = u[j];
    sparseMul(this.sP, z, p);
    const v0 = this.vtmp, f1 = this.ftmp, sx = this.sx;
    // fast path for stages whose only devices are swing clamps: if every
    // clamp is far from its limits with zero clamp current, the step is linear
    if (this.clampsOnly) {
      const CA = this.CA; let far = true;
      for (let n = 0; n < CA.length; n += 3) { const x = p[CA[n]]; if (x > CA[n + 1] - 0.6 || x < CA[n + 2] + 0.6) { far = false; break; } }
      if (far) { v.set(p); this.i.fill(0); this.factored = false; this.iters++; return true; }
    }
    this.residual(f);
    let it = 0, ok = false, fresh = false, haveDx = false, ndx = 0;
    const tol = this.tol * m;
    for (; it < maxIt; it++) {
      if (!haveDx) {
        if (!this.factored) { this.factor(); fresh = true; } else fresh = false;
        for (let k = 0; k < m; k++) dx[k] = -f[k];
        luSolve(this.jac, dx, m, this.perm, this.invPiv);
        ndx = 0; for (let k = 0; k < m; k++) ndx += dx[k] * dx[k];
      } else fresh = false;
      haveDx = false;
      if (ndx < tol) { // apply the last (tiny) correction, currents updated to first order
        const i = this.i, dI = this.dI;
        for (let k = 0; k < m; k++) v[k] += dx[k];
        for (let n = 0; n < this.QA.length; n += 5) { const p = this.QA[n]; const a1 = dx[p], a2 = dx[p + 1];
          i[p] += dI[2 * p] * a1 + dI[2 * p + 1] * a2; i[p + 1] += dI[2 * p + 2] * a1 + dI[2 * p + 3] * a2; }
        for (let n = 0; n < this.TA.length; n += 9) { const p = this.TA[n]; const a1 = dx[p], a2 = dx[p + 1];
          i[p] += dI[2 * p] * a1; i[p + 1] += dI[2 * p + 2] * a1 + dI[2 * p + 3] * a2; }
        for (let n = 0; n < this.DA.length; n += 3) { const p = this.DA[n]; i[p] += dI[2 * p] * dx[p]; }
        for (let n = 0; n < this.CA.length; n += 3) { const p = this.CA[n]; i[p] += dI[2 * p] * dx[p]; }
        for (let n = 0; n < this.RV.length; n++) { const p = this.RV[n].p; i[p] += dI[2 * p] * dx[p]; }
        ok = true; break;
      }
      v0.set(v);
      // damped Newton with the natural monotonicity test (Deuflhard):
      // accept when the next Newton correction, using the same Jacobian, is smaller
      let alpha = 1, accepted = false, ns = 0;
      for (let tries = 0; tries < 10; tries++) {
        for (let k = 0; k < m; k++) {
          let nv = v0[k] + alpha * dx[k];
          const t = lim[k];
          if (t === 1) nv = pnjlim(nv, v0[k], VT, 0.6);
          else if (t === 2) nv = pnjlim(nv, v0[k], limA[k], 0.6);
          else if (t === 4) { // grid entering conduction: at most 0.25 V a step
            const top = Math.max(v0[k], limA[k]);
            if (nv > top + 0.25) nv = top + 0.25;
          }
          else if (t === 3) { // entering the clamp: stop at the knee, let the next Jacobian see it
            const hi = limA[k], lo = limB[k];
            if (nv > hi + 2 * CLAMP_W && v0[k] < hi + CLAMP_W) nv = hi + 2 * CLAMP_W;
            else if (nv < lo - 2 * CLAMP_W && v0[k] > lo - CLAMP_W) nv = lo - 2 * CLAMP_W;
          }
          v[k] = nv;
        }
        this.residual(f1);
        for (let k = 0; k < m; k++) sx[k] = -f1[k];
        luSolve(this.jac, sx, m, this.perm, this.invPiv);
        ns = 0; for (let k = 0; k < m; k++) ns += sx[k] * sx[k];
        if (ns < ndx * (1 - alpha / 4) || ns < tol) { accepted = true; this.contract = ns / ndx; break; }
        alpha *= 0.5;
      }
      f.set(f1);
      if (!accepted && !fresh) { this.factored = false; continue; }
      // keep the (chord) Jacobian while it contracts fast; refresh otherwise.
      // With the Jacobian kept, the monotonicity correction is the next step.
      if (!accepted || alpha < 1 || this.contract > 1e-3) this.factored = false;
      else { dx.set(sx); ndx = ns; haveDx = true; }
    }
    let nrm = 0; for (let k = 0; k < m; k++) nrm += f[k] * f[k];
    this.lastNorm = nrm;
    this.iters += it + 1;
    if (ok) this.factored = true; // the last Jacobian is a good chord for the next step
    return ok;
  }

  // reactive branch voltages and currents, outputs, state update
  _finish(u: Float64Array) {
    const { r, q, J, i, vr, reac, physI, z } = this;
    z.set(J); for (let j = 0; j < q; j++) z[r + j] = u[j]; z.set(i, r + q);
    sparseMul(this.sR, z, vr);
    sparseMul(this.sO, z, this.y);
    for (let k = 0; k < r; k++) {
      const re = reac[k], g = re.g, vv = vr[k];
      physI[k] = g * vv + J[k];
      if (re.k === 'C') J[k] = re.be ? -g * vv : -(2 * g * vv + J[k]);
      else J[k] = re.be ? g * vv + J[k] : 2 * g * vv + J[k];
    }
    this.uPrev.set(u);
  }

  // set the history sources from a physical state (branch v and i)
  importState(vr: Float64Array, ir: Float64Array, v: Float64Array) {
    this.reac.forEach((re, k) => {
      const g = re.g;
      if (re.k === 'C') this.J[k] = re.be ? -g * vr[k] : -(g * vr[k] + ir[k]);
      else this.J[k] = re.be ? ir[k] : ir[k] + g * vr[k];
    });
    this.vr.set(vr); this.physI.set(ir); this.v.set(v); this.factored = false;
  }

  // Re-read the variable resistors' values. Exact at any value; call setT
  // now and then during a long sweep to fold the change back into the matrices.
  updateRV() {
    const RV = this.RV, RVg = this.RVg;
    for (let n = 0; n < RV.length; n++) {
      const e = RV[n].el, g = 1 / e.r() - e.g0;
      if (g !== RVg[n]) { RVg[n] = g; this.factored = false; }
    }
  }

  // One time step. If Newton fails (a hard switching event inside the step),
  // the step is redone as 8 sub-steps on a finer grid, recursively.
  step(u: Float64Array, depth = 0) {
    this.vSave.set(this.v);
    if (this._solve(u, 40)) { this._finish(u); return; }
    if (depth >= 2) { this.fails++; this._finish(u); return; }
    this.substeps++;
    const NS = 8;
    if (!this.fine || this.fine.dirty) {
      if (!this.fine) { this.fine = new Circuit(this.net, this.T / NS); this.fine.tol = this.tol; }
      else this.fine.setT(this.T / NS);
      this.fine.dirty = false;
    }
    const F = this.fine;
    F.updateRV();
    F.importState(this.vr, this.physI, this.vSave);
    F.uPrev.set(this.uPrev);
    const u0 = this.uPrev.slice(), ui = new Float64Array(u.length);
    for (let s = 1; s <= NS; s++) {
      for (let j = 0; j < u.length; j++) ui[j] = u0[j] + (u[j] - u0[j]) * s / NS;
      F.step(ui, depth + 1);
    }
    this.importState(F.vr, F.physI, F.v);
    this.y.set(F.y); this.uPrev.set(u);
    this.fails += F.fails; F.fails = 0;
  }

  // Settle to the DC operating point: backward-Euler steps with a long time
  // step, then switch back to the audio time step keeping the state.
  settle(u: Float64Array, T: number) {
    const keep = this.reac.map((re) => re.be);
    this.reac.forEach((re) => { re.be = true; });
    this.setT(1e-3);
    // power-up: ramp the sources from zero so Newton tracks the operating point
    const ur = new Float64Array(u.length);
    for (let n = 1; n <= 200; n++) { for (let j = 0; j < u.length; j++) ur[j] = u[j] * n / 200; this._solve(ur, 200); this._finish(ur); }
    for (let n = 0; n < 400; n++) { this._solve(u, 200); this._finish(u); }
    this.setT(1e-2);
    for (let n = 0; n < 200; n++) { this._solve(u, 200); this._finish(u); }
    // capture physical state, go back to the audio time step
    const sv = this.vr.slice(), si = this.reac.map((re, j) => (re.k === 'C' ? 0 : re.g * this.vr[j] + this.J[j]));
    this.reac.forEach((re, j) => { re.be = keep[j]; });
    this.setT(T);
    this.importState(sv, Float64Array.from(si), this.v);
    this.uPrev.set(u);
  }
}

// row-compressed copy of side-by-side dense blocks [[M, cols], ...], zeros dropped
type SparseRows = ReturnType<typeof sparseRows>;
function sparseRows(rows: number, blocks: [Float64Array, number][]) {
  const ptr = new Int32Array(rows + 1), col: number[] = [], val: number[] = [];
  for (let k = 0; k < rows; k++) {
    let off = 0;
    for (const [M, w] of blocks) { for (let j = 0; j < w; j++) { const a = M[k * w + j]; if (a !== 0) { col.push(off + j); val.push(a); } } off += w; }
    ptr[k + 1] = col.length;
  }
  return { ptr, col: Int32Array.from(col), val: Float64Array.from(val), rows };
}
function sparseMul(S: SparseRows, z: Float64Array, out: Float64Array) {
  const { ptr, col, val, rows } = S;
  for (let k = 0; k < rows; k++) { let s = 0; for (let e = ptr[k], end = ptr[k + 1]; e < end; e++) s += val[e] * z[col[e]]; out[k] = s; }
}
function softplus(z: number) { return z > 30 ? z : z < -30 ? Math.exp(z) : Math.log1p(Math.exp(z)); }
function sigmoid(z: number) { return z > 30 ? 1 : z < -30 ? Math.exp(z) : 1 / (1 + Math.exp(-z)); }
// SPICE junction voltage limiting
function pnjlim(vnew: number, vold: number, vt: number, vcrit: number) {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) { const arg = 1 + (vnew - vold) / vt; vnew = arg > 0 ? vold + vt * Math.log(arg) : vcrit; }
    else vnew = vt * Math.log(vnew / vt);
  }
  return vnew;
}
function luFactor(A: Float64Array, n: number, perm: Int32Array, inv: Float64Array) { // in place, partial pivoting, row permutation in perm, inv = 1 / the pivots
  for (let i = 0; i < n; i++) perm[i] = i;
  for (let c = 0; c < n; c++) {
    let p = c, best = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) { const v = Math.abs(A[r * n + c]); if (v > best) { best = v; p = r; } }
    if (p !== c) { for (let j = 0; j < n; j++) { const t = A[c * n + j]; A[c * n + j] = A[p * n + j]; A[p * n + j] = t; } const t = perm[c]; perm[c] = perm[p]; perm[p] = t; }
    const d = A[c * n + c] || 1e-30; A[c * n + c] = d; inv[c] = 1 / d;
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / d; A[r * n + c] = f; if (f === 0) continue;
      for (let j = c + 1; j < n; j++) A[r * n + j] -= f * A[c * n + j];
    }
  }
}
const luTmp = new Float64Array(256);
function luSolve(A: Float64Array, b: Float64Array, n: number, perm: Int32Array, inv: Float64Array) { // two interleaved partial sums per row, as the C++
  const y = luTmp;
  for (let i = 0; i < n; i++) y[i] = b[perm[i]];
  for (let i = 0; i < n; i++) {
    const row = i * n; let s0 = 0, s1 = 0, j = 0;
    for (; j + 1 < i; j += 2) { s0 += A[row + j] * y[j]; s1 += A[row + j + 1] * y[j + 1]; }
    if (j < i) s0 += A[row + j] * y[j];
    y[i] = y[i] - (s0 + s1);
  }
  for (let i = n - 1; i >= 0; i--) {
    const row = i * n; let s0 = 0, s1 = 0, j = i + 1;
    for (; j + 1 < n; j += 2) { s0 += A[row + j] * y[j]; s1 += A[row + j + 1] * y[j + 1]; }
    if (j < n) s0 += A[row + j] * y[j];
    y[i] = (y[i] - (s0 + s1)) * inv[i];
  }
  for (let i = 0; i < n; i++) b[i] = y[i];
}
