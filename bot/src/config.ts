import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type Config = { token: string; guildId: string; ownerId: string; host: string; port: number; dataDir: string; publicUrl: string };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const file = resolve(env.ENV_FILE ?? join(import.meta.dirname, "..", "..", ".env"));
  if (existsSync(file)) {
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
  const port = Number(env.PORT ?? 8790);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT ungültig");
  return {
    token: need("DISCORD_TOKEN"), guildId: need("DISCORD_GUILD_ID", /^\d{15,22}$/), ownerId: need("DISCORD_OWNER_ID", /^\d{15,22}$/),
    host: env.HOST?.trim() || "127.0.0.1", port, dataDir: resolve(env.DATA_DIR ?? join(import.meta.dirname, "..", "data")),
    publicUrl: env.PUBLIC_URL?.trim() ?? "",
  };
}
