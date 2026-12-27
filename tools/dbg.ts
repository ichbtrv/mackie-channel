import { Circuit } from '../circuit-solver.ts';
import * as core from '../mackie-channel-core.ts';
import { envMixer } from './args.ts';
const mixer = envMixer() || 'vlzpro', { stageA } = core.MIXERS[mixer];
const P: core.StageAValues = { input: 'line', trimOhms: core.trimResistance(+process.argv[2], mixer) };
const fs = 96000, T = 1 / fs, f = +process.argv[3], amp = +process.argv[4];
const A = new Circuit(stageA(P), T);
const u = new Float64Array([0, 0, 16, -16]); A.settle(u, T);
const names = A.outNames; let prevIt = A.iters, bad = 0;
for (let n = 0; n < fs * 0.03; n++) {
  u[0] = amp * Math.sin(2 * Math.PI * f * n / fs);
  A.step(u);
  const it = A.iters - prevIt; prevIt = A.iters;
  if (it > 10 || n % 40 === 0) console.log(n, it, u[0].toFixed(3), names.map((k, j) => k + '=' + A.y[j].toFixed(3)).join(' '));
  if (it > 10 && ++bad > 8) break;
}
