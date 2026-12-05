// Package relay ist der WebSocket zur Companion-App. Protokoll: siehe README, Abschnitt „Protocol“.
package relay

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"discord-relay/bot/internal/i18n"
	"discord-relay/bot/internal/voice"
)

const (
	protocolVersion = 1
	// MaxFrame in Bytes; ein Opus-Paket von 20 ms ist deutlich kleiner.
	MaxFrame            = 4000
	maxPacketsPerSecond = 150 // 50 sind normal; Reserve für Schübe nach Netzhängern
	authTimeout         = 5 * time.Second
	maxUnauthenticated  = 5
	writeTimeout        = 5 * time.Second
	closeGrace          = time.Second
)

// Schließcodes.
const (
	CloseProtocol     = 4000
	CloseUnauthorized = 4001
	CloseReplaced     = 4002
	CloseTimeout      = 4003
)

// Sink ist, wohin der Ton geht, je Benutzer. Das Relay kennt nur das, damit es sich ohne Discord testen lässt.
type Sink interface {
	// Start tritt bei (falls nötig) und beginnt die Wiedergabe. Der Fehler nennt verständlich den Grund.
	Start(ctx context.Context, user string) error
	Push(user string, packet []byte)
	Stop(user string)
	Leave(user string) error
	Status(user string) voice.Status
}

// Pairing prüft Codes und Schlüssel.
type Pairing interface {
	Redeem(code string) (user, token string, ok bool, err error)
	Verify(token string) (user string, ok bool)
}

// Options für New. Nur Pairing und Sink sind Pflicht.
type Options struct {
	Pairing Pairing
	Sink    Sink
	Address string // z. B. "127.0.0.1:0"
	// Allowed: darf dieser Benutzer den Bot (noch) benutzen?
	Allowed func(user string) bool
	// OnPaired: eine App hat gerade ihren Kopplungscode eingelöst.
	OnPaired                            func(user string)
	StatusEvery, AuthTimeout, PingEvery time.Duration
	Log                                 *slog.Logger
}

// Server ist das laufende Relay.
type Server struct {
	o        Options
	Port     int
	http     *http.Server
	ctx      context.Context
	cancel   context.CancelFunc
	upgrader websocket.Upgrader

	mu      sync.Mutex
	active  map[string]*client // je Benutzer höchstens eine angemeldete Verbindung
	pending int                // Verbindungen ohne Anmeldung
}

type client struct {
	ws      *websocket.Conn
	writeMu sync.Mutex
	// geschützt durch Server.mu
	user                         string    // gesetzt, sobald angemeldet
	lang                         i18n.Lang // the app's language for texts that go to the user
	streaming, gone, alive, dead bool
	// nur der Lese-Thread
	windowStart time.Time
	inWindow    int
	commands    chan string // Befehle nacheinander
	done        chan struct{}
}

// New öffnet den Port und beginnt zu bedienen.
func New(o Options) (*Server, error) {
	if o.Allowed == nil {
		o.Allowed = func(string) bool { return true }
	}
	if o.OnPaired == nil {
		o.OnPaired = func(string) {}
	}
	if o.Log == nil {
		o.Log = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	defaults := []struct {
		value *time.Duration
		to    time.Duration
	}{{&o.StatusEvery, 2 * time.Second}, {&o.AuthTimeout, authTimeout}, {&o.PingEvery, 15 * time.Second}}
	for _, d := range defaults {
		if *d.value == 0 {
			*d.value = d.to
		}
	}
	listener, err := net.Listen("tcp", o.Address)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	s := &Server{o: o, Port: listener.Addr().(*net.TCPAddr).Port, ctx: ctx, cancel: cancel, active: map[string]*client{},
		upgrader: websocket.Upgrader{HandshakeTimeout: writeTimeout, CheckOrigin: func(*http.Request) bool { return true }}}
	s.http = &http.Server{Handler: http.HandlerFunc(s.serve), ReadHeaderTimeout: 10 * time.Second, MaxHeaderBytes: 8 << 10}
	go func() {
		if err := s.http.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			o.Log.Error("Relay", slog.Any("err", err))
		}
	}()
	go s.tick()
	return s, nil
}

