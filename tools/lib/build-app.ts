// Ablauf des Build-Skripts: Companion-App samt Bot-Beiprogramm bauen und das Ergebnis nach build/ legen:
// Installationspaket(e) und die beiden Programme einzeln.
// Läuft unter Windows und macOS. Gebaut wird immer nur für das System, auf dem das Skript läuft (oder --target).
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dirname, "..", "..");
const app = join(root, "app");

function fail(message: string): never {
  console.error(`\nFEHLER: ${message}`);
  process.exit(1);
}

function works(command: string[]) {
  try { return Bun.spawnSync(command, { stdout: "ignore", stderr: "ignore" }).success; }
  catch { return false; } // Programm nicht gefunden
}

const size = (path: string): number => {
  const info = statSync(path);
  return info.isDirectory() ? readdirSync(path, { withFileTypes: true }).reduce((sum, e) => sum + (e.isSymbolicLink() ? 0 : size(join(path, e.name))), 0) : info.size;
};

function option(args: string[], name: string) {
  const at = args.findIndex((a) => a === name || a.startsWith(`${name}=`));
  if (at < 0) return undefined;
  return args[at]!.includes("=") ? args[at]!.slice(name.length + 1) : args[at + 1];
}

export function buildApp(args: string[] = process.argv.slice(2)) {
  console.log("== Discord Relay bauen");
  const required: [string[], string][] = [
    [["cargo", "--version"], "Rust fehlt: https://rustup.rs"],
    [["cargo", "tauri", "--version"], 'Tauri-CLI fehlt: cargo install tauri-cli --version "^2" --locked'],
    [["cmake", "--version"], "CMake fehlt (für den Opus-Codec): winget install Kitware.CMake bzw. brew install cmake"],
    [["go", "version"], "Go fehlt: https://go.dev/dl (ab 1.26)"],
  ];
  const missing = required.filter(([command]) => !works(command)).map(([, hint]) => hint);
  if (missing.length) fail(`Es fehlen Werkzeuge:\n  - ${missing.join("\n  - ")}`);

  const triple = option(args, "--target");
  const target = join(process.env.CARGO_TARGET_DIR || join(app, "target"), ...(triple ? [triple] : []), "release");
  const bundle = join(target, "bundle");
  const suffix = process.platform === "win32" ? ".exe" : "";
  const sidecarName = `relay-bot${suffix}`;
  // Reste eines früheren Baus dürfen nicht im Ergebnis landen
  rmSync(bundle, { recursive: true, force: true });
  rmSync(join(target, sidecarName), { force: true });
  rmSync(join(app, "src-tauri", "binaries"), { recursive: true, force: true });
  // so kopiert Tauri das Beiprogramm sicher neu, auch wenn sich am Rust-Code nichts geändert hat
  const now = new Date();
  utimesSync(join(app, "src-tauri", "tauri.conf.json"), now, now);

  const build = Bun.spawnSync(["cargo", "tauri", "build", ...args], { cwd: join(app, "src-tauri"), stdout: "inherit", stderr: "inherit", stdin: "inherit" });
  if (!build.success) fail("Der Bau ist fehlgeschlagen (Ausgabe oben).");

  // Gegenprobe: steckt wirklich das eben gebaute Beiprogramm in der App?
  const built = join(app, "src-tauri", "binaries");
  const source = existsSync(built) ? readdirSync(built).find((f) => f.startsWith("relay-bot-")) : undefined;
  const used = join(target, sidecarName);
  if (!source || !existsSync(used)) fail("Das Bot-Beiprogramm wurde nicht gefunden.");
  if (size(used) !== size(join(built, source))) fail(`In ${relative(root, target)} liegt ein anderes Beiprogramm als das eben gebaute. Einmal „cargo clean“ in app/ und neu bauen.`);

  const out = join(root, "build");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const wanted = [".exe", ".msi", ".dmg", ".app", ".deb", ".rpm", ".AppImage"];
  const results: string[] = [];
  for (const kind of existsSync(bundle) ? readdirSync(bundle) : []) {
    const folder = join(bundle, kind);
    if (!statSync(folder).isDirectory()) continue;
    for (const name of readdirSync(folder)) {
      if (!wanted.some((end) => name.endsWith(end))) continue;
      const to = join(out, name);
      // eine .app ist ein Ordner mit Signatur und Verknüpfungen: „ditto“ erhält beides
      if (process.platform === "darwin" && name.endsWith(".app")) {
        if (!Bun.spawnSync(["ditto", join(folder, name), to], { stderr: "inherit" }).success) fail(`${name} ließ sich nicht kopieren.`);
      } else cpSync(join(folder, name), to, { recursive: true, verbatimSymlinks: true });
      results.push(name);
    }
  }
  if (!results.length) fail(`In ${relative(root, bundle)} liegt kein Paket.`);
  // dazu beide Programme einzeln. Nebeneinander in einem Ordner findet die App ihren Bot, auch ohne Installation
  for (const name of [`relay-companion${suffix}`, sidecarName]) {
    const from = join(target, name);
    if (!existsSync(from)) fail(`${relative(root, from)} fehlt.`);
    copyFileSync(from, join(out, name)); // behält unter macOS das Recht zum Ausführen
    results.push(name);
  }

  console.log(`\n== Fertig: build/`);
  for (const name of results) console.log(`  ${name}  (${(size(join(out, name)) / 1e6).toFixed(1)} MB)`);
}
