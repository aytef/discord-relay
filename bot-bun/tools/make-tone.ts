// Erzeugt src/tone-frames.json: den Testton als fertige Opus-Pakete (3 s: erst tief, dann hoch). Nur nötig, wenn sich der Ton
// ändern soll:  bun tools/make-tone.ts
import OpusScript from "opusscript";

const seconds = 3, rate = 48_000, samples = 960;
const encoder = new OpusScript(rate, 2, OpusScript.Application.AUDIO);
const frames: string[] = [];
for (let f = 0; f < seconds * 50; f++) {
  const pcm = Buffer.alloc(samples * 4);
  for (let i = 0; i < samples; i++) {
    const t = (f * samples + i) / rate, fade = Math.min(1, t * 20, (seconds - t) * 20);
    const value = Math.round(Math.sin(2 * Math.PI * (t < seconds / 2 ? 440 : 660) * t) * 5000 * Math.max(0, fade));
    pcm.writeInt16LE(value, i * 4); pcm.writeInt16LE(value, i * 4 + 2);
  }
  frames.push(Buffer.from(encoder.encode(pcm, samples)).toString("base64"));
}
encoder.delete();
await Bun.write(new URL("../src/voice/tone-frames.json", import.meta.url), JSON.stringify(frames) + "\n");
console.log(`${frames.length} Pakete geschrieben.`);
