// Checks the switch from two circuits back to one, from the plugin's own left and right:
//   node rejoinstep.ts in.l.f32 in.r.f32 out.l.f32 out.r.f32 <sampleRate>
// After the switch the right output is a copy of the left, so the step it adds is the difference
// in the last sample where the two outputs still differ. Exits 1 if that is over ChannelPair.h's
// rejoinWithin, or if the outputs still differ in the last second, so the switch never came.
import fs from 'node:fs';
const rd = (f: string) => { const b = fs.readFileSync(f); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
const [inL, inR, outL, outR] = process.argv.slice(2, 6).map(rd), sr = +process.argv[6];
const rejoinWithin = 2 ** -22;
const lastDifference = (a: Float32Array, b: Float32Array) => { let i = a.length - 1; while (i >= 0 && a[i] === b[i]) i--; return i; };
const same = lastDifference(inL, inR) + 1, last = lastDifference(outL, outR);
if (last >= outL.length - sr) { console.log('never went back to one circuit'); process.exit(1); }
const step = last < 0 ? 0 : Math.abs(outL[last] - outR[last]);
const db = step === 0 ? '-inf' : (20 * Math.log10(step)).toFixed(1);
console.log(`step ${db} dBFS, ${((last + 1 - same) / sr).toFixed(1)} s after the inputs became the same`);
if (step > rejoinWithin) { console.log('the step is over rejoinWithin'); process.exit(1); }
