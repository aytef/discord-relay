// Einstellungen, die der Verwalter in Discord umschaltet. Für alle Benutzer gleich.
import { join } from "node:path";
import { readJson, writeJson } from "./store.ts";

export class Settings {
  private readonly file: string;
  private servers: boolean;

  constructor(dir: string) {
    this.file = join(dir, "settings.json");
    this.servers = readJson(this.file)?.followServers !== false; // ohne Datei: an, wie bisher
  }

  /** Darf der Bot seinem Benutzer von selbst auf einen anderen Server folgen? */
  get followServers() { return this.servers; }

  setFollowServers(on: boolean) {
    writeJson(this.file, { followServers: on });
    this.servers = on; // erst nach dem Schreiben: Speicher und Datei laufen nicht auseinander
  }
}
