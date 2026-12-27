import { MIXERS, type Mixer, type Quality } from '../mackie-channel-core.ts';
import type { Model } from '../colour-circuits-core.ts';

export type CircuitId = Mixer | Model;

/** What the page tells the worklet to run. */
export interface Settings {
  circuit: CircuitId;
  /** 0 to 1. */
  drive: number;
  /** Applies to the two Mackies. The other circuits always run at 2x. */
  quality: Quality;
  bypass: boolean;
}

export function isMixer(circuit: CircuitId): circuit is Mixer {
  return Object.hasOwn(MIXERS, circuit);
}
