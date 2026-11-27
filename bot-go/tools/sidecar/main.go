// Baut den Go-Bot als Beiprogramm der Companion-App: app/src-tauri/binaries/relay-bot-<Zieltripel>[.exe].
// Aufruf in bot-go/:  go run ./tools/sidecar   (Ziel aus TAURI_ENV_TARGET_TRIPLE, sonst dieser Rechner)
// Anders als bei der Bun-Variante lässt sich jedes Ziel von jedem Rechner aus bauen (kein C-Code).
package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

var targets = map[string][2]string{
	"x86_64-pc-windows-msvc":   {"windows", "amd64"},
	"x86_64-pc-windows-gnu":    {"windows", "amd64"},
	"aarch64-pc-windows-msvc":  {"windows", "arm64"},
	"aarch64-apple-darwin":     {"darwin", "arm64"},
	"x86_64-apple-darwin":      {"darwin", "amd64"},
	"x86_64-unknown-linux-gnu": {"linux", "amd64"},
}

func main() {
	triple := os.Getenv("TAURI_ENV_TARGET_TRIPLE")
	if triple == "" {
		for name, t := range targets {
			if t[0] == runtime.GOOS && t[1] == runtime.GOARCH && !strings.HasSuffix(name, "windows-gnu") {
				triple = name
			}
		}
	}
	target, ok := targets[triple]
	if !ok {
		fmt.Fprintf(os.Stderr, "Für das Ziel „%s“ gibt es kein Beiprogramm.\n", triple)
		os.Exit(1)
	}
	name := "relay-bot-" + triple
	if target[0] == "windows" {
		name += ".exe"
	}
	out, err := filepath.Abs(filepath.Join("..", "app", "src-tauri", "binaries", name))
	if err != nil {
		panic(err)
	}
	build := exec.Command("go", "build", "-trimpath", "-ldflags", "-s -w", "-o", out, "./cmd/relay-bot")
	build.Env = append(os.Environ(), "CGO_ENABLED=0", "GOOS="+target[0], "GOARCH="+target[1])
	build.Stdout, build.Stderr = os.Stdout, os.Stderr
	if err := build.Run(); err != nil {
		os.Exit(1)
	}
	fmt.Println("Beiprogramm:", out)
}
