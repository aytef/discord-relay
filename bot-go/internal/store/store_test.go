package store

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

func redeem(t *testing.T, p *Pairing, code string) (string, string) {
	t.Helper()
	user, token, ok, err := p.Redeem(code)
	if err != nil {
		t.Fatal(err)
	}
	if !ok {
		return "", ""
	}
	return user, token
}
func whose(p *Pairing, token string) string { user, _ := p.Verify(token); return user }
func mode(t *testing.T, file string) os.FileMode {
	t.Helper()
	info, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func TestKopplungCodeEinmaligBefristetUndNurHashGespeichert(t *testing.T) {
	dir := t.TempDir()
	now := time.Unix(1000, 0)
	p := NewPairing(dir, "chef", func() time.Time { return now })
	code := p.CreateCode("chef")
	if !regexp.MustCompile(`^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$`).MatchString(code) {
		t.Fatal(code)
	}
	user, token := redeem(t, p, strings.ReplaceAll(strings.ToLower(code), "-", " "))
	if user != "chef" || len(token) < 40 {
		t.Fatal(user, token)
	}
	if u, _ := redeem(t, p, code); u != "" {
		t.Fatal("Code galt zweimal")
	}
	if whose(p, token) != "chef" || whose(p, token+"x") != "" {
		t.Fatal("Prüfung")
	}
	file := filepath.Join(dir, "pairing.json")
	if data, _ := os.ReadFile(file); strings.Contains(string(data), token) || mode(t, file) != 0o600 {
		t.Fatal("Schlüssel im Klartext oder Datei zu offen")
	}
	if whose(NewPairing(dir, "chef", nil), token) != "chef" {
		t.Fatal("übersteht Neustart nicht")
	}
	late := p.CreateCode("chef")
	now = now.Add(CodeTTL + time.Millisecond)
	if u, _ := redeem(t, p, late); u != "" {
		t.Fatal("abgelaufener Code galt")
	}
	guessed := p.CreateCode("chef")
	for range maxWrong {
		redeem(t, p, "AAAA-AAAA")
	}
	if u, _ := redeem(t, p, guessed); u != "" || whose(p, token) != "chef" {
		t.Fatal("Rateversuche")
	}
	if err := p.Revoke("chef"); err != nil || whose(p, token) != "" {
		t.Fatal("abmelden")
	}
}

func TestKopplungJeBenutzerEinGeraet(t *testing.T) {
	p := NewPairing(t.TempDir(), "chef", nil)
	a, b := p.CreateCode("chef"), p.CreateCode("gast")
	gu, gast := redeem(t, p, b)
	cu, chef := redeem(t, p, a)
	if gu != "gast" || cu != "chef" || whose(p, gast) != "gast" || whose(p, chef) != "chef" {
		t.Fatal(gu, cu)
	}
	_, neu := redeem(t, p, p.CreateCode("gast"))
	if whose(p, gast) != "" || whose(p, neu) != "gast" {
		t.Fatal("neues Gerät")
	}
	p.Revoke("gast")
	if whose(p, neu) != "" || whose(p, chef) != "chef" || p.Paired("gast") || !p.Paired("chef") {
		t.Fatal("abmelden trifft andere")
	}
	open := p.CreateCode("gast")
	p.Revoke("gast")
	if u, _ := redeem(t, p, open); u != "" {
		t.Fatal("offener Code galt nach dem Abmelden")
	}
}

// Dateien, wie bot-bun sie schreibt (und die noch ältere Fassung mit einem Gerät)
func TestDateienDerBunVarianteGeltenWeiter(t *testing.T) {
	hash := func(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
	dir := t.TempDir()
	write := func(name, content string) { os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600) }
	write("pairing.json", fmt.Sprintf(`{"tokenHash":%q}`, hash("alt")))
	p := NewPairing(dir, "chef", nil)
	if whose(p, "alt") != "chef" || !p.Paired("chef") {
		t.Fatal("altes Format")
	}
	redeem(t, p, p.CreateCode("gast"))
	if whose(p, "alt") != "chef" {
		t.Fatal("altes Gerät geht beim ersten Speichern verloren")
	}
	write("pairing.json", fmt.Sprintf(`{"users":{"111":%q}}`, hash("bun")))
	write("allowed.json", `{"users":[{"id":"222","name":"anna"}]}`)
	write("settings.json", `{"followServers":false}`)
	if whose(NewPairing(dir, "111", nil), "bun") != "111" || !NewAccess(dir, "111").Has("222") || NewSettings(dir).FollowServers() {
		t.Fatal("Bun-Dateien")
	}
}

func TestFreischaltungen(t *testing.T) {
	dir := t.TempDir()
	a := NewAccess(dir, "chef")
	add := func(id string) AddResult {
		r, err := a.Add(id, id)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	if !a.Has("chef") || a.Has("gast") || add("gast") != Added || add("gast") != Exists || add("chef") != Exists {
		t.Fatal("hinzufügen")
	}
	if mode(t, filepath.Join(dir, "allowed.json")) != 0o600 {
		t.Fatal("Rechte")
	}
	again := NewAccess(dir, "chef")
	first, _ := again.Remove("gast")
	second, _ := again.Remove("gast")
	owner, _ := again.Remove("chef")
	if !first || second || owner || !again.Has("chef") || again.Has("gast") {
		t.Fatal("entfernen")
	}
	if data, _ := os.ReadFile(filepath.Join(dir, "allowed.json")); string(data) != `{"users":[]}` {
		t.Fatal(string(data)) // bot-bun erwartet eine Liste, nicht null
	}
	for i := range MaxAllowed {
		add(fmt.Sprint("u", i))
	}
	if add("zuviel") != Full {
		t.Fatal("Obergrenze")
	}
}

func TestServerfolgenAnfangsAnUndBleibt(t *testing.T) {
	dir := t.TempDir()
	s := NewSettings(dir)
	if !s.FollowServers() {
		t.Fatal("anfangs an")
	}
	for _, want := range []bool{false, true} {
		if err := s.ToggleFollowServers(); err != nil || NewSettings(dir).FollowServers() != want {
			t.Fatal(want, err)
		}
	}
}
