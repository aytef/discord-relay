package voice

import (
	"context"
	"errors"
	"sync"
)

// Es gibt nur EINE Sprachverbindung, aber mehrere Benutzer. Der Arbiter weiß, wem der Bot gerade gehört: Während jemand
// sendet, werden andere abgewiesen; nur der Verwalter darf übernehmen. Sendet niemand, bekommt ihn der Nächste.

// ErrBusy: der Bot ist gerade vergeben.
var ErrBusy = errors.New("Der Bot wird gerade von jemand anderem benutzt.")

var errNotInVoice = errors.New("Du bist in keinem Sprachkanal: tritt einem bei und starte dann erneut")

// Voice ist die eine Sprachverbindung (Connection; in den Tests nachgestellt).
type Voice interface {
	Join(ctx context.Context, channel Channel) error
	Start(ctx context.Context, channel Channel) error
	Follow(ctx context.Context, channel Channel) error
	Push(packet []byte)
	Stop()
	Leave()
	Busy() bool
	Status() Status
}

// Arbiter vergibt die Verbindung.
type Arbiter struct {
	voice     Voice
	channelOf func(user string) (Channel, bool)
	isOwner   func(user string) bool
	// onTaken: dieser Benutzer hat den Bot verloren, während er ihn benutzt hat
	onTaken func(user string)

	turn sync.Mutex // Übernahmen nacheinander: zwei gleichzeitige Starts dürfen sich nicht überkreuzen

	mu       sync.Mutex
	holder   string
	starting bool
}

// NewArbiter; onTaken darf nil sein.
func NewArbiter(v Voice, channelOf func(string) (Channel, bool), isOwner func(string) bool, onTaken func(string)) *Arbiter {
	if onTaken == nil {
		onTaken = func(string) {}
	}
	return &Arbiter{voice: v, channelOf: channelOf, isOwner: isOwner, onTaken: onTaken}
}

func (a *Arbiter) inUseLocked() bool { return a.starting || a.voice.Busy() }
func (a *Arbiter) blockedLocked(user string) bool {
	return a.holder != "" && a.holder != user && a.inUseLocked() && !a.isOwner(user)
}

// take sichert den Bot für user; turn muss gehalten werden. Erst prüfen, dann verdrängen: ohne eigenen Sprachkanal wird
// niemand gestört.
func (a *Arbiter) take(user string, starting bool) (Channel, error) {
	a.mu.Lock()
	blocked := a.blockedLocked(user)
	a.mu.Unlock()
	if blocked {
		return Channel{}, ErrBusy
	}
	channel, ok := a.channelOf(user)
	if !ok {
		return Channel{}, errNotInVoice
	}
	a.mu.Lock()
	if a.blockedLocked(user) {
		a.mu.Unlock()
		return Channel{}, ErrBusy
	}
	previous, was := "", false
	if a.holder != "" && a.holder != user {
		previous, was = a.holder, a.voice.Busy()
		a.voice.Stop()
	}
	a.holder = user
	a.starting = starting
	a.mu.Unlock()
	if was {
		a.onTaken(previous)
	}
	return channel, nil
}

// Start sichert den Bot, tritt bei und beginnt die Wiedergabe.
func (a *Arbiter) Start(ctx context.Context, user string) error {
	a.turn.Lock()
	defer a.turn.Unlock()
	channel, err := a.take(user, true)
	if err != nil {
		return err
	}
	err = a.voice.Start(ctx, channel)
	a.mu.Lock()
	a.starting = false
	holder := a.holder
	a.mu.Unlock()
	if holder != user {
		// während des Beitretens entzogen (Freischaltung weg oder /leave): nichts darf ohne Besitzer weiterlaufen
		if holder == "" {
			a.voice.Leave()
		}
		return ErrBusy
	}
	return err
}

// Join sichert den Bot und tritt bei.
func (a *Arbiter) Join(ctx context.Context, user string) (Channel, error) {
	a.turn.Lock()
	defer a.turn.Unlock()
	channel, err := a.take(user, false)
	if err != nil {
		return Channel{}, err
	}
	return channel, a.voice.Join(ctx, channel)
}

func (a *Arbiter) holds(user string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.holder == user
}

// Push, Stop wirken nur für den, dem der Bot gehört.
func (a *Arbiter) Push(user string, packet []byte) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.holder == user {
		a.voice.Push(packet)
	}
}

// Stop beendet die Wiedergabe.
func (a *Arbiter) Stop(user string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.holder == user {
		a.voice.Stop()
	}
}

// Leave: den Kanal verlassen darf, wem der Bot gehört, dazu der Verwalter; ist er frei, auch jeder andere.
func (a *Arbiter) Leave(user string) error {
	a.mu.Lock()
	if a.blockedLocked(user) || (a.holder != "" && a.holder != user && !a.isOwner(user)) {
		a.mu.Unlock()
		return ErrBusy
	}
	previous, was := a.holder, a.inUseLocked()
	a.holder = ""
	a.mu.Unlock()
	a.voice.Leave()
	if previous != "" && previous != user && was {
		a.onTaken(previous)
	}
	return nil
}

// Release: Berechtigung entzogen, sofort raus, falls ihm der Bot gehört.
func (a *Arbiter) Release(user string) {
	a.mu.Lock()
	if a.holder != user {
		a.mu.Unlock()
		return
	}
	a.holder = ""
	a.mu.Unlock()
	a.voice.Leave()
}

// Follow: der Bot folgt nur dem, dem er gerade gehört.
func (a *Arbiter) Follow(ctx context.Context, user string, channel Channel) error {
	if !a.holds(user) {
		return nil
	}
	return a.voice.Follow(ctx, channel)
}

// Status zeigt Kanal und Messwerte nur dem, dem der Bot gehört.
func (a *Arbiter) Status(user string) Status {
	if !a.holds(user) {
		return Status{}
	}
	return a.voice.Status()
}

// Sending: sendet dieser Benutzer gerade?
func (a *Arbiter) Sending(user string) bool { return a.holds(user) && a.voice.Busy() }

// Occupant: wer den Bot gerade belegt (sendet oder tritt dafür bei); leer heißt frei.
func (a *Arbiter) Occupant() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	if !a.inUseLocked() {
		return ""
	}
	return a.holder
}

// BusyBy: wer sonst sendet gerade?
func (a *Arbiter) BusyBy(user string) string {
	if o := a.Occupant(); o != user {
		return o
	}
	return ""
}
