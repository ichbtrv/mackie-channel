// Checks that the oversampling filter taps are the same everywhere: the Mackie core's
// PRESET_TAPS is the source, the colour core imports it and the C++ header is a copy.
//   node tools/taps.ts            exits 1 and names the one that differs
//   node tools/taps.ts --write    writes the C++ header from the Mackie core
import fs from 'node:fs';
import path from 'node:path';
import { Oversampler } from '../mackie-channel-core.ts';
import { ColourCircuit } from '../colour-circuits-core.ts';
const headerPath = path.join(import.meta.dirname, '..', 'plugin', 'Source', 'OversamplerTaps.h');
const factors = [2, 3, 4];

function cHex(v: number) {
  const bits = new DataView(new ArrayBuffer(8)); bits.setFloat64(0, v);
  const hi = bits.getUint32(0), exponent = ((hi >>> 20) & 0x7ff) - 1023;
  const mantissa = (hi & 0xfffff).toString(16).padStart(5, '0') + bits.getUint32(4).toString(16).padStart(8, '0');
  return `${v < 0 ? '-' : ''}0x1.${mantissa}p${exponent < 0 ? '' : '+'}${exponent}`;
}
function cTable(factor: number) {
  const h = Array.from(new Oversampler(factor).h, cHex), rows: string[] = [];
  for (let i = 0; i < h.length; i += 4) rows.push('    ' + h.slice(i, i + 4).join(', ') + ',');
  return `static const double TAPS_${factor}x16[${h.length}] = {\n${rows.join('\n')}\n};\n`;
}

const header = '// Generated from PRESET_TAPS in mackie-channel-core.ts by node tools/taps.ts --write. Do not edit.\n' + factors.map(cTable).join('');
if (process.argv[2] === '--write') fs.writeFileSync(headerPath, header);

const problems: string[] = [];
for (const factor of factors) {
  const want = new Oversampler(factor).h, got = new ColourCircuit(48000, { model: 'ts808', oversample: factor }).ovs.h;
  if (want.length !== got.length || want.some((v, i) => v !== got[i])) problems.push(`colour-circuits-core.ts: the ${factor}x taps differ. Its Oversampler must use PRESET_TAPS from mackie-channel-core.ts.`);
}
if (fs.readFileSync(headerPath, 'utf8') !== header) problems.push('plugin/Source/OversamplerTaps.h differs. Run node tools/taps.ts --write.');
if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
else console.log('taps match: mackie-channel-core.ts, colour-circuits-core.ts, plugin/Source/OversamplerTaps.h');
