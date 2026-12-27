const CLIP_AT = 0.97;
const METER_RANGE_DB = 30;
const SIGNAL_ABOVE_DB = -40;

const decibelsBelow = (volts: number, limit: number) => 20 * Math.log10(Math.max(volts, 1e-6) / limit);

export function meterFraction(volts: number, limit: number) {
  return Math.min(1, Math.max(0, 1 + decibelsBelow(volts, limit) / METER_RANGE_DB));
}

export const isClipping = (volts: number, limit: number) => volts > CLIP_AT * limit;

export const hasSignal = (volts: number, limit: number) => decibelsBelow(volts, limit) > SIGNAL_ABOVE_DB;

/** The index where the wave first rises through zero, or `from` if it doesn't within half the buffer. */
export function findTrigger(wave: Float32Array, from: number) {
  for (let i = from + 1; i < wave.length / 2; i++) if (wave[i - 1] < 0 && wave[i] >= 0) return i;
  return from;
}
