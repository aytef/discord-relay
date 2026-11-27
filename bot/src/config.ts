import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type Config = { token: string; ownerId: string; host: string; port: number; dataDir: string; publicUrl: string;
  /** von der Companion-App als Beiprogramm gestartet (siehe local.ts) */
  local: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const local = env.RELAY_LOCAL === "1";
  const file = resolve(env.ENV_FILE ?? join(import.meta.dirname, "..", "..", ".env"));
  // lokal gibt allein die App alles vor: keine zufällig herumliegende .env
  if (!local && existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !line.trimStart().startsWith("#") && env[m[1]!] === undefined && m[2]) env[m[1]!] = m[2].replace(/^(["'])(.*)\1$/, "$2");
    }
  }
  const need = (name: string, pattern?: RegExp) => {
    const v = env[name]?.trim() ?? "";
    if (!v) throw new Error(`${name} fehlt (siehe .env.example)`);
    if (pattern && !pattern.test(v)) throw new Error(`${name} hat nicht das erwartete Format`);
    return v;
  };
  // lokal: freier Port (0), die App erfährt ihn aus der Bereit-Meldung
  const port = local ? 0 : Number(env.PORT ?? 8790);
  if (!local && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error("PORT ungültig");
  return {
    token: need("DISCORD_TOKEN"), ownerId: need("DISCORD_OWNER_ID", /^\d{15,22}$/),
    // lokal niemals aus dem Netz erreichbar, egal was in der Umgebung steht
    host: local ? "127.0.0.1" : env.HOST?.trim() || "127.0.0.1", port, local,
    // kompiliert zeigt die Voreinstellung ins schreibgeschützte Innere der Datei: lokal muss die App den Ordner nennen
    dataDir: resolve(local ? need("DATA_DIR") : env.DATA_DIR ?? join(import.meta.dirname, "..", "data")),
    publicUrl: local ? "" : env.PUBLIC_URL?.trim() ?? "",
  };
}
