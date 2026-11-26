// Kopplung: /pair liefert einen kurzen Einmalcode, die App tauscht ihn gegen einen langen Schlüssel.
// Gespeichert wird nur dessen Hash. Es gibt genau ein gekoppeltes Gerät.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // ohne leicht verwechselbare Zeichen
export const CODE_TTL_MS = 5 * 60_000;
const MAX_WRONG = 5;

const hash = (s: string) => createHash("sha256").update(s).digest();
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
const normalize = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

export class Pairing {
  private code: { hash: Buffer; expires: number; wrong: number } | null = null;
  private readonly dir: string;
  private readonly now: () => number;

  constructor(dir: string, now: () => number = Date.now) { this.dir = dir; this.now = now; }
  private get file() { return join(this.dir, "pairing.json"); }

  /** Neuer Code; ein früherer wird ungültig. */
  createCode(): string {
    const raw = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    this.code = { hash: hash(raw), expires: this.now() + CODE_TTL_MS, wrong: 0 };
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
  }

  /** Code einlösen: liefert den Schlüssel genau einmal, sonst null. Nach einigen Fehlversuchen verfällt der Code. */
  redeem(input: string): string | null {
    const c = this.code;
    if (!c || this.now() > c.expires) return null;
    if (!same(hash(normalize(input)), c.hash)) {
      if (++c.wrong >= MAX_WRONG) this.code = null;
      return null;
    }
    this.code = null;
    const token = randomBytes(32).toString("base64url");
    mkdirSync(this.dir, { recursive: true });
    const next = `${this.file}.new`;
    writeFileSync(next, JSON.stringify({ tokenHash: hash(token).toString("hex") }), { mode: 0o600 });
    chmodSync(next, 0o600);
    renameSync(next, this.file);
    return token;
  }

  verify(token: string): boolean {
    try { return same(hash(token), Buffer.from(JSON.parse(readFileSync(this.file, "utf8")).tokenHash, "hex")); }
    catch { return false; }
  }
  get paired() { try { return !!JSON.parse(readFileSync(this.file, "utf8")).tokenHash; } catch { return false; } }
  revoke() { this.code = null; rmSync(this.file, { force: true }); }
}
