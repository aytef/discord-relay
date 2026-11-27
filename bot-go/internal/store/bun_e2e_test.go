//go:build e2e

package store

import (
	"os"
	"strings"
	"testing"
)

// Liest Dateien, die der Code von bot-bun wirklich geschrieben hat (BUN_DATA, Schlüssel in BUN_TOKEN).
func TestVomBunBotGeschriebeneDateien(t *testing.T) {
	dir, token := os.Getenv("BUN_DATA"), strings.TrimSpace(os.Getenv("BUN_TOKEN"))
	if dir == "" || token == "" {
		t.Skip("BUN_DATA und BUN_TOKEN fehlen")
	}
	if user, ok := NewPairing(dir, "111111111111111111", nil).Verify(token); !ok || user != "222222222222222222" {
		t.Fatal("Kopplung", user, ok)
	}
	access := NewAccess(dir, "111111111111111111")
	if !access.Has("222222222222222222") || access.List()[0].Name != "anna" {
		t.Fatal("Freischaltungen", access.List())
	}
	if NewSettings(dir).FollowServers() {
		t.Fatal("Einstellungen")
	}
}
