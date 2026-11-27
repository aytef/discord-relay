// Companion-App mit dem Go-Bot bauen (kleiner, noch in der Erprobung: siehe bot-go/README.md). Ergebnis: build/go/
//   bun tools/build-app-go.ts [weitere Angaben für „cargo tauri build“]
import { buildApp } from "./lib/build-app.ts";

buildApp({ id: "go", name: "Go-Bot", needs: [[["go", "version"], "Go fehlt: https://go.dev/dl (ab 1.26)"]], sidecar: "cd ../../bot-go && go run ./tools/sidecar" });
