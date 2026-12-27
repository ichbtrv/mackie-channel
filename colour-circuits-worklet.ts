import { MackieChannel, type Mixer } from './mackie-channel-core.ts';
import { ColourCircuit, type Model } from './colour-circuits-core.ts';

type Choice = { model: Model; mixer?: undefined } | { model: string; mixer: Mixer };

function makeCircuit({ model, mixer }: Choice, drive: number) {
  return mixer ? new MackieChannel(sampleRate, { mixer, drive, quality: 'eco' }) : new ColourCircuit(sampleRate, { model, drive, oversample: 2 });
}

class ColourProcessor extends AudioWorkletProcessor {
  declare ch: MackieChannel | ColourCircuit | null; declare choice: Choice | null; declare drive: number; declare bypass: boolean;
  declare x: Float32Array; declare y: Float32Array;
  constructor() { super(); this.ch = null; this.choice = null; this.drive = 0; this.bypass = false;
    this.port.onmessage = (e: MessageEvent<Choice & { drive: number; bypass: boolean }>) => { const d = e.data; this.bypass = d.bypass; this.drive = d.drive;
      if (d.model !== this.choice?.model) { this.choice = d; this.ch = null; }
      else if (this.ch) this.ch.setParams({ drive: d.drive }); }; }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const inp = inputs[0], out = outputs[0], n = out[0].length;
    if (!this.x || this.x.length !== n) { this.x = new Float32Array(n); this.y = new Float32Array(n); }
    const x = this.x; x.fill(0);
    for (const c of inp) for (let i = 0; i < n; i++) x[i] += c[i] / inp.length;
    if (!this.choice) { for (const o of out) o.set(x); return true; }
    if (!this.ch) this.ch = makeCircuit(this.choice, this.drive);
    this.ch.process(x, this.y);
    const y = this.bypass ? x : this.y;
    for (const o of out) o.set(y);
    return true;
  }
}

registerProcessor('colour-circuits', ColourProcessor);
