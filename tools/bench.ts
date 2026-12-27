import { Circuit } from '../circuit-solver.ts';
import * as core from '../mackie-channel-core.ts';
import { envMixer } from './args.ts';
const mixer = envMixer() || 'vlzpro', { stageA } = core.MIXERS[mixer];
const P: core.StageAValues & core.StageBValues & core.StageCValues = { input: 'line', trimOhms: core.trimResistance(0.3, mixer), loCut: false, hi: .5, low: .5, mid: .5, freqOhms: 50000, faderRatio: 1 / 3.157 };
const fs = 96000, T = 1 / fs;
for (const [name, mk, u0] of [['A', stageA, [0, 0, 16, -16]], ['B', core.stageB, [0, 16, -16]], ['C', core.stageC, [0, 16, -16]]] as const) {
  const c = new Circuit(mk(P), T); const u = Float64Array.from(u0); c.settle(u, T);
  const N = 96000; let t0 = process.hrtime.bigint();
  for (let n = 0; n < N; n++) { u[0] = 0.01 * Math.sin(2 * Math.PI * 100 * n / fs); c.step(u); }
  const us = Number(process.hrtime.bigint() - t0) / 1e3 / N;
  console.log(name, 'm', c.m, 'r', c.r, 'q', c.q, 'o', c.y.length, 'us/step', us.toFixed(2), 'it', (c.iters / N).toFixed(2));
}
