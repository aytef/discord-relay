// Baut den Bot als Beiprogramm der Companion-App: app/src-tauri/binaries/relay-bot-<Zieltripel>[.exe].
// Ruft Tauri vor dem Bauen auf (tauri.conf.json); das Ziel nennt es in TAURI_ENV_TARGET_TRIPLE.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const TARGETS: Record<string, { bun: string; platform: string }> = {
  "x86_64-pc-windows-msvc": { bun: "bun-windows-x64", platform: "win32-x64" },
  "x86_64-pc-windows-gnu": { bun: "bun-windows-x64", platform: "win32-x64" },
  "aarch64-apple-darwin": { bun: "bun-darwin-arm64", platform: "darwin-arm64" },
  "x86_64-apple-darwin": { bun: "bun-darwin-x64", platform: "darwin-x64" },
  "x86_64-unknown-linux-gnu": { bun: "bun-linux-x64", platform: "linux-x64" },
};

const host = () => Bun.spawnSync(["rustc", "-vV"]).stdout.toString().match(/^host: (\S+)$/m)?.[1];
const triple = process.env.TAURI_ENV_TARGET_TRIPLE || host() || "";
const target = TARGETS[triple];
if (!target) throw new Error(`Für das Ziel „${triple || "unbekannt"}“ gibt es kein Beiprogramm.`);
// die native Sprachverschlüsselung kommt als Paket je Plattform und ist nur für diese hier installiert
if (target.platform !== `${process.platform}-${process.arch}`)
  throw new Error(`Das Beiprogramm lässt sich nur auf dem Zielsystem bauen (hier ${process.platform}-${process.arch}, Ziel ${target.platform}).`);

const root = join(import.meta.dirname, "..");
const folder = join(root, "..", "app", "src-tauri", "binaries");
mkdirSync(folder, { recursive: true });
const out = join(folder, `relay-bot-${triple}${triple.includes("windows") ? ".exe" : ""}`);
const build = Bun.spawnSync([process.execPath, "build", "--compile", "--minify", `--target=${target.bun}`, "--external", "ffmpeg-static", "src/main.ts", "--outfile", out], { cwd: root, stdout: "inherit", stderr: "inherit" });
if (!build.success) process.exit(1);
console.log(`Beiprogramm: ${out}`);
