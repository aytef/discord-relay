import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** `undefined`, wenn es die Datei noch nicht gibt oder sie unlesbar ist. */
export function readJson(file: string): any {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; }
}

/** Erst daneben schreiben, dann umbenennen: so gibt es nie eine halbe Datei. Nur für den Besitzer lesbar. */
export function writeJson(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  const next = `${file}.new`;
  writeFileSync(next, JSON.stringify(value), { mode: 0o600 });
  chmodSync(next, 0o600);
  renameSync(next, file);
}
