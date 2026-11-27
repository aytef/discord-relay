// Companion-App mit dem Bun-Bot bauen (erprobt). Ergebnis: build/bun/
//   bun tools/build-app-bun.ts [weitere Angaben für „cargo tauri build“]
import { buildApp } from "./lib/build-app.ts";

buildApp({ id: "bun", name: "Bun-Bot", needs: [], sidecar: "cd ../../bot-bun && bun install --frozen-lockfile && bun tools/sidecar.ts" });
