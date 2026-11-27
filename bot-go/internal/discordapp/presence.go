package discordapp

import (
	"sync"
	"time"

	"github.com/disgoorg/disgo/discord"
)

// Discord verwirft nach einer neuen Anmeldung den Status: deshalb gelegentlich auch ohne Änderung neu setzen.
const presenceRefresh = 10 * time.Minute

// PresenceFor: die Statusanzeige des Bots, grün „Frei“ oder rot „Besetzt: Name“. Leerer Name heißt frei. Sie ist für alle
// auf den Servern des Bots sichtbar.
func PresenceFor(name string) (discord.OnlineStatus, string) {
	if name == "" {
		return discord.OnlineStatusOnline, "Frei"
	}
	return discord.OnlineStatusDND, truncate("Besetzt: "+name, 128)
}

// Presence hält die Anzeige aktuell. Update regelmäßig aufrufen; gesendet wird nur bei einem Wechsel (Discord begrenzt,
// wie oft das geht).
type Presence struct {
	Occupant func() string
	NameOf   func(user string) (string, error)
	Apply    func(status discord.OnlineStatus, text string) error
	Now      func() time.Time

	running sync.Mutex
	mu      sync.Mutex
	shown   bool
	user    string
	at      time.Time
}

// Reset: nach neuer Anmeldung beim nächsten Aufruf auf jeden Fall setzen.
func (p *Presence) Reset() {
	p.mu.Lock()
	p.shown = false
	p.mu.Unlock()
}

// Update setzt die Anzeige, falls nötig.
func (p *Presence) Update() error {
	if !p.running.TryLock() {
		return nil
	}
	defer p.running.Unlock()
	now := time.Now
	if p.Now != nil {
		now = p.Now
	}
	user := p.Occupant()
	p.mu.Lock()
	fresh := p.shown && p.user == user && now().Sub(p.at) < presenceRefresh
	p.mu.Unlock()
	if fresh {
		return nil
	}
	name := ""
	if user != "" {
		var err error
		if name, err = p.NameOf(user); err != nil || name == "" {
			name = "jemand"
		}
	}
	if p.Occupant() != user {
		return nil // während der Namensabfrage gewechselt: der nächste Aufruf nimmt den neuen
	}
	if err := p.Apply(PresenceFor(name)); err != nil {
		return err
	}
	p.mu.Lock()
	p.shown, p.user, p.at = true, user, now()
	p.mu.Unlock()
	return nil
}
