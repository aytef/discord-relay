// Package config liest die Einstellungen aus der Umgebung (und außerhalb des lokalen Modus aus einer .env).
package config

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// Config ist alles, was der Bot zum Start braucht.
type Config struct {
	Token, OwnerID, Host, DataDir, PublicURL string
	Port                                     int
	// Local: von der Companion-App als Beiprogramm gestartet (siehe Paket local).
	Local bool
	// Language is the default language of the bot (BOT_LANGUAGE, for example "de"); empty means English. Users see the
	// language of their own Discord client; this one is used where that is unknown, such as the presence.
	Language string
}

var envLine = regexp.MustCompile(`^\s*([A-Z_]+)\s*=\s*(.*?)\s*$`)
var snowflake = regexp.MustCompile(`^\d{15,22}$`)

// Load liest aus env (Name → Wert).
func Load(env map[string]string) (Config, error) {
	values := map[string]string{}
	for k, v := range env {
		values[k] = v
	}
	local := values["RELAY_LOCAL"] == "1"
	// lokal gibt allein die App alles vor: keine zufällig herumliegende .env
	if !local {
		files := []string{".env", filepath.Join("..", ".env")}
		if file, set := values["ENV_FILE"]; set {
			files = []string{file}
		}
		for _, file := range files {
			data, err := os.ReadFile(file)
			if err != nil {
				continue
			}
			for _, line := range strings.Split(string(data), "\n") {
				m := envLine.FindStringSubmatch(strings.TrimRight(line, "\r"))
				if m == nil || m[2] == "" {
					continue
				}
				if _, set := values[m[1]]; !set {
					values[m[1]] = unquote(m[2])
				}
			}
			break
		}
	}
	get := func(name string) string { return strings.TrimSpace(values[name]) }
	var missing error
	need := func(name string, pattern *regexp.Regexp) string {
		v := get(name)
		if missing == nil {
			if v == "" {
				missing = fmt.Errorf("%s is missing (see .env.example)", name)
			} else if pattern != nil && !pattern.MatchString(v) {
				missing = fmt.Errorf("%s does not have the expected format", name)
			}
		}
		return v
	}
	c := Config{Token: need("DISCORD_TOKEN", nil), OwnerID: need("DISCORD_OWNER_ID", snowflake), Local: local, Language: get("BOT_LANGUAGE")}
	if local {
		// niemals aus dem Netz erreichbar, egal was in der Umgebung steht; freier Port, die App erfährt ihn
		c.Host, c.DataDir = "127.0.0.1", need("DATA_DIR", nil)
	} else {
		c.Host, c.DataDir, c.PublicURL, c.Port = get("HOST"), get("DATA_DIR"), get("PUBLIC_URL"), 8790
		if c.Host == "" {
			c.Host = "127.0.0.1"
		}
		if c.DataDir == "" {
			c.DataDir = "data"
		}
		if raw := get("PORT"); raw != "" {
			port, err := strconv.Atoi(raw)
			if err != nil || port < 1 || port > 65535 {
				return Config{}, fmt.Errorf("PORT is invalid")
			}
			c.Port = port
		}
	}
	if missing != nil {
		return Config{}, missing
	}
	absolute, err := filepath.Abs(c.DataDir)
	if err != nil {
		return Config{}, err
	}
	c.DataDir = absolute
	return c, nil
}

func unquote(v string) string {
	if len(v) >= 2 && (v[0] == '"' || v[0] == '\'') && v[len(v)-1] == v[0] {
		return v[1 : len(v)-1]
	}
	return v
}

// Environment liefert die Umgebung des Prozesses als Zuordnung.
func Environment() map[string]string {
	env := map[string]string{}
	for _, pair := range os.Environ() {
		if name, value, ok := strings.Cut(pair, "="); ok {
			env[name] = value
		}
	}
	return env
}
