// Builds all release packages into release/ (with SHA256SUMS):
//   bot zips       windows x64 + arm64, linux x64 + arm64       (Go cross compilation, works on any machine with Go)
//   companion zip  windows x64 + arm64                           (needs a Windows PC)
//   setup          windows x64 + arm64  (NSIS installer with companion app and bot, needs a Windows PC)
//
//   bun tools/release.ts              # everything (Windows)
//   bun tools/release.ts --bots-only  # only the bot zips (any system)
//   bun tools/release.ts --no-arm64   # skip the ARM64 builds
// macOS packages: bun tools/build-app.ts on a Mac.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

const root = join(import.meta.dirname, "..");
const app = join(root, "app");
const out = join(root, "release");
const args = process.argv.slice(2);
const botsOnly = args.includes("--bots-only");
const noArm = args.includes("--no-arm64");

function fail(message: string): never {
  console.error(`\nERROR: ${message}`);
  process.exit(1);
}

function run(command: string[], options: { cwd?: string; env?: Record<string, string> } = {}) {
  const result = Bun.spawnSync(command, { cwd: options.cwd, env: { ...process.env, ...options.env }, stdout: "inherit", stderr: "inherit", stdin: "inherit" });
  if (!result.success) fail(`"${command.join(" ")}" failed (output above).`);
}

function works(command: string[]) {
  try { return Bun.spawnSync(command, { stdout: "ignore", stderr: "ignore" }).success; } catch { return false; }
}

const version: string = JSON.parse(readFileSync(join(app, "src-tauri", "tauri.conf.json"), "utf8")).version;

// zip the contents of a folder; "zip" where it exists, otherwise the "tar" of Windows 10 and later, which writes zip files with -a
function zip(dir: string, file: string) {
  if (Bun.which("zip")) run(["zip", "-q", "-9", "-r", file, "."], { cwd: dir });
  else run(["tar", "-a", "-c", "-f", file, "-C", dir, "."]);
}

function stage(name: string, files: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), `${name}-`));
  for (const [from, to] of files) copyFileSync(from, join(dir, to));
  return dir;
}

console.log(`== discord-audio-relay ${version}`);
if (!works(["go", "version"])) fail("Go is missing: https://go.dev/dl (1.26 or later)");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// ---- Bot: plain Go cross compilation, no C code ----
const botTargets: [string, string, string][] = [
  ["windows", "amd64", "windows_x64"], ["windows", "arm64", "windows_arm64"],
  ["linux", "amd64", "linux_x64"], ["linux", "arm64", "linux_arm64"],
];
for (const [os, arch, label] of botTargets) {
  if (noArm && arch === "arm64") continue;
  const exe = os === "windows" ? "relay-bot.exe" : "relay-bot";
  const built = mkdtempSync(join(tmpdir(), "relay-bot-"));
  run(["go", "build", "-trimpath", "-ldflags", "-s -w", "-o", join(built, exe), "./cmd/relay-bot"], { cwd: join(root, "bot"), env: { CGO_ENABLED: "0", GOOS: os, GOARCH: arch } });
  const dir = stage("bot", [[join(built, exe), exe], [join(root, ".env.example"), ".env.example"], [join(root, "LICENSE"), "LICENSE"]]);
  zip(dir, join(out, `discord-audio-relay-bot_${version}_${label}.zip`));
  console.log(`   bot ${label}`);
}

// ---- Companion app and setup: Windows only ----
if (!botsOnly) {
  if (process.platform !== "win32") fail("The companion app and the setup are built on a Windows PC. Use --bots-only for the bot zips.");
  const required: [string[], string][] = [
    [["cargo", "--version"], "Rust is missing: https://rustup.rs"],
    [["cargo", "tauri", "--version"], 'Tauri CLI is missing: cargo install tauri-cli --version "^2" --locked'],
    [["cmake", "--version"], "CMake is missing (for the Opus codec): winget install Kitware.CMake"],
    [["bun", "--version"], "Bun is missing: winget install Oven-sh.Bun"],
  ];
  const missing = required.filter(([command]) => !works(command)).map(([, hint]) => hint);
  if (missing.length) fail(`Tools are missing:\n  - ${missing.join("\n  - ")}`);

  const targets: [string, string][] = [["x86_64-pc-windows-msvc", "windows_x64"]];
  if (!noArm) targets.push(["aarch64-pc-windows-msvc", "windows_arm64"]);
  for (const [triple] of targets) {
    // the ARM64 build also needs "MSVC v143 - VS 2022 C++ ARM64 build tools" in the Visual Studio Build Tools installer
    run(["rustup", "target", "add", triple]);
  }
  const targetDir = process.env.CARGO_TARGET_DIR || join(app, "target");
  for (const [triple, label] of targets) {
    console.log(`== companion app and setup ${label} (${triple})`);
    // a bot sidecar left over from another target must not end up in this build
    rmSync(join(app, "src-tauri", "binaries"), { recursive: true, force: true });
    run(["cargo", "tauri", "build", "--target", triple, "--bundles", "nsis"], { cwd: join(app, "src-tauri") });
    const release = join(targetDir, triple, "release");
    const exe = join(release, "relay-companion.exe");
    if (!existsSync(exe)) fail(`${exe} is missing.`);
    zip(stage("companion", [[exe, "relay-companion.exe"], [join(root, "LICENSE"), "LICENSE"]]), join(out, `discord-audio-relay-companion_${version}_${label}.zip`));
    const nsis = join(release, "bundle", "nsis");
    const setup = existsSync(nsis) ? readdirSync(nsis).find((f) => f.endsWith("-setup.exe")) : undefined;
    if (!setup) fail(`No setup found in ${nsis}.`);
    copyFileSync(join(nsis, setup), join(out, `discord-audio-relay_${version}_${label}-setup.exe`));
  }
}

// ---- Checksums ----
const lines = readdirSync(out).sort().map((name) => `${createHash("sha256").update(readFileSync(join(out, name))).digest("hex")}  ${name}`);
writeFileSync(join(out, "SHA256SUMS"), lines.join("\n") + "\n");
console.log("\n== Done: release/");
for (const name of readdirSync(out).sort()) console.log(`  ${name}`);
