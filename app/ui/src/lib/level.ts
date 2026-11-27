/** Pegel 0…1000 in Dezibel; `null` = Stille. */
export const decibel = (value: number) => (value > 0 ? 20 * Math.log10(value / 1000) : null);

/** Anteil 0…1 auf einer Skala von -48 dB bis 0 dB: leise Stellen bleiben sichtbar. */
export function loudness(value: number) {
  const db = decibel(value);
  return db === null ? 0 : Math.max(0, Math.min(1, (db + 48) / 48));
}
