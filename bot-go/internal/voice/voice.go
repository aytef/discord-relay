// Package voice ist alles rund um den Sprachkanal: die eine Verbindung (Connection), wem sie gehört (Arbiter), der
// Jitterpuffer und die Anbindung an die Bibliothek (disgo.go).
package voice

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/disgoorg/snowflake/v2"
)

const (
	idleLeave   = 5 * time.Minute
	joinTimeout = 20 * time.Second
	jitterAim   = 6
	jitterMax   = 25
)

// Channel ist ein Sprachkanal samt Server.
type Channel struct {
	GuildID, ID     snowflake.ID
	Name, GuildName string
	// Joinable: darf der Bot hinein?
	Joinable bool
}

// Status ist der Stand der Verbindung, so wie ihn die App sieht.
type Status struct {
	Channel   *string `json:"channel"`
	Buffered  int     `json:"buffered"`
	Dropped   int     `json:"dropped"`
	Underruns int     `json:"underruns"`
}

// Source liefert die Opus-Pakete: die Sprachbibliothek holt alle 20 ms eines ab; nil heißt gerade nichts.
type Source interface{ Frame() []byte }

// Link ist eine bestehende Sprachverbindung.
type Link interface{ Close() }

// Transport baut Sprachverbindungen auf.
type Transport interface {
	// Connect tritt bei und kehrt zurück, wenn die Verbindung steht oder der Kontext endet. lost wird aufgerufen, wenn
	// sie später von außen endet (Rauswurf).
	Connect(ctx context.Context, channel Channel, source Source, lost func()) (Link, error)
}

// live ist die laufende Wiedergabe. Sie überlebt Kanalwechsel.
type live struct {
	jitter *Jitter

	mu      sync.Mutex
	playing bool
}

// Frame: die Pakete der App gehen unverändert weiter.
func (l *live) Frame() []byte {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.playing {
		return nil
	}
	return l.jitter.Pull()
}

// set beginnt oder beendet die Wiedergabe, jeweils mit leerem Puffer.
func (l *live) set(playing bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.playing = playing
	l.jitter.Clear()
}

func (l *live) isPlaying() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.playing
}

func (l *live) push(packet []byte) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.playing {
		l.jitter.Push(packet)
	}
}

// Connection ist die Sprachverbindung des Bots; es gibt immer höchstens eine, auf welchem Server auch immer. Wem sie
// gerade gehört, entscheidet der Arbiter.
type Connection struct {
	transport     Transport
	followServers func() bool
	log           *slog.Logger
	live          *live
	idleAfter     time.Duration

	turn sync.Mutex // Beitritte nacheinander: Befehl, App-Start und Nachfolgen dürfen sich nicht ins Gehege kommen

	mu           sync.Mutex
	link         Link
	channel      *Channel
	cancel       context.CancelFunc // bricht einen laufenden Beitritt ab
	generation   int                // zählt jedes Verlassen und jeden neuen Beitritt
	idle         *time.Timer
	followTarget snowflake.ID
}

// NewConnection; followServers wird bei jedem Wechsel neu gefragt, damit das Umschalten sofort wirkt.
func NewConnection(transport Transport, followServers func() bool, log *slog.Logger) *Connection {
	if followServers == nil {
		followServers = func() bool { return true }
	}
	return &Connection{transport: transport, followServers: followServers, log: log, live: &live{jitter: NewJitter(jitterAim, jitterMax)}, idleAfter: idleLeave}
}

func (c *Connection) armIdleLocked() {
	c.stopIdleLocked()
	generation := c.generation
	c.idle = time.AfterFunc(c.idleAfter, func() {
		c.mu.Lock()
		unused := c.generation == generation && c.link != nil && !c.live.isPlaying()
		c.mu.Unlock()
		if unused {
			c.log.Info("Längere Zeit nichts abgespielt: ich verlasse den Kanal.")
			c.Leave()
		}
	})
}

func (c *Connection) stopIdleLocked() {
	if c.idle != nil {
		c.idle.Stop()
		c.idle = nil
	}
}

// Leave verlässt den Kanal und bricht einen laufenden Beitritt ab.
func (c *Connection) Leave() {
	c.mu.Lock()
	link := c.detachLocked()
	c.mu.Unlock()
	if link != nil {
		link.Close()
	}
}

func (c *Connection) detachLocked() Link {
	c.generation++
	c.stopIdleLocked()
	if c.cancel != nil {
		c.cancel()
		c.cancel = nil
	}
	link := c.link
	c.link, c.channel = nil, nil
	c.live.set(false)
	return link
}

var errGone = errors.New("Sprachverbindung kam nicht zustande (unterwegs verlassen)")

