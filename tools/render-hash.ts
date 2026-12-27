// One hash of the raw output per circuit, Quality or oversampling, and Drive.
//   node tools/render-hash.ts > before.txt   (refactor)   node tools/render-hash.ts > after.txt   diff before.txt after.txt
// Hashes only compare on the same machine and Node version, so never commit them.
// What this doesn't cover: docs/internals/02_testing.md
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { MackieChannel, type Quality } from '../mackie-channel-core.ts';
import { ColourCircuit, type ColourQuality, type Model } from '../colour-circuits-core.ts';
import { readWav } from './wav.ts';

interface Drive { from: number; to?: number }
type Sample = ReturnType<typeof readStart>;
type Create = (sr: number, drive: number) => MackieChannel | ColourCircuit;

// one entry per setting: a number is oversampling, a name is a Quality
const circuit = <Q extends Quality>(settings: (number | Q)[], make: (sr: number, opts: { drive: number; oversample?: number; quality?: Q }) => ReturnType<Create>) =>
  settings.map((setting): { setting: string; create: Create } => typeof setting === 'number'
    ? { setting: `${setting}x`, create: (sr, drive) => make(sr, { drive, oversample: setting }) }
    : { setting, create: (sr, drive) => make(sr, { drive, quality: setting }) });
const colour = (model: Model) => circuit<ColourQuality>([1, 2, 4, 'lite', 'lite2'], (sr, opts) => new ColourCircuit(sr, { model, ...opts }));
const CIRCUITS = {
  mackie: circuit([1, 4, 'eco', 'normal', 'high', 'lite', 'lite2'], (sr, opts) => new MackieChannel(sr, opts)),
  vlz: circuit([1, 4, 'eco', 'normal', 'high', 'lite'], (sr, opts) => new MackieChannel(sr, { mixer: 'vlz', ...opts })),
  ts808: colour('ts808'), fuzz: colour('fuzz'), tweed: colour('tweed'),
};

const SAMPLES = ['19-bass-6a', 'arabian-sub-6a', 'aura-bass-9b', 'beta-bass-11a'];
const SECONDS = 0.3, BLOCK = 128, GLIDE_BLOCK = 16; // the glide starts at sample 2048 and needs about 0.2 s to land
const DRIVES: Drive[] = [{ from: 0 }, { from: 0.3 }, { from: 0.6 }, { from: 1 }, { from: 0.2, to: 0.8 }, { from: 0.8, to: 0.2 }];

function readStart(name: string) {
  const file = path.join(import.meta.dirname, '..', 'samples', name + '.wav');
  if (!fs.existsSync(file)) throw new Error(`missing sample ${file}. Restore it from git.`);
  const w = readWav(file), n = Math.round(SECONDS * w.sr), x = new Float32Array(n);
  if (w.chans[0].length < n) throw new Error(`${file} has ${w.chans[0].length} samples, but the check needs ${n}. Restore it from git.`);
  for (let i = 0; i < n; i++) { let s = 0; for (const c of w.chans) s += c[i]; x[i] = s / w.chans.length; }
  return { name, sr: w.sr, x };
}

function render(create: Create, { from, to }: Drive, { sr, x }: Sample) {
  const m = create(sr, from);
  const y = new Float64Array(x.length); // doubles, so a change too small for float32 still shows
  for (let s = 0; s < x.length; s += BLOCK) {
    if (to !== undefined && s === GLIDE_BLOCK * BLOCK) m.setParams({ drive: to });
    m.process(x.subarray(s, s + BLOCK), y.subarray(s, s + BLOCK));
  }
  const bad = y.findIndex((v) => !Number.isFinite(v));
  if (bad >= 0) throw new Error(`output is ${y[bad]} at sample ${bad}`);
  return y;
}

function main() {
  const samples = SAMPLES.map(readStart);
  console.log(`node ${process.version} ${process.platform} ${process.arch}`);
  for (const [name, settings] of Object.entries(CIRCUITS)) for (const { setting, create } of settings) for (const drive of DRIVES) {
    const label = `${name} ${setting} drive ${drive.from}${drive.to === undefined ? '' : `->${drive.to}`}`, hash = createHash('sha256');
    for (const sample of samples) {
      try { hash.update(render(create, drive, sample)); }
      catch (cause) { throw new Error(`${label} failed on ${sample.name}.wav: ${cause instanceof Error ? cause.message : cause}`, { cause }); }
    }
    console.log(`${label.padEnd(30)} ${hash.digest('hex').slice(0, 16)}`);
  }
}

try { main(); } catch (e) { console.error('render-hash:', e); process.exitCode = 1; }
