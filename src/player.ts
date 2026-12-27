import workletUrl from './circuit-worklet.ts?worker&url';
import type { Settings } from './settings.ts';
import { openWorkletNode } from './worklet-node.ts';

export const SCOPE_SAMPLES = 4096;

/** The highest op-amp output of each stage, in volts. */
export type StagePeaks = Record<'pre' | 'diff' | 'eq' | 'fader', number>;

export interface Track {
  name: string;
  /** Set for the built-in samples. */
  url?: string;
  read(): Promise<ArrayBuffer>;
  /** Shown when read() fails. */
  readProblem: string;
}

export interface PlayerState {
  settings: Settings;
  loop: boolean;
  playing: boolean;
  /** Chosen, but not decoded yet. */
  pending: Track | null;
  loaded: { track: Track; buffer: AudioBuffer } | null;
  message: string | null;
}

type Audio = Awaited<ReturnType<typeof openAudio>>;

async function openAudio() {
  const { ctx, node } = await openWorkletNode(workletUrl, 'circuit');
  const input = new AnalyserNode(ctx, { fftSize: SCOPE_SAMPLES });
  const output = new AnalyserNode(ctx, { fftSize: SCOPE_SAMPLES });
  node.connect(output).connect(ctx.destination);
  return { ctx, node, input, output };
}

const noPeaks = (): StagePeaks => ({ pre: 0, diff: 0, eq: 0, fader: 0 });

/** Owns the settings, the audio graph and what is playing. It opens no audio until a person presses something. */
export class Player {
  #state: PlayerState;
  #listeners = new Set<() => void>();
  #opening: Promise<Audio> | null = null;
  #audio: Audio | null = null;
  #source: AudioBufferSourceNode | null = null;
  #latestLoad = 0;
  #peaks = noPeaks();

  constructor(settings: Settings) {
    this.#state = { settings, loop: true, playing: false, pending: null, loaded: null, message: null };
  }

  readonly getState = () => this.#state;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  setSettings(change: Partial<Settings>) {
    const settings = { ...this.#state.settings, ...change };
    this.#update({ settings });
    this.#audio?.node.port.postMessage(settings);
  }

  setLoop(loop: boolean) {
    if (this.#source) this.#source.loop = loop;
    this.#update({ loop });
  }

  /** Decodes a track and plays it. Before the first press on the page, browsers allow no sound, so it waits for Play. */
  async load(track: Track) {
    const load = ++this.#latestLoad;
    if (!navigator.userActivation.hasBeenActive) {
      this.#update({ pending: track, message: `Press Play to hear ${track.name}.` });
      return;
    }
    this.#update({ pending: track, message: null });
    try {
      const [audio, bytes] = await Promise.all([
        this.#open(),
        track.read().catch((cause: unknown) => { throw new Error(track.readProblem, { cause }); }),
      ]);
      const buffer = await audio.ctx.decodeAudioData(bytes).catch((cause: unknown) => {
        throw new Error(`Could not decode ${track.name}. Try a WAV, AIFF or MP3 file.`, { cause });
      });
      if (load !== this.#latestLoad) return;
      this.#update({ pending: null, loaded: { track, buffer } });
      this.#start(audio, buffer);
    } catch (problem) {
      if (load === this.#latestLoad) this.#update({ pending: null, message: messageOf(problem) });
    }
  }

  async togglePlay() {
    const { playing, pending, loaded } = this.#state;
    if (playing) return this.#stop();
    if (pending) return this.load(pending);
    if (!loaded) return this.#update({ message: 'Pick a sample first.' });
    try {
      this.#start(await this.#open(), loaded.buffer);
    } catch (problem) {
      this.#update({ message: messageOf(problem) });
    }
  }

  /** Fills both arrays, of SCOPE_SAMPLES each, with the latest audio. */
  readScope(input: Float32Array<ArrayBuffer>, output: Float32Array<ArrayBuffer>) {
    this.#audio?.input.getFloatTimeDomainData(input);
    this.#audio?.output.getFloatTimeDomainData(output);
  }

  /** Returns the peaks since the last call. */
  takePeaks() {
    const peaks = this.#peaks;
    this.#peaks = noPeaks();
    return peaks;
  }

  /** Stops the sound and releases the audio device. Playing again opens a new one. */
  close() {
    this.#latestLoad++;
    this.#stop();
    this.#opening?.then(({ ctx }) => ctx.close(), () => {});
    this.#opening = this.#audio = null;
  }

  #update(change: Partial<PlayerState>) {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  #open() {
    if (this.#audio) void this.#audio.ctx.resume();
    if (this.#opening) return this.#opening;
    const opening = openAudio();
    this.#opening = opening;
    opening.then((audio) => {
      if (this.#opening !== opening) return;
      this.#audio = audio;
      audio.node.port.onmessage = ({ data }: MessageEvent<StagePeaks>) => {
        const held = this.#peaks;
        this.#peaks = {
          pre: Math.max(held.pre, data.pre), diff: Math.max(held.diff, data.diff),
          eq: Math.max(held.eq, data.eq), fader: Math.max(held.fader, data.fader),
        };
      };
      audio.node.port.postMessage(this.#state.settings);
    }, () => {
      if (this.#opening === opening) this.#opening = null;
    });
    return opening;
  }

  #start({ ctx, node, input }: Audio, buffer: AudioBuffer) {
    this.#stop();
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: this.#state.loop });
    source.connect(node);
    source.connect(input);
    source.onended = () => { if (source === this.#source) this.#stop(); };
    source.start();
    this.#source = source;
    this.#peaks = noPeaks();
    this.#update({ playing: true, message: null });
  }

  #stop() {
    this.#source?.stop();
    this.#source?.disconnect();
    this.#source = null;
    this.#update({ playing: false });
  }
}

function messageOf(problem: unknown) {
  return problem instanceof Error ? problem.message : String(problem);
}
