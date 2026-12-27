// Turns the text in arguments and environment variables into the names the cores accept.
import { MIXERS, QUALITY } from '../mackie-channel-core.ts';
import { AUTO_LEVEL_SUFFIX, CIRCUITS } from '../colour-circuits-core.ts';

function keyOf<T extends object>(table: T, value: string, what: string) {
  for (const key in table) if (key === value) return key;
  throw new Error(`unknown ${what} '${value}'. Use one of: ${Object.keys(table).join(', ')}.`);
}
const fromEnv = <T extends object>(table: T, name: string) => {
  const value = process.env[name];
  return value ? keyOf(table, value, name) : undefined;
};

export const quality = (value: string) => keyOf(QUALITY, value, 'quality');
export const model = (value: string) => keyOf(CIRCUITS, value, 'circuit');
export const envMixer = () => fromEnv(MIXERS, 'MIXER');
export const envCircuit = () => fromEnv(CIRCUITS, 'CIRCUIT');
export const envColourQuality = () => fromEnv(AUTO_LEVEL_SUFFIX, 'QUALITY');
