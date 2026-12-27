// Do the CR1604-VLZ's clamp diodes D101 and D102 ever conduct? They are left out of the
// netlist because they don't: this adds them back and prints the most forward voltage each sees.
//   node tools/clamp-diodes.ts
import { Circuit } from '../circuit-solver.ts';
import { stageAVlz, trimResistance, MODELS, DEFAULTS, type Input } from '../mackie-channel-core.ts';
const fs = 192000, T = 1 / fs;
function run(input: Input, drive: number, dbfs: number, wave: 'sine' | 'square') {
  const P = { input, trimOhms: trimResistance(drive, 'vlz') }, amp = DEFAULTS.fullScaleVolts * Math.pow(10, dbfs / 20);
  const make = (diodes: boolean) => {
    const net = stageAVlz(P);
    if (diodes) { net.D('VEE', 'Nn', MODELS['1N4148']); net.D('VEE', 'Np', MODELS['1N4148']); } // D101, D102
    net.out('d101', 'Nn'); net.out('d102', 'Np');
    const c = new Circuit(net, T); c.tol = 1e-16; c.settle(Float64Array.from([0, 0, 16, -16]), T); return c;
  };
  const without = make(false), with_ = make(true), u = Float64Array.from([0, 0, 16, -16]);
  let d101 = -Infinity, d102 = -Infinity, diff = 0;
  for (let n = 0; n < fs * 0.1; n++) {
    const s = Math.sin(2 * Math.PI * 60 * n / fs), v = amp * (wave === 'square' ? Math.sign(s) : s);
    if (input === 'mic') { u[0] = v / 2; u[1] = -v / 2; } else u[0] = v;
    without.step(u); with_.step(u);
    d101 = Math.max(d101, -16 - with_.y[1]); d102 = Math.max(d102, -16 - with_.y[2]);
    diff = Math.max(diff, Math.abs(with_.y[0] - without.y[0]));
  }
  console.log(`${input.padEnd(4)} drive ${String(drive).padEnd(3)} ${wave.padEnd(6)} ${String(dbfs).padStart(3)} dBFS: most forward D101 ${d101.toFixed(2)} V, D102 ${d102.toFixed(2)} V, output changes by up to ${diff.toExponential(1)} V, unconverged ${with_.fails + without.fails}`);
}
for (const input of ['line', 'mic'] as const) for (const drive of [0, 0.5, 1]) for (const dbfs of [0, 12]) for (const wave of ['sine', 'square'] as const) run(input, drive, dbfs, wave);
