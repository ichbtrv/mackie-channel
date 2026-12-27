import { MackieChannel, type ChannelOptions } from './mackie-channel-core.ts';

class MackieChannelProcessor extends AudioWorkletProcessor {
  declare ch: MackieChannel | null; declare old?: MackieChannel | null; declare params: ChannelOptions; declare bypass: boolean;
  declare n: number; declare fade: number;
  declare x: Float32Array; declare y: Float32Array; declare yo: Float32Array;
  constructor() { super(); this.ch = null; this.params = {}; this.bypass = false; this.n = 0;
    this.port.onmessage = (e: MessageEvent<{ params: ChannelOptions; bypass: boolean }>) => { const d = e.data;
      if (d.params) { this.params = d.params; if (this.ch) this.ch.setParams(d.params); if (this.old) this.old.setParams(d.params); }
      if ('bypass' in d) this.bypass = d.bypass; }; }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    // one channel strip is mono: sum the input, run one circuit, copy to every output
    const inp = inputs[0], out = outputs[0], n = out[0].length;
    if (!this.x || this.x.length !== n) { this.x = new Float32Array(n); this.y = new Float32Array(n); }
    const x = this.x; x.fill(0);
    for (const c of inp) for (let i = 0; i < n; i++) x[i] += c[i] / inp.length;
    if (!this.ch) this.ch = new MackieChannel(sampleRate, this.params);
    else if ((this.ch.quality !== this.params.quality || this.ch.mixer !== this.params.mixer) && !this.old) {
      // a Quality or Mixer change: a new channel, crossfaded in over 20 ms
      this.old = this.ch; this.ch = new MackieChannel(sampleRate, this.params); this.fade = 0; this.yo = new Float32Array(n);
    }
    this.ch.process(x, this.y);
    if (this.old) {
      if (this.yo.length !== n) this.yo = new Float32Array(n);
      this.old.process(x, this.yo); const len = 0.02 * sampleRate;
      for (let i = 0; i < n; i++) { const t = Math.min(1, (this.fade + i) / len); this.y[i] = this.yo[i] + t * (this.y[i] - this.yo[i]); }
      this.fade += n; if (this.fade >= len) this.old = null;
    }
    const y = this.bypass ? x : this.y;
    for (const o of out) o.set(y);
    if (++this.n >= 4) { this.n = 0; this.port.postMessage({ peaks: this.ch.readPeaks() }); }
    return true;
  }
}

registerProcessor('mackie-channel', MackieChannelProcessor);
