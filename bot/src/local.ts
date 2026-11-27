// Lokaler Modus: die Companion-App startet den Bot als Beiprogramm. Sie gibt alles über Umgebungsvariablen vor, liest
// Meldungen als Zeilen „@relay {JSON}“ aus der Standardausgabe und hält die Standardeingabe offen, solange sie läuft.
export const PREFIX = "@relay ";

export type LocalEvent =
  /** Bereit: auf diesem Port (nur 127.0.0.1) mit diesem Einmalcode koppeln */
  | { event: "ready"; port: number; code: string; bot: string; invite: string; servers: number }
  | { event: "servers"; servers: number }
  | { event: "error"; code: "config" | "token" | "network" | "unknown"; message: string };

export function emit(event: LocalEvent, write: (line: string) => void = (line) => void process.stdout.write(line)) {
  write(`${PREFIX}${JSON.stringify(event)}\n`);
}

/** Warum der Start gescheitert ist, in verständlich. Der Text enthält nie den Token. */
export function failure(e: unknown): Extract<LocalEvent, { event: "error" }> {
  const error = e as { code?: unknown; message?: string };
  if (error?.code === "TokenInvalid") return { event: "error", code: "token", message: "Discord lehnt den Bot-Token ab. Bitte neu kopieren." };
  if (typeof error?.code === "string" && /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ConnectionRefused|FailedToOpenSocket)$/.test(error.code))
    return { event: "error", code: "network", message: "Discord ist nicht erreichbar. Prüfe die Internetverbindung." };
  return { event: "error", code: "unknown", message: String(error?.message ?? e).slice(0, 300) };
}

/**
 * Ruft `gone` auf, sobald die Eingabe endet: die App ist beendet oder abgestürzt, ihr Ende der Leitung ist zu. So bleibt auf
 * keinem Betriebssystem ein verwaister Bot zurück.
 */
export function watchParent(input: NodeJS.ReadableStream, gone: () => void) {
  let done = false;
  const once = () => { if (!done) { done = true; gone(); } };
  input.on("end", once).on("close", once).on("error", once);
  input.resume(); // ohne zu lesen käme das Ende nie an
}
