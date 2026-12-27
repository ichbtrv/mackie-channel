// The plugin picture's table: one steady cycle of each circuit's output at 21 Drive settings,
// 100 Hz sine at -12 dBFS, 4x, auto level on, DC removed.
//   node tools/picture-table.ts               renders every circuit and prints how far the table is from it
//   node tools/picture-table.ts --write vlz   replaces one circuit's part (then run make-graphics.py)
import fs from 'node:fs';
import path from 'node:path';
import { MackieChannel, type ChannelOptions } from '../mackie-channel-core.ts';
import { ColourCircuit, type ColourOptions } from '../colour-circuits-core.ts';
const file = path.join(import.meta.dirname, '..', 'plugin', 'web', 'src', 'studies.html');
const SR = 48000, PERIOD = 480, STEP = 5, POINTS = PERIOD / STEP, DRIVES = 21, SETTLE = 400; // cycles before the one that is kept
type DriveOptions = Pick<ChannelOptions & ColourOptions, 'drive' | 'oversample'>;
// in the order the picture numbers them
const CIRCUITS = {
  vlzpro: (o: DriveOptions) => new MackieChannel(SR, { ...o, mixer: 'vlzpro' }),
  ts808: (o: DriveOptions) => new ColourCircuit(SR, { ...o, model: 'ts808' }),
  fuzz: (o: DriveOptions) => new ColourCircuit(SR, { ...o, model: 'fuzz' }),
  tweed: (o: DriveOptions) => new ColourCircuit(SR, { ...o, model: 'tweed' }),
  vlz: (o: DriveOptions) => new MackieChannel(SR, { ...o, mixer: 'vlz' }),
};

function render(create: (o: DriveOptions) => MackieChannel | ColourCircuit) {
  const table = new Int16Array(DRIVES * POINTS);
  for (let d = 0; d < DRIVES; d++) {
    const m = create({ drive: d / (DRIVES - 1), oversample: 4 }), start = SETTLE * PERIOD + m.info().latencySamples;
    const x = Float64Array.from({ length: start + PERIOD }, (_, i) => 0.25 * Math.sin(2 * Math.PI * i / PERIOD));
    const cycle = m.process(x, new Float64Array(x.length)).subarray(start), mean = cycle.reduce((a, b) => a + b, 0) / PERIOD;
    for (let i = 0; i < POINTS; i++) table[d * POINTS + i] = Math.round((cycle[i * STEP] - mean) * 32767);
  }
  return table;
}

const html = fs.readFileSync(file, 'utf8'), found = /const B64 = '([^']+)'/.exec(html);
if (!found) throw new Error(`no B64 table in ${file}. Restore it from git.`);
const circuits = Object.entries(CIRCUITS), names = circuits.map(([name]) => name), size = DRIVES * POINTS * 2, bytes = Buffer.alloc(names.length * size);
Buffer.from(found[1], 'base64').copy(bytes);
const write = process.argv[2] === '--write' ? process.argv[3] : undefined;
if (process.argv[2] && !names.some((name) => name === write)) throw new Error(`usage: node tools/picture-table.ts [--write ${names.join('|')}]`);
for (const [k, [name, create]] of circuits.entries()) {
  if (write && write !== name) continue;
  const table = render(create);
  if (write) { Buffer.from(table.buffer).copy(bytes, k * size); continue; }
  let worst = 0; table.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - bytes.readInt16LE(k * size + 2 * i))); });
  console.log(`${name.padEnd(7)} table within ${(worst / 32767).toFixed(5)} of full scale`);
}
if (write) fs.writeFileSync(file, html.replace(found[0], () => `const B64 = '${bytes.toString('base64')}'`));
