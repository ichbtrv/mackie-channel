// Left and right inputs for the stereo null tests, as raw float32:
//   node stereoinput.ts in.wav own|split|rejoin left.f32 right.f32
// own:   the file's own two channels
// split: the file's mono sum on both sides, except that from sample 10940 to two thirds of the
//        way the right side is that sum backwards. nulltest.sh moves Drive at 10240, so the
//        sides part while Drive glides, and not on a block edge.
// rejoin: split, then the mono sum on both sides, over and over, for 25 s more.
import fs from 'node:fs';
import { readWav } from '../../tools/wav.ts';
const [,, wav, kind, leftOut, rightOut] = process.argv;
const { sr, chans } = readWav(wav);
let left = Float32Array.from(chans[0]), right = Float32Array.from(chans[chans.length - 1]);
if (kind === 'split' || kind === 'rejoin') {
  left = left.map((v, i) => { let s = 0; for (const c of chans) s += c[i]; return s / chans.length; });
  const from = 10940, to = Math.floor(left.length * 2 / 3);
  right = left.slice(); right.set(left.slice(from, to).reverse(), from);
} else if (kind !== 'own') { console.error(`unknown kind ${kind}. Use own, split or rejoin.`); process.exit(1); }
if (kind === 'rejoin') {
  const loop = left, n = loop.length + 25 * sr, longer = (x: Float32Array) => Float32Array.from({ length: n }, (_, i) => (i < x.length ? x : loop)[i % loop.length]);
  left = longer(left); right = longer(right);
}
if (left.every((v, i) => v === right[i])) { console.error(`${wav}: left and right are the same, so this tests nothing`); process.exit(1); }
fs.writeFileSync(leftOut, Buffer.from(left.buffer));
fs.writeFileSync(rightOut, Buffer.from(right.buffer));
console.log(sr);
