package voice

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

func TestVerschluesselungsLogOhneWerte(t *testing.T) {
	var out bytes.Buffer
	log := StepLogger(slog.New(slog.NewTextHandler(&out, &slog.HandlerOptions{Level: slog.LevelInfo})))
	log = log.With("angehaengt", "GEHEIM-1").WithGroup("g")
	log.Debug("sender key material derived", "base_secret_prefix", "GEHEIM-2", slog.Group("x", "y", "GEHEIM-3"))
	if got := out.String(); !strings.Contains(got, "dave-Schritt: sender key material derived") || strings.Contains(got, "GEHEIM") {
		t.Fatal(got)
	}
	out.Reset()
	log.Warn("commit not confirmed", "transition_id", 7)
	if !strings.Contains(out.String(), "transition_id=7") {
		t.Fatal("Warnungen brauchen ihre Angaben: ", out.String())
	}
}
