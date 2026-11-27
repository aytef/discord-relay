package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func base(extra ...string) map[string]string {
	env := map[string]string{"ENV_FILE": "/nicht/da", "DISCORD_TOKEN": "x", "DISCORD_OWNER_ID": "123456789012345679"}
	for i := 0; i+1 < len(extra); i += 2 {
		env[extra[i]] = extra[i+1]
	}
	return env
}

func TestStandardIstNurLokalUndFehlerSindVerstaendlich(t *testing.T) {
	c, err := Load(base())
	if err != nil || c.Host != "127.0.0.1" || c.Port != 8790 || c.Local {
		t.Fatal(c, err)
	}
	for name, value := range map[string]string{"DISCORD_TOKEN": "", "DISCORD_OWNER_ID": "ich", "PORT": "abc"} {
		if _, err := Load(base(name, value)); err == nil || !strings.Contains(err.Error(), name) {
			t.Fatal(name, err)
		}
	}
}

func TestLokalerModus(t *testing.T) {
	c, err := Load(base("RELAY_LOCAL", "1", "DATA_DIR", "/tmp/d", "HOST", "0.0.0.0", "PORT", "80", "PUBLIC_URL", "wss://x.example/relay"))
	if err != nil || !c.Local || c.Host != "127.0.0.1" || c.Port != 0 || c.DataDir != "/tmp/d" || c.PublicURL != "" {
		t.Fatal(c, err)
	}
	if _, err := Load(base("RELAY_LOCAL", "1")); err == nil || !strings.Contains(err.Error(), "DATA_DIR") {
		t.Fatal(err)
	}
}

func TestEnvDateiErgaenztNurFehlendesUndGiltLokalNicht(t *testing.T) {
	file := filepath.Join(t.TempDir(), ".env")
	os.WriteFile(file, []byte("# Kommentar\r\nDISCORD_TOKEN=\"aus-datei\"\nPUBLIC_URL=wss://a/relay\nHOST=\n"), 0o600)
	c, err := Load(map[string]string{"ENV_FILE": file, "DISCORD_OWNER_ID": "123456789012345679"})
	if err != nil || c.Token != "aus-datei" || c.PublicURL != "wss://a/relay" || c.Host != "127.0.0.1" {
		t.Fatal(c, err)
	}
	if c, _ = Load(map[string]string{"ENV_FILE": file, "DISCORD_TOKEN": "umgebung", "DISCORD_OWNER_ID": "123456789012345679"}); c.Token != "umgebung" {
		t.Fatal("Datei überschreibt Umgebung")
	}
	if _, err := Load(map[string]string{"ENV_FILE": file, "RELAY_LOCAL": "1", "DATA_DIR": "d", "DISCORD_OWNER_ID": "123456789012345679"}); err == nil {
		t.Fatal("lokal darf keine .env lesen")
	}
}