// Address liefert host:port zum Verbinden auf diesem Rechner.
func (s *Server) Address() string { return net.JoinHostPort("127.0.0.1", strconv.Itoa(s.Port)) }

func (s *Server) serve(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet && r.URL.Path == "/health" {
		io.WriteString(w, "ok\n")
		return
	}
	// Browser schicken immer einen Origin; die App ist kein Browser-Kontext und sendet keinen
	_, origin := r.Header["Origin"]
	if r.URL.Path != "/relay" || origin || !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	s.mu.Lock()
	if s.pending >= maxUnauthenticated {
		s.mu.Unlock()
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	s.pending++
	s.mu.Unlock()
	ws, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		s.mu.Lock()
		s.pending--
		s.mu.Unlock()
		return
	}
	c := &client{ws: ws, alive: true, commands: make(chan string, 32), done: make(chan struct{})}
	s.run(c)
}

func (c *client) send(message any) {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	c.ws.SetWriteDeadline(time.Now().Add(writeTimeout))
	if err := c.ws.WriteJSON(message); err != nil {
		c.ws.Close()
	}
}

type errorMessage struct {
	Type    string `json:"type"`
	Code    string `json:"code"`
	Message string `json:"message,omitempty"`
}

// deny nennt den Grund und schließt. Der Gegenseite bleibt kurz Zeit, beides zu empfangen.
func (s *Server) deny(c *client, code int, reason string) {
	s.mu.Lock()
	already := c.dead
	c.dead = true
	s.mu.Unlock()
	if already {
		return
	}
	c.send(errorMessage{Type: "error", Code: reason})
	c.writeMu.Lock()
	c.ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(writeTimeout))
	c.writeMu.Unlock()
	time.AfterFunc(closeGrace, func() { c.ws.Close() })
}

type statusMessage struct {
	Type      string `json:"type"`
	Streaming bool   `json:"streaming"`
	voice.Status
}

func (s *Server) status(c *client, kind string) statusMessage {
	s.mu.Lock()
	user, streaming := c.user, c.streaming
	s.mu.Unlock()
	return statusMessage{kind, streaming, s.o.Sink.Status(user)}
}

func (s *Server) currentLocked(c *client) bool { return c.user != "" && s.active[c.user] == c }

func (s *Server) stopStream(c *client) {
	s.mu.Lock()
	was, user := c.streaming, c.user
	c.streaming = false
	s.mu.Unlock()
	if was {
		s.o.Sink.Stop(user)
	}
}

// release: die Verbindung ist weg; genau einmal aufräumen.
func (s *Server) release(c *client) {
	s.mu.Lock()
	if c.gone {
		s.mu.Unlock()
		return
	}
	c.gone = true
	if c.user == "" {
		s.pending--
	}
	current := s.currentLocked(c)
	s.mu.Unlock()
	close(c.done)
	if current {
		s.stopStream(c)
		s.mu.Lock()
		if s.active[c.user] == c {
			delete(s.active, c.user)
		}
		s.mu.Unlock()
	}
}

type incoming struct {
	Type    string `json:"type"`
	Version int    `json:"version"`
	Code    string `json:"code"`
	Token   string `json:"token"`
	// Lang is the language of the app ("de", "en", …), optional; texts for the user come in it
	Lang string `json:"lang"`
}

