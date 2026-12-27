import { ColourCircuit } from '../colour-circuits-core.ts';
import { MackieChannel } from '../mackie-channel-core.ts';
import { isMixer, type Settings } from './settings.ts';

const CROSSFADE_SECONDS = 0.02;
const BLOCKS_PER_PEAK_REPORT = 4;

function makeCircuit({ circuit, drive, quality }: Settings) {
  return isMixer(circuit)
    ? new MackieChannel(sampleRate, { mixer: circuit, drive, quality })
    : new ColourCircuit(sampleRate, { model: circuit, drive, oversample: 2 });
}

const identity = ({ circuit, quality }: Settings) => isMixer(circuit) ? `${circuit} ${quality}` : circuit;

class MonoChannel {
  #identity: string;
  #current: MackieChannel | ColourCircuit;
  #previous: MackieChannel | ColourCircuit | null = null;
  #faded = 0;
  #output = new Float32Array(0);
  #previousOutput = new Float32Array(0);

  constructor(settings: Settings) {
    this.#identity = identity(settings);
    this.#current = makeCircuit(settings);
  }

  setDrive(drive: number) {
    this.#current.setParams({ drive });
    this.#previous?.setParams({ drive });
  }

  process(input: Float32Array, settings: Settings) {
    if (!this.#previous && this.#identity !== identity(settings)) {
      this.#previous = this.#current;
      this.#current = makeCircuit(settings);
      this.#identity = identity(settings);
      this.#faded = 0;
    }
    const n = input.length;
    if (this.#output.length !== n) {
      this.#output = new Float32Array(n);
      this.#previousOutput = new Float32Array(n);
    }
    const output = this.#current.process(input, this.#output);
    if (this.#previous) {
      const from = this.#previous.process(input, this.#previousOutput);
      const length = CROSSFADE_SECONDS * sampleRate;
      for (let i = 0; i < n; i++) {
        const t = Math.min(1, (this.#faded + i) / length);
        output[i] = from[i] + t * (output[i] - from[i]);
      }
      this.#faded += n;
      if (this.#faded >= length) this.#previous = null;
    }
    return output;
  }

  readStagePeaks() {
    return this.#current instanceof MackieChannel ? this.#current.readPeaks() : null;
  }
}

class CircuitProcessor extends AudioWorkletProcessor {
  #settings: Settings | null = null;
  #channel: MonoChannel | null = null;
  #mono = new Float32Array(0);
  #blocks = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<Settings>) => {
      this.#settings = data;
      this.#channel?.setDrive(data.drive);
    };
  }

  process([input]: Float32Array[][], [output]: Float32Array[][]) {
    const n = output[0].length;
    if (this.#mono.length !== n) this.#mono = new Float32Array(n);
    const mono = this.#mono.fill(0);
    for (const side of input) for (let i = 0; i < n; i++) mono[i] += side[i] / input.length;

    let result = mono;
    if (this.#settings) {
      this.#channel ??= new MonoChannel(this.#settings);
      const processed = this.#channel.process(mono, this.#settings);
      if (!this.#settings.bypass) result = processed;
      if (++this.#blocks >= BLOCKS_PER_PEAK_REPORT) {
        this.#blocks = 0;
        const peaks = this.#channel.readStagePeaks();
        if (peaks) this.port.postMessage(peaks);
      }
    }
    for (const side of output) side.set(result);
    return true;
  }
}

registerProcessor('circuit', CircuitProcessor);
