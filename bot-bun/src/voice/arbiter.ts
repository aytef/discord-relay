// Es gibt nur EINE Sprachverbindung, aber mehrere Benutzer. Hier steht, wem der Bot gerade gehört:
// Während jemand sendet, werden andere abgewiesen; nur der Verwalter darf übernehmen. Sendet niemand, bekommt ihn der Nächste.
import type { VoiceBasedChannel } from "discord.js";
import type { SinkStatus, VoiceSink } from "./sink.ts";

export const BUSY = "Der Bot wird gerade von jemand anderem benutzt.";
const NOT_IN_VOICE = "Du bist in keinem Sprachkanal: tritt einem bei und starte dann erneut";
const IDLE: SinkStatus = { channel: null, buffered: 0, dropped: 0, underruns: 0 };

/** Die eine Sprachverbindung (siehe connection.ts). */
export type Voice = {
  join(channel: VoiceBasedChannel): Promise<void>;
  start(channel: VoiceBasedChannel): Promise<void>;
  follow(channel: VoiceBasedChannel): Promise<void>;
  push(packet: Buffer): void;
  stop(): void;
  leave(): void;
  busy(): boolean;
  status(): SinkStatus;
};

type Options = {
  voice: Voice;
  channelOf: (userId: string) => Promise<VoiceBasedChannel | null>;
  isOwner: (userId: string) => boolean;
  /** Dieser Benutzer hat den Bot verloren, während er ihn benutzt hat. */
  onTaken?: (userId: string) => void;
};

export function createArbiter({ voice, channelOf, isOwner, onTaken }: Options) {
  let holder: string | null = null;
  let starting = false;
  let queue: Promise<unknown> = Promise.resolve();
  /** Übernahmen nacheinander: zwei gleichzeitige Starts dürfen sich nicht überkreuzen. */
  const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
    const done = queue.then(task);
    queue = done.catch(() => {});
    return done;
  };
  const inUse = () => starting || voice.busy();
  const blocked = (userId: string) => holder !== null && holder !== userId && inUse() && !isOwner(userId);

  /** Den Bot für `userId` sichern. Erst prüfen, dann verdrängen: ohne eigenen Sprachkanal wird niemand gestört. */
  async function take(userId: string): Promise<VoiceBasedChannel> {
    if (blocked(userId)) throw new Error(BUSY);
    const channel = await channelOf(userId);
    if (!channel) throw new Error(NOT_IN_VOICE);
    if (blocked(userId)) throw new Error(BUSY);
    if (holder !== null && holder !== userId) {
      const previous = holder, was = voice.busy();
      voice.stop();
      holder = null;
      if (was) onTaken?.(previous);
    }
    holder = userId;
    return channel;
  }

  const sink = {
    start: (userId: string) => inTurn(async () => {
      const channel = await take(userId);
      starting = true;
      try { await voice.start(channel); }
      finally { starting = false; }
      if (holder !== userId) {
        // während des Beitretens entzogen (Freischaltung weg oder /leave): nichts darf ohne Besitzer weiterlaufen
        if (holder === null) voice.leave();
        throw new Error(BUSY);
      }
    }),
    join: (userId: string) => inTurn(async () => {
      const channel = await take(userId);
      await voice.join(channel);
      return channel;
    }),
    push(userId: string, packet: Buffer) { if (holder === userId) voice.push(packet); },
    stop(userId: string) { if (holder === userId) voice.stop(); },
    /** Kanal verlassen darf, wem der Bot gehört, dazu der Verwalter; frei ist er auch für alle anderen. */
    leave(userId: string) {
      if (blocked(userId) || (holder !== null && holder !== userId && !isOwner(userId))) throw new Error(BUSY);
      const previous = holder, was = inUse();
      holder = null;
      voice.leave();
      if (previous !== null && previous !== userId && was) onTaken?.(previous);
    },
    /** Berechtigung entzogen: sofort raus, falls ihm der Bot gehört. */
    release(userId: string) {
      if (holder !== userId) return;
      holder = null;
      voice.leave();
    },
    /** Der Benutzer ist in einen anderen Kanal gegangen: der Bot folgt nur dem, dem er gerade gehört. */
    follow: async (userId: string, channel: VoiceBasedChannel) => { if (holder === userId) await voice.follow(channel); },
    status: (userId: string): SinkStatus => (holder === userId ? voice.status() : IDLE),
    /** Sendet dieser Benutzer gerade? */
    sending: (userId: string) => holder === userId && voice.busy(),
    /** Wer den Bot gerade belegt (sendet oder tritt dafür bei), sonst `null` = frei. */
    occupant: () => (inUse() ? holder : null),
    /** Wer sonst sendet gerade? */
    busyBy: (userId: string) => (holder !== null && holder !== userId && inUse() ? holder : null),
  } satisfies VoiceSink & Record<string, unknown>;
  return sink;
}
