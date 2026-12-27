import { CIRCUITS, ColourCircuit } from '../colour-circuits-core.ts';
import { MackieChannel, MIXERS, type Mixer } from '../mackie-channel-core.ts';
import { decibels, hertz, ohms } from './format.ts';
import type { StagePeaks } from './player.ts';
import { isMixer, type CircuitId } from './settings.ts';

export interface Reading {
  label: string;
  value: string;
  /** The parts it comes from. */
  parts?: string;
}

export interface Stage {
  key: keyof StagePeaks;
  name: string;
  parts: string;
  /** The most its output can swing, in volts. */
  limit: number;
}

export const CIRCUIT_LIST: { id: CircuitId; name: string; description: string; pot: string }[] = [
  { id: 'vlzpro', name: '1604-VLZ Pro', description: 'Mackie 1604-VLZ Pro channel: discrete preamp and op-amps.', pot: 'Channel TRIM' },
  { id: 'vlz', name: 'CR1604-VLZ', description: 'Mackie CR1604-VLZ channel: the mixer before the Pro, with a simpler preamp.', pot: 'Channel TRIM' },
  { id: 'ts808', name: 'Tube Screamer', description: CIRCUITS.ts808.desc, pot: 'DRIVE Pot, 500K' },
  { id: 'fuzz', name: 'Fuzz Face', description: CIRCUITS.fuzz.desc, pot: 'FUZZ Pot + Guitar Volume' },
  { id: 'tweed', name: 'Tweed Champ', description: CIRCUITS.tweed.desc, pot: 'VOLUME Pot, 1M' },
];

const MIXER_PARTS: Record<Mixer, { gainLeg: string; preamp: string; corner: string; pad: string; stages: Omit<Stage, 'limit'>[] }> = {
  vlzpro: {
    gainLeg: 'Trim R162 + R1', preamp: 'U17/U25 to U33', corner: 'C1 1000 µF', pad: 'R220/R197',
    stages: [{ key: 'pre', name: 'Preamp', parts: 'U17A / U25A NJM2068' }, { key: 'diff', name: 'Diff Amp', parts: 'U33A NJM2068' }],
  },
  vlz: {
    gainLeg: 'Trim R162 + R108', preamp: 'Q103/Q104 to U101', corner: 'C103 470 µF', pad: 'R114/R166',
    stages: [{ key: 'diff', name: 'Preamp', parts: 'U101A NJM4560' }],
  },
};
const SHARED_STAGES: Omit<Stage, 'limit'>[] = [
  { key: 'eq', name: 'EQ Stage', parts: 'U101B NJM4560' },
  { key: 'fader', name: 'Fader Amp', parts: 'U103A NJM4560' },
];

export function stagesOf(circuit: CircuitId): Stage[] {
  if (!isMixer(circuit)) return [];
  const { limits } = MIXERS[circuit];
  return [...MIXER_PARTS[circuit].stages, ...SHARED_STAGES].map((stage) => ({ ...stage, limit: limits[stage.key] }));
}

const mixerProbes = new Map<Mixer, MackieChannel>();
const colourProbes = new Map<CircuitId, ColourCircuit>();

function remember<K, V>(cache: Map<K, V>, key: K, make: () => V) {
  const value = cache.get(key) ?? make();
  cache.set(key, value);
  return value;
}

/** What the core reports about a circuit at a Drive from 0 to 1. The Mackie readings are null for the other circuits. */
export function readCircuit(circuit: CircuitId, drive: number) {
  if (!isMixer(circuit)) {
    const probe = remember(colourProbes, circuit, () => new ColourCircuit(48000, { model: circuit, oversample: 2 }));
    probe.setParams({ drive });
    const info = probe.info();
    return { latencySamples: info.latencySamples, autoLevel: decibels(info.autoLevelDb), mixer: null };
  }
  const probe = remember(mixerProbes, circuit, () => new MackieChannel(48000, { mixer: circuit, quality: 'lite' }));
  probe.setParams({ drive });
  const info = probe.info(), parts = MIXER_PARTS[circuit];
  return {
    latencySamples: info.latencySamples,
    autoLevel: decibels(info.autoLevelDb),
    mixer: {
      channelGain: decibels(info.channelGainDb),
      pad: { label: 'Input Pad', value: decibels(info.padDb), parts: parts.pad },
      preamp: [
        { label: 'Preamp Gain', value: decibels(info.preGainDb), parts: parts.preamp },
        { label: 'Gain Leg', value: ohms(info.gainLegOhms), parts: parts.gainLeg },
        { label: 'Low Corner', value: hertz(info.c1CornerHz), parts: parts.corner },
      ],
    },
  };
}
