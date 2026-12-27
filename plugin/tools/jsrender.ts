// JS reference for the null tests: the same steps as ../../tools/render.ts,
// but raw float32 out (no 16-bit rounding) and the mono input saved too.
//   node jsrender.ts in.wav|in.f32 in.f32 out.f32 <drive> [oversample=4 | lite | eco | normal | high] [block] [drive2 at-sample]
// A .wav is averaged to mono. A .f32 is one channel, at SR (default 44100).
// MIXER=vlz renders the CR1604-VLZ instead of the 1604-VLZ Pro.
// CIRCUIT=ts808|fuzz|tweed renders that colour circuit instead (oversample a number, or lite).
import fs from 'node:fs';
import { MackieChannel } from '../../mackie-channel-core.ts';
import { ColourCircuit } from '../../colour-circuits-core.ts';
import { readWav } from '../../tools/wav.ts';
import { envCircuit, envMixer, quality } from '../../tools/args.ts';
const [,, inp, inRaw, outRaw, drive, os = '4', block, drive2, at] = process.argv;
const rawIn = (f: string) => { const b = fs.readFileSync(f); return { sr: +(process.env.SR || 44100), chans: [new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))] }; };
const w = inp.endsWith('.f32') ? rawIn(inp) : readWav(inp);
const n = w.chans[0].length, x = new Float32Array(n);
for (let i = 0; i < n; i++) { let s = 0; for (const c of w.chans) s += c[i]; x[i] = s / w.chans.length; }
fs.writeFileSync(inRaw, Buffer.from(x.buffer));
// a host parameter is a float, so the drive values are rounded to float32 the way the plugin sees them
const model = envCircuit();
const m = model ? new ColourCircuit(w.sr, { model, drive: Math.fround(+drive), oversample: +os || 1, quality: os === 'lite' ? 'lite' : undefined })
  : new MackieChannel(w.sr, { mixer: envMixer(), drive: Math.fround(+drive), ...(isNaN(+os) ? { quality: quality(os) } : { oversample: +os }) });
const tail = Math.ceil(m.info().latencySamples), xx = new Float32Array(n + tail), yy = new Float32Array(n + tail); xx.set(x);
const B = block ? +block : xx.length;
for (let s = 0; s < xx.length; s += B) {
  if (at !== undefined && s >= +at) m.setParams({ drive: Math.fround(+drive2) });
  const k = Math.min(B, xx.length - s);
  m.process(xx.subarray(s, s + k), yy.subarray(s, s + k), k);
}
const y = yy.slice(tail);
fs.writeFileSync(outRaw, Buffer.from(y.buffer));
console.log(w.sr);
