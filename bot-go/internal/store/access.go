package store

import (
	"path/filepath"
	"slices"
	"sync"
)

// AllowedUser ist ein vom Verwalter freigeschalteter Benutzer.
type AllowedUser struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// MaxAllowed: so viele passen in das Auswahlmenü von Discord, mit dem man sie wieder entfernt.
const MaxAllowed = 25

// AddResult ist das Ergebnis von Access.Add.
type AddResult int

const (
	Added AddResult = iota
	Exists
	Full
)

// Access sagt, wer den Bot benutzen darf: der Verwalter immer, dazu die von ihm freigeschalteten Benutzer.
type Access struct {
	owner, file string

	mu    sync.Mutex
	users []AllowedUser
}

type allowedFile struct {
	Users []AllowedUser `json:"users"`
}

// NewAccess liest die Freischaltungen aus dem Datenordner.
func NewAccess(dir, owner string) *Access {
	a := &Access{owner: owner, file: filepath.Join(dir, "allowed.json")}
	var saved allowedFile
	if readJSON(a.file, &saved) {
		for _, u := range saved.Users {
			if u.ID != "" && u.ID != owner {
				a.users = append(a.users, u)
			}
		}
	}
	return a
}

// IsOwner: ist das der Verwalter?
func (a *Access) IsOwner(id string) bool { return id == a.owner }

// Has: darf dieser Benutzer den Bot benutzen?
func (a *Access) Has(id string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.has(id)
}

func (a *Access) has(id string) bool {
	return id == a.owner || slices.ContainsFunc(a.users, func(u AllowedUser) bool { return u.ID == id })
}

// List gibt eine Kopie der Freischaltungen zurück (ohne den Verwalter).
func (a *Access) List() []AllowedUser {
	a.mu.Lock()
	defer a.mu.Unlock()
	return slices.Clone(a.users)
}

// Add schaltet einen Benutzer frei.
func (a *Access) Add(id, name string) (AddResult, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.has(id) {
		return Exists, nil
	}
	if len(a.users) >= MaxAllowed {
		return Full, nil
	}
	return Added, a.save(append(slices.Clone(a.users), AllowedUser{id, name}))
}

// Remove meldet, ob es etwas zu entfernen gab.
func (a *Access) Remove(id string) (bool, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	rest := slices.DeleteFunc(slices.Clone(a.users), func(u AllowedUser) bool { return u.ID == id })
	if len(rest) == len(a.users) {
		return false, nil
	}
	return true, a.save(rest)
}

func (a *Access) save(users []AllowedUser) error {
	if users == nil {
		users = []AllowedUser{}
	}
	if err := writeJSON(a.file, allowedFile{users}); err != nil {
		return err
	}
	a.users = users // erst nach dem Schreiben: Speicher und Datei laufen nicht auseinander
	return nil
}
