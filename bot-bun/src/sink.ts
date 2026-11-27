/** Wohin der Ton geht, je Benutzer. Das Relay kennt nur das, damit es sich ohne Discord testen lässt. */
export type SinkStatus = { channel: string | null; buffered: number; dropped: number; underruns: number };
export type VoiceSink = {
  /** Beitritt (falls nötig) und Wiedergabe beginnen. Wirft mit verständlichem Grund. */
  start(userId: string): Promise<void>;
  push(userId: string, packet: Buffer): void;
  stop(userId: string): void;
  leave(userId: string): Promise<void> | void;
  status(userId: string): SinkStatus;
};
