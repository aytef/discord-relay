package discordapp

import (
	"regexp"
	"strings"
)

// Discords Benutzerauswahl bietet in einer DM nur die DM-Teilnehmer an, deshalb tippt der Verwalter Benutzername oder ID
// ein; gesucht wird unter den Mitgliedern der Server, auf denen der Bot ist.

// Candidate ist ein gefundener Benutzer.
type Candidate struct {
	ID, Username, Name string
	Bot                bool
}

// Directory ist die Mitgliederliste eines Servers.
type Directory interface {
	// Get liefert das Mitglied mit dieser ID; false, wenn es dort keines gibt.
	Get(id string) (Candidate, bool)
	// Search liefert Mitglieder, deren Benutzer- oder Spitzname so beginnt.
	Search(query string) ([]Candidate, error)
}

const maxCandidates = 25

var (
	mention = regexp.MustCompile(`^<@!?(\d+)>$`)
	userID  = regexp.MustCompile(`^\d{15,22}$`)
)

// FindUsers: exact ist eindeutig (ID oder genauer Benutzername, der in Discord nur einmal vergeben ist). Alles andere ist
// nur ein Vorschlag: ein Spitzname kann jedem gehören, deshalb muss der Verwalter dann auswählen.
func FindUsers(input string, servers []Directory) (exact *Candidate, candidates []Candidate, err error) {
	text := strings.TrimPrefix(mention.ReplaceAllString(strings.TrimSpace(input), "$1"), "@")
	if text == "" {
		return nil, nil, nil
	}
	if userID.MatchString(text) {
		for _, server := range servers {
			if found, ok := server.Get(text); ok {
				return &found, []Candidate{found}, nil
			}
		}
		return nil, nil, nil
	}
	seen := map[string]bool{}
	var all []Candidate
	for _, server := range servers {
		found, err := server.Search(text)
		if err != nil {
			return nil, nil, err
		}
		for _, c := range found {
			if !seen[c.ID] {
				seen[c.ID] = true
				all = append(all, c)
			}
		}
	}
	for _, c := range all {
		if strings.EqualFold(c.Username, text) {
			return &c, []Candidate{c}, nil
		}
	}
	for _, c := range all {
		if !c.Bot && len(candidates) < maxCandidates {
			candidates = append(candidates, c)
		}
	}
	return nil, candidates, nil
}
