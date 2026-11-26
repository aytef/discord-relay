/** Wohin der Ton geht. Das Relay kennt nur das, damit es sich ohne Discord testen lässt. */
export type SinkStatus = { channel: string | null; buffered: number; dropped: number; underruns: number };
export type VoiceSink = {
  /** Beitritt (falls nötig) und Wiedergabe beginnen. Wirft mit verständlichem Grund. */
  start(): Promise<void>;
  push(packet: Buffer): void;
  stop(): void;
  leave(): void;
  status(): SinkStatus;
};
