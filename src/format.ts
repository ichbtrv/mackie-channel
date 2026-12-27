export function decibels(value: number) {
  const tenths = Math.round(value * 10);
  return `${tenths < 0 ? '−' : '+'}${(Math.abs(tenths) / 10).toFixed(1)} dB`;
}

export function ohms(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(2)} kΩ` : `${value.toFixed(1)} Ω`;
}

export function hertz(value: number) {
  return `${value.toFixed(value < 1 ? 2 : 1)} Hz`;
}
