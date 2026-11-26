// Puffer zwischen Netz und Discord. Discord holt alle 20 ms ein Paket; über TCP kommen sie in Schüben an.
export const FRAME_MS = 20;

export class JitterBuffer {
  private queue: Buffer[] = [];
  private filling = true;
  dropped = 0;
  underruns = 0;
  readonly target: number;
  readonly max: number;

  /** target: so viele Pakete vor dem ersten Abspielen; max: darüber wird Altes verworfen (die Verzögerung bleibt begrenzt). */
  constructor(target = 6, max = 25) {
    this.target = target;
    this.max = max;
  }

  push(packet: Buffer) {
    this.queue.push(packet);
    // Stau oder schnellere Uhr beim Sender: auf den Zielstand zurück, in einem Schritt statt laufend zu knacken
    if (this.queue.length > this.max) this.dropped += this.queue.splice(0, this.queue.length - this.target).length;
  }

  /** null = gerade nichts (der Player sendet dann Stille). */
  pull(): Buffer | null {
    if (this.filling) {
      if (this.queue.length < this.target) return null;
      this.filling = false;
    }
    const next = this.queue.shift();
    if (next) return next;
    this.filling = true; // leergelaufen: erst wieder etwas ansammeln
    this.underruns++;
    return null;
  }

  clear() { this.queue = []; this.filling = true; this.dropped = 0; this.underruns = 0; }
  get size() { return this.queue.length; }
}
