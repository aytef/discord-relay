// Kopplung: /pair liefert einen kurzen Einmalcode, die App tauscht ihn gegen einen langen Schlüssel.
// Gespeichert wird nur dessen Hash. Jeder Benutzer hat genau ein gekoppeltes Gerät.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { readJson, writeJson } from "./store.ts";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // ohne leicht verwechselbare Zeichen
export const CODE_TTL_MS = 5 * 60_000;
const MAX_WRONG = 5;

const hash = (s: string) => createHash("sha256").update(s).digest();
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
const normalize = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

export class Pairing {
  /** je Benutzer höchstens ein offener Code */
  private readonly codes = new Map<string, { hash: Buffer; expires: number; wrong: number }>();
  private readonly file: string;
  private readonly ownerId: string;
  private readonly now: () => number;

  constructor(dir: string, ownerId: string, now: () => number = Date.now) {
    this.file = join(dir, "pairing.json");
    this.ownerId = ownerId;
    this.now = now;
  }

  /** Benutzer → Hash seines Schlüssels. */
  private load(): Record<string, string> {
    const saved = readJson(this.file);
    // früheres Format mit nur einem Gerät: das war das des Verwalters
    if (typeof saved?.tokenHash === "string") return { [this.ownerId]: saved.tokenHash };
    return saved?.users && typeof saved.users === "object" ? { ...saved.users } : {};
  }

  /** Neuer Code für diesen Benutzer; sein früherer wird ungültig. */
  createCode(userId: string): string {
    const raw = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    this.codes.set(userId, { hash: hash(raw), expires: this.now() + CODE_TTL_MS, wrong: 0 });
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
  }

  /**
   * Code einlösen: liefert den Schlüssel genau einmal, sonst null. Ein falscher Versuch lässt sich keinem Benutzer zuordnen und
   * zählt deshalb für alle offenen Codes; nach einigen verfallen sie.
   */
  redeem(input: string): { userId: string; token: string } | null {
    const tried = hash(normalize(input));
    let userId: string | null = null;
    for (const [id, code] of this.codes) {
      if (this.now() > code.expires) this.codes.delete(id);
      else if (same(tried, code.hash)) userId = id;
    }
    if (userId === null) {
      for (const [id, code] of this.codes) if (++code.wrong >= MAX_WRONG) this.codes.delete(id);
      return null;
    }
    this.codes.delete(userId);
    const token = randomBytes(32).toString("base64url");
    writeJson(this.file, { users: { ...this.load(), [userId]: hash(token).toString("hex") } });
    return { userId, token };
  }

  /** Wessen Schlüssel ist das? */
  verify(token: string): string | null {
    const given = hash(token);
    let found: string | null = null;
    for (const [id, stored] of Object.entries(this.load())) if (same(given, Buffer.from(String(stored), "hex"))) found = id;
    return found;
  }

  paired(userId: string) { return !!this.load()[userId]; }

  revoke(userId: string) {
    this.codes.delete(userId);
    const users = this.load();
    if (!(userId in users)) return;
    delete users[userId];
    writeJson(this.file, { users });
  }
}
