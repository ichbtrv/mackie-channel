import { MackieChannel } from './mackie-channel-core.js';

class MackieChannelProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.ch = null; this.params = {}; this.bypass = false; this.n = 0;
    this.port.onmessage = (e) => { const d = e.data;
      if (d.params) { this.params = d.params; if (this.ch) this.ch.setParams(d.params); if (this.old) this.old.setParams(d.params); }
      if ('bypass' in d) this.bypass = d.bypass; }; }
  process(inputs, outputs) {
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
