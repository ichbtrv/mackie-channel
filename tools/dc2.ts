import { Circuit } from '../circuit-solver.ts';
import * as core from '../mackie-channel-core.ts';
import { envMixer } from './args.ts';
const mixer = envMixer() || 'vlzpro', { stageA } = core.MIXERS[mixer];
const P: core.StageAValues = { input: 'line', trimOhms: core.trimResistance(0.3, mixer) };
const T = 1 / 88200;
const A = new Circuit(stageA(P), T);
const u = new Float64Array([0, 0, 16, -16]);
A.reac.forEach((re) => { re.be = true; });
A.setT(1e-3);
for (let n = 0; n < 30; n++) { const before = A.iters; A.step(u); const it = A.iters - before; if (n % 3 == 0) console.log(n, it, A.outNames.map((k, j) => k + '=' + A.y[j].toFixed(3)).join(' ')); }
