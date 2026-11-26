// Wer den Bot benutzen darf: der Verwalter (DISCORD_OWNER_ID) immer, dazu die von ihm freigeschalteten Benutzer.
import { join } from "node:path";
import { readJson, writeJson } from "./store.ts";

export type AllowedUser = { id: string; name: string };
/** So viele passen in das Auswahlmenü von Discord, mit dem man sie wieder entfernt. */
export const MAX_ALLOWED = 25;

export class Access {
  readonly ownerId: string;
  private readonly file: string;
  private users: AllowedUser[];

  constructor(dir: string, ownerId: string) {
    this.ownerId = ownerId;
    this.file = join(dir, "allowed.json");
    const saved = readJson(this.file)?.users;
    this.users = Array.isArray(saved) ? saved.filter((u) => typeof u?.id === "string" && typeof u?.name === "string" && u.id !== ownerId) : [];
  }

  isOwner(id: string) { return id === this.ownerId; }
  has(id: string) { return this.isOwner(id) || this.users.some((u) => u.id === id); }
  list(): readonly AllowedUser[] { return this.users; }

  add(id: string, name: string): "added" | "exists" | "full" {
    if (this.has(id)) return "exists";
    if (this.users.length >= MAX_ALLOWED) return "full";
    this.save([...this.users, { id, name }]);
    return "added";
  }

  remove(id: string): boolean {
    const rest = this.users.filter((u) => u.id !== id);
    if (rest.length === this.users.length) return false;
    this.save(rest);
    return true;
  }

  private save(users: AllowedUser[]) {
    writeJson(this.file, { users });
    this.users = users; // erst nach dem Schreiben: Speicher und Datei laufen nicht auseinander
  }
}