func (s *Server) run(c *client) {
	defer c.ws.Close()
	defer s.release(c)
	c.ws.SetReadLimit(MaxFrame) // darüber schließt die Bibliothek mit 1009
	c.ws.SetPongHandler(func(string) error {
		s.mu.Lock()
		c.alive = true
		s.mu.Unlock()
		return nil
	})
	auth := time.AfterFunc(s.o.AuthTimeout, func() { s.deny(c, CloseTimeout, "auth_timeout") })
	defer auth.Stop()
	go s.keepAlive(c)

	authed := false
	for {
		kind, data, err := c.ws.ReadMessage()
		if err != nil {
			return
		}
		s.mu.Lock()
		dead := c.dead
		listening := authed && c.streaming && s.currentLocked(c)
		current := s.currentLocked(c)
		s.mu.Unlock()
		if dead {
			continue // nur noch auf das Ende warten
		}
		if kind == websocket.BinaryMessage {
			if !listening || len(data) == 0 {
				continue
			}
			if now := time.Now(); now.Sub(c.windowStart) >= time.Second {
				c.windowStart, c.inWindow = now, 0
			}
			if c.inWindow++; c.inWindow <= maxPacketsPerSecond {
				s.o.Sink.Push(c.user, data)
			}
			continue
		}
		var message incoming
		if json.Unmarshal(data, &message) != nil {
			// gültiges JSON mit falschen Typen ist derselbe Protokollfehler
			s.deny(c, CloseProtocol, "bad_message")
			continue
		}
		if !authed {
			if s.authenticate(c, message) {
				authed = true
				auth.Stop()
				go s.work(c)
			}
			continue
		}
		if !current {
			continue
		}
		select {
		case c.commands <- message.Type:
		default:
			s.deny(c, CloseProtocol, "too_many_commands")
		}
	}
}

func (s *Server) keepAlive(c *client) {
	// hinter einem Proxy bleiben tote Verbindungen sonst lange offen; zugleich hält der Ping die Leitung wach
	ticker := time.NewTicker(s.o.PingEvery)
	defer ticker.Stop()
	for {
		select {
		case <-c.done:
			return
		case <-ticker.C:
		}
		s.mu.Lock()
		alive := c.alive
		c.alive = false
		s.mu.Unlock()
		if !alive {
			s.release(c)
			c.ws.Close()
			return
		}
		c.ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeTimeout))
	}
}

func (s *Server) authenticate(c *client, m incoming) bool {
	if m.Lang != "" {
		s.mu.Lock()
		c.lang = i18n.Parse(m.Lang)
		s.mu.Unlock()
	}
	if m.Version != protocolVersion {
		s.deny(c, CloseProtocol, "version")
		return false
	}
	var user, token string
	fresh := false
	if m.Type == "pair" && m.Code != "" {
		id, secret, ok, err := s.o.Pairing.Redeem(m.Code)
		if err != nil {
			s.o.Log.Error("pairing not saved", slog.Any("err", err))
		}
		if !ok || !s.o.Allowed(id) {
			s.deny(c, CloseUnauthorized, "bad_code")
			return false
		}
		user, token, fresh = id, secret, true
		c.send(map[string]string{"type": "paired", "token": token})
	} else {
		ok := false
		if m.Type == "hello" && m.Token != "" {
			user, ok = s.o.Pairing.Verify(m.Token)
		}
		if !ok || !s.o.Allowed(user) {
			s.deny(c, CloseUnauthorized, "unauthorized")
			return false
		}
	}
	s.mu.Lock()
	if c.gone || c.dead {
		s.mu.Unlock()
		return false
	}
	c.user = user
	s.pending--
	// das neueste Gerät des Benutzers gewinnt (z. B. nach einem Netzwechsel, wenn die alte Verbindung noch halb offen ist)
	previous := s.active[user]
	s.active[user] = c
	s.mu.Unlock()
	if previous != nil {
		s.stopStream(previous)
		s.deny(previous, CloseReplaced, "replaced")
	}
	c.send(s.status(c, "ready"))
	// nur beim Einlösen eines Codes, nicht bei jedem Wiederverbinden; ein Fehler dort darf die App nicht stören
	if fresh {
		go func() {
			defer func() {
				if p := recover(); p != nil {
					s.o.Log.Error("nach dem Koppeln", slog.Any("panic", p))
				}
			}()
			s.o.OnPaired(user)
		}()
	}
	return true
}

