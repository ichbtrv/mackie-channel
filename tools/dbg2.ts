import { Circuit } from '../circuit-solver.ts';
import * as core from '../mackie-channel-core.ts';
import { envMixer } from './args.ts';
const mixer = envMixer() || 'vlzpro', { stageA } = core.MIXERS[mixer];
const [drive, f, amp] = process.argv.slice(2).map(Number);
const P: core.StageAValues = { input: 'line', trimOhms: core.trimResistance(drive, mixer) };
const fs = 96000, T = 1 / fs;
const A = new Circuit(stageA(P), T);
const u = new Float64Array([0, 0, 16, -16]); A.settle(u, T);
const names = A.outNames; let prevIt = A.iters, prevSub = A.substeps;
for (let n = 0; n < fs * 0.004; n++) {
  u[0] = amp * Math.sin(2 * Math.PI * f * n / fs);
  A.step(u);
  const it = A.iters - prevIt, sub = A.substeps - prevSub; prevIt = A.iters; prevSub = A.substeps;
  if (n % 4 === 0 || sub) console.log(n, it, sub ? 'SUB' : '', u[0].toFixed(3), names.slice(0,4).map((k, j) => k + '=' + A.y[j].toFixed(3)).join(' '), 'fails', A.fails);
}
