// Package store hält die Dateien des Bots. Format und Dateinamen sind seit der früheren Bun-Fassung unverändert, damit bestehende
// Kopplungen, Freischaltungen und Einstellungen erhalten bleiben.
package store

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// readJSON meldet false, wenn es die Datei noch nicht gibt oder sie unlesbar ist.
func readJSON(file string, into any) bool {
	data, err := os.ReadFile(file)
	return err == nil && json.Unmarshal(data, into) == nil
}

// writeJSON schreibt erst daneben und benennt dann um: so gibt es nie eine halbe Datei. Nur für den Besitzer lesbar.
func writeJSON(file string, value any) error {
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return err
	}
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	next := file + ".new"
	if err := os.WriteFile(next, data, 0o600); err != nil {
		return err
	}
	if err := os.Chmod(next, 0o600); err != nil {
		return err
	}
	return os.Rename(next, file)
}
