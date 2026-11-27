// Spielt die Opus-Pakete der App ohne Umkodieren ab: der AudioPlayer liest alle 20 ms ein Paket aus dem Jitterpuffer.
import { Readable } from "node:stream";
import { NoSubscriberBehavior, StreamType, createAudioPlayer, createAudioResource, type AudioPlayer } from "@discordjs/voice";
import { JitterBuffer } from "./jitter.ts";

/** Der Player holt Pakete selbst mit `read()`. Die Stream-Pufferung von Node würde nur Verzögerung hinzufügen. */
class LiveStream extends Readable {
  private readonly source: () => Buffer | null;
  constructor(source: () => Buffer | null) { super({ objectMode: true }); this.source = source; }
  override _read() {}
  override read(): any { return this.destroyed ? null : this.source(); }
}

export function createLivePlayer(): { player: AudioPlayer; jitter: JitterBuffer; begin: () => void; end: () => void } {
  const jitter = new JitterBuffer();
  // Aussetzer (Funkstille am PC, Netzhänger) dürfen die Wiedergabe nicht beenden
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play, maxMissedFrames: Number.MAX_SAFE_INTEGER } });
  let stream: LiveStream | null = null;
  const end = () => { player.stop(true); stream?.destroy(); stream = null; jitter.clear(); };
  const begin = () => {
    end();
    stream = new LiveStream(() => jitter.pull());
    const resource = createAudioResource(stream, { inputType: StreamType.Opus, silencePaddingFrames: 5 });
    stream.emit("readable"); // sonst wartet der Player auf Daten, die er selbst abholen müsste
    player.play(resource);
  };
  return { player, jitter, begin, end };
}
