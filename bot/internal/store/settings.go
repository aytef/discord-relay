package store

import (
	"path/filepath"
	"sync"
)

// Settings sind die Einstellungen, die der Verwalter in Discord umschaltet. Für alle Benutzer gleich.
type Settings struct {
	file string

	mu            sync.Mutex
	followServers bool
}

type settingsFile struct {
	FollowServers *bool `json:"followServers"`
}

// NewSettings liest die Einstellungen; ohne Datei ist das Serverfolgen an.
func NewSettings(dir string) *Settings {
	s := &Settings{file: filepath.Join(dir, "settings.json"), followServers: true}
	var saved settingsFile
	if readJSON(s.file, &saved) && saved.FollowServers != nil {
		s.followServers = *saved.FollowServers
	}
	return s
}

// FollowServers: darf der Bot seinem Benutzer von selbst auf einen anderen Server folgen?
func (s *Settings) FollowServers() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.followServers
}

// ToggleFollowServers schaltet um und speichert.
func (s *Settings) ToggleFollowServers() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := !s.followServers
	if err := writeJSON(s.file, settingsFile{&next}); err != nil {
		return err
	}
	s.followServers = next // erst nach dem Schreiben
	return nil
}
