// Testton (/test): beweist, dass Sprachverbindung und Verschlüsselung stehen, noch ohne Companion-App.
import OpusScript from "opusscript";

export function testTone(seconds = 3): Buffer[] {
  const rate = 48_000, samples = 960, encoder = new OpusScript(rate, 2, OpusScript.Application.AUDIO);
  const frames: Buffer[] = [];
  for (let f = 0; f < seconds * 50; f++) {
    const pcm = Buffer.alloc(samples * 4);
    for (let i = 0; i < samples; i++) {
      const t = (f * samples + i) / rate, fade = Math.min(1, t * 20, (seconds - t) * 20);
      const value = Math.round(Math.sin(2 * Math.PI * (t < seconds / 2 ? 440 : 660) * t) * 5000 * Math.max(0, fade));
      pcm.writeInt16LE(value, i * 4); pcm.writeInt16LE(value, i * 4 + 2);
    }
    frames.push(Buffer.from(encoder.encode(pcm, samples)));
  }
  encoder.delete();
  return frames;
}
