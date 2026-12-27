import { MackieChannel } from './mackie-channel-core.js';
import { ColourCircuit } from './colour-circuits-core.js';

function makeCircuit({ model, mixer, drive }) {
  return mixer ? new MackieChannel(sampleRate, { mixer, drive, quality: 'eco' }) : new ColourCircuit(sampleRate, { model, drive, oversample: 2 });
}

class ColourProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.ch = null; this.model = null; this.mixer = undefined; this.drive = 0; this.bypass = false;
    this.port.onmessage = (e) => { const d = e.data; this.bypass = d.bypass; this.drive = d.drive;
      if (d.model !== this.model) { this.model = d.model; this.mixer = d.mixer; this.ch = null; }
      else if (this.ch) this.ch.setParams({ drive: d.drive }); }; }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0], n = out[0].length;
    if (!this.x || this.x.length !== n) { this.x = new Float32Array(n); this.y = new Float32Array(n); }
    const x = this.x; x.fill(0);
    for (const c of inp) for (let i = 0; i < n; i++) x[i] += c[i] / inp.length;
    if (!this.model) { for (const o of out) o.set(x); return true; }
    if (!this.ch) this.ch = makeCircuit(this);
    this.ch.process(x, this.y);
    const y = this.bypass ? x : this.y;
    for (const o of out) o.set(y);
    return true;
  }
}

registerProcessor('colour-circuits', ColourProcessor);
