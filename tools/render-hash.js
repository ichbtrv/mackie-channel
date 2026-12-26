// One hash of the raw output per circuit, Quality or oversampling, and Drive.
//   node tools/render-hash.js > before.txt   (refactor)   node tools/render-hash.js > after.txt   diff before.txt after.txt
// Hashes only compare on the same machine and Node version, so never commit them.
// What this doesn't cover: docs/internals/02_testing.md
const fs = require('fs'), path = require('path'), { createHash } = require('crypto');
const { readWav } = require('./wav.js');

// The only place that knows how the cores are loaded.
function loadCores() {
  const { MackieChannel } = require('../mackie-channel-core.js');
  const { ColourCircuit } = require('../colour-circuits-core.js');
  const colour = (model) => ({ settings: ['1x', '2x', '4x', 'lite', 'lite2'], create: (sr, opts) => new ColourCircuit(sr, { model, ...opts }) });
  return {
    mackie: { settings: ['1x', '4x', 'eco', 'normal', 'high', 'lite', 'lite2'], create: (sr, opts) => new MackieChannel(sr, opts) },
    vlz: { settings: ['1x', '4x', 'eco', 'normal', 'high', 'lite'], create: (sr, opts) => new MackieChannel(sr, { mixer: 'vlz', ...opts }) },
    ts808: colour('ts808'), fuzz: colour('fuzz'), tweed: colour('tweed'),
  };
}

const SAMPLES = ['19-bass-6a', 'arabian-sub-6a', 'aura-bass-9b', 'beta-bass-11a'];
const SECONDS = 0.3, BLOCK = 128, GLIDE_BLOCK = 16; // the glide starts at sample 2048 and needs about 0.2 s to land
const DRIVES = [{ from: 0 }, { from: 0.3 }, { from: 0.6 }, { from: 1 }, { from: 0.2, to: 0.8 }, { from: 0.8, to: 0.2 }];

function readStart(name) {
  const file = path.join(__dirname, '..', 'samples', name + '.wav');
  if (!fs.existsSync(file)) throw new Error(`missing sample ${file}. Restore it from git.`);
  const w = readWav(file), n = Math.round(SECONDS * w.sr), x = new Float32Array(n);
  if (w.chans[0].length < n) throw new Error(`${file} has ${w.chans[0].length} samples, but the check needs ${n}. Restore it from git.`);
  for (let i = 0; i < n; i++) { let s = 0; for (const c of w.chans) s += c[i]; x[i] = s / w.chans.length; }
  return { name, sr: w.sr, x };
}

function render(circuit, setting, { from, to }, { sr, x }) {
  const os = /^(\d+)x$/.exec(setting);
  const m = circuit.create(sr, { drive: from, ...(os ? { oversample: +os[1] } : { quality: setting }) });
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
  const circuits = loadCores(), samples = SAMPLES.map(readStart);
  console.log(`node ${process.version} ${process.platform} ${process.arch}`);
  for (const [name, circuit] of Object.entries(circuits)) for (const setting of circuit.settings) for (const drive of DRIVES) {
    const label = `${name} ${setting} drive ${drive.from}${drive.to === undefined ? '' : `->${drive.to}`}`, hash = createHash('sha256');
    for (const sample of samples) {
      try { hash.update(render(circuit, setting, drive, sample)); }
      catch (cause) { throw new Error(`${label} failed on ${sample.name}.wav: ${cause.message}`, { cause }); }
    }
    console.log(`${label.padEnd(30)} ${hash.digest('hex').slice(0, 16)}`);
  }
}

try { main(); } catch (e) { console.error('render-hash:', e); process.exitCode = 1; }