// enter wechselt in den Kanal; turn muss gehalten werden. Liefert die Generation der neuen Verbindung.
func (c *Connection) enter(ctx context.Context, channel Channel) (int, error) {
	c.mu.Lock()
	if c.link != nil && c.channel != nil && c.channel.ID == channel.ID {
		defer c.mu.Unlock()
		return c.generation, nil
	}
	if !channel.Joinable {
		c.mu.Unlock()
		return 0, fmt.Errorf("Ich darf „%s“ nicht betreten (Rechte: Verbinden)", channel.Name)
	}
	previous := c.link
	c.link = nil
	c.channel = &channel
	c.generation++
	generation := c.generation
	c.stopIdleLocked()
	ctx, cancel := context.WithTimeout(ctx, joinTimeout)
	c.cancel = cancel
	c.mu.Unlock()
	defer cancel()

	if previous != nil {
		previous.Close() // es gibt nur eine Verbindung, auf welchem Server auch immer
	}
	link, err := c.transport.Connect(ctx, channel, c.live, func() { c.lost(generation) })

	c.mu.Lock()
	if c.generation != generation { // inzwischen /leave oder entzogen
		c.mu.Unlock()
		if link != nil {
			link.Close()
		}
		return 0, errGone
	}
	c.cancel = nil
	if err != nil {
		c.detachLocked()
		c.mu.Unlock()
		return 0, fmt.Errorf("Sprachverbindung kam nicht zustande (UDP gesperrt oder Verschlüsselung gescheitert?): %w", err)
	}
	c.link = link
	if !c.live.isPlaying() {
		c.armIdleLocked()
	}
	c.mu.Unlock()
	return generation, nil
}

func (c *Connection) lost(generation int) {
	c.mu.Lock()
	current := c.generation == generation
	var link Link
	if current {
		link = c.detachLocked()
	}
	c.mu.Unlock()
	if current {
		c.log.Info("Vom Kanal getrennt.")
		if link != nil {
			link.Close()
		}
	}
}

// Join tritt bei, ohne etwas abzuspielen.
func (c *Connection) Join(ctx context.Context, channel Channel) error {
	c.turn.Lock()
	defer c.turn.Unlock()
	_, err := c.enter(ctx, channel)
	return err
}

// Start tritt bei (falls nötig) und beginnt die Wiedergabe.
func (c *Connection) Start(ctx context.Context, channel Channel) error {
	c.turn.Lock()
	defer c.turn.Unlock()
	generation, err := c.enter(ctx, channel)
	if err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.generation != generation {
		return errGone
	}
	c.stopIdleLocked()
	c.live.set(true)
	return nil
}

// Follow kommt mit, wenn der Benutzer den Kanal wechselt, aber nur, wenn der Bot gerade in einem Kanal ist.
func (c *Connection) Follow(ctx context.Context, channel Channel) error {
	c.mu.Lock()
	c.followTarget = channel.ID
	c.mu.Unlock()
	c.turn.Lock()
	defer c.turn.Unlock()
	c.mu.Lock()
	// inzwischen weitergezogen (der letzte Wechsel gewinnt) oder /leave
	skip := c.followTarget != channel.ID || c.link == nil || c.channel == nil || c.channel.ID == channel.ID
	// abschaltbar ist nur das Folgen von selbst: ein neuer Start oder /join holt den Bot weiterhin auf jeden Server
	if !skip && c.channel.GuildID != channel.GuildID && !c.followServers() {
		skip = true
	}
	c.mu.Unlock()
	if skip {
		return nil
	}
	if _, err := c.enter(ctx, channel); err != nil {
		return err
	}
	c.log.Info("Ich folge.", slog.String("kanal", channel.Name), slog.String("server", channel.GuildName))
	return nil
}

// Push reicht ein Paket der App weiter.
func (c *Connection) Push(packet []byte) { c.live.push(packet) }

// Stop beendet die Wiedergabe; der Bot bleibt noch eine Weile im Kanal.
func (c *Connection) Stop() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.live.isPlaying() {
		return
	}
	c.live.set(false)
	if c.link != nil {
		c.armIdleLocked()
	}
}

// Busy: wird gerade abgespielt?
func (c *Connection) Busy() bool { return c.live.isPlaying() }

// Status liefert Kanal und Messwerte.
func (c *Connection) Status() Status {
	c.mu.Lock()
	var name *string
	if c.channel != nil {
		n := c.channel.Name
		name = &n
	}
	c.mu.Unlock()
	size, dropped, underruns := c.live.jitter.Stats()
	return Status{name, size, dropped, underruns}
}
