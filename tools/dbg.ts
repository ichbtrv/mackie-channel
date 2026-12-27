import * as core from '../mackie-channel-core.ts';
import { envMixer } from './args.ts';
const mixer = envMixer() || 'vlzpro', { stageA } = core.MIXERS[mixer];
const P: core.StageAValues = { input: 'line', trimOhms: core.trimResistance(+process.argv[2], mixer) };
const fs = 96000, T = 1 / fs, f = +process.argv[3], amp = +process.argv[4];
const A = new core.Circuit(stageA(P), T);
const u = new Float64Array([0, 0, 16, -16]); A.settle(u, T);
const names = A.outNames;
for (let n = 0; n < fs * 0.03; n++) {
  u[0] = amp * Math.sin(2 * Math.PI * f * n / fs);
  const it = A.step(u, 60);
  // @ts-expect-error step() no longer returns its iteration count, so `it` is undefined and both checks are dead (dbg2.ts counts them)
  if (it > 10 || n % 40 === 0) console.log(n, it, u[0].toFixed(3), names.map((k, j) => k + '=' + A.y[j].toFixed(3)).join(' '));
  // @ts-expect-error the same
  if (it > 10 && ++global.bad > 8) break;
}