// work führt die Befehle einer Verbindung nacheinander aus: „stop“ darf ein noch laufendes „start“ nicht überholen.
func (s *Server) work(c *client) {
	for {
		select {
		case <-c.done:
			// bereits Empfangenes wird noch abgearbeitet, damit nichts hängen bleibt
			return
		case command := <-c.commands:
			s.command(c, command)
		}
	}
}

func (s *Server) command(c *client, command string) {
	var err error
	switch command {
	case "start":
		if err = s.o.Sink.Start(s.ctx, c.user); err == nil {
			s.mu.Lock()
			current := s.currentLocked(c) && !c.gone && !c.dead
			if current {
				c.streaming = true
			}
			newer := s.active[c.user]
			newerStreams := newer != nil && newer != c && newer.streaming
			s.mu.Unlock()
			// während des Beitretens kann die Verbindung weg oder ersetzt sein; eine neuere, die schon sendet, behält den Bot
			if !current {
				if !newerStreams {
					s.o.Sink.Stop(c.user)
				}
				return
			}
		}
	case "stop":
		s.stopStream(c)
	case "leave":
		s.stopStream(c)
		err = s.o.Sink.Leave(c.user)
	default:
		c.send(errorMessage{Type: "error", Code: "unknown_command"})
		return
	}
	if err != nil {
		c.send(errorMessage{"error", "failed", s.langOf(c).Text(err)})
		return
	}
	c.send(s.status(c, "status"))
}

func (s *Server) clients() []*client {
	s.mu.Lock()
	defer s.mu.Unlock()
	all := make([]*client, 0, len(s.active))
	for _, c := range s.active {
		all = append(all, c)
	}
	return all
}

func (s *Server) tick() {
	ticker := time.NewTicker(s.o.StatusEvery)
	defer ticker.Stop()
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-ticker.C:
		}
		for _, c := range s.clients() {
			go c.send(s.status(c, "status")) // eine hängende Verbindung darf die anderen nicht aufhalten
		}
	}
}

// Connected: hat dieser Benutzer gerade eine App verbunden?
func (s *Server) Connected(user string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.active[user] != nil
}

// Disconnect meldet das Gerät eines Benutzers ab, z. B. nach /unpair.
func (s *Server) Disconnect(user string) {
	s.mu.Lock()
	c := s.active[user]
	s.mu.Unlock()
	if c == nil {
		return
	}
	s.stopStream(c)
	s.mu.Lock()
	if s.active[user] == c {
		delete(s.active, user)
	}
	s.mu.Unlock()
	s.deny(c, CloseUnauthorized, "unauthorized")
}

// Taken: jemand anderes hat den Bot übernommen; die App soll aufhören zu senden und sagen, warum.
func (s *Server) Taken(user string) {
	s.mu.Lock()
	c := s.active[user]
	// nicht am Senden (z. B. nur Testton oder noch beim Beitreten): ein laufendes „start“ meldet seinen Fehler selbst
	if c == nil || !c.streaming {
		s.mu.Unlock()
		return
	}
	c.streaming = false
	s.mu.Unlock()
	// erst der Stand, dann die Meldung: die App beendet die Aufnahme nur, wenn sie schon weiß, dass nicht mehr gespielt wird
	c.send(s.status(c, "status"))
	c.send(errorMessage{"error", "taken", s.langOf(c).T("err.taken")})
}

// langOf is the language the app asked for, the default language of the bot if it asked for none.
func (s *Server) langOf(c *client) i18n.Lang {
	s.mu.Lock()
	defer s.mu.Unlock()
	return c.lang
}

// Close beendet alle Wiedergaben und das Relay.
func (s *Server) Close() {
	all := s.clients()
	for _, c := range all {
		s.stopStream(c)
	}
	s.cancel()
	s.mu.Lock()
	s.active = map[string]*client{}
	s.mu.Unlock()
	s.http.Close()
	for _, c := range all {
		c.ws.Close() // übernommene Verbindungen schließt http.Server nicht selbst
	}
}
