package relay

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"discord-relay/bot-go/internal/store"
	"discord-relay/bot-go/internal/voice"
)

type fakeSink struct {
	mu      sync.Mutex
	log     []string
	users   []string
	packets [][]byte
	gate    chan struct{}
	fail    string
}

func (s *fakeSink) note(what, user string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.log = append(s.log, what)
	s.users = append(s.users, what+":"+user)
}
func (s *fakeSink) Start(_ context.Context, u string) error {
	s.mu.Lock()
	gate, fail := s.gate, s.fail
	s.mu.Unlock()
	if gate != nil {
		<-gate
	}
	if fail != "" {
		return errors.New(fail)
	}
	s.note("start", u)
	return nil
}
func (s *fakeSink) Push(u string, p []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.packets = append(s.packets, bytes.Clone(p))
	s.users = append(s.users, "push:"+u)
}
func (s *fakeSink) Stop(u string)        { s.note("stop", u) }
func (s *fakeSink) Leave(u string) error { s.note("leave", u); return nil }
func (s *fakeSink) Status(u string) voice.Status {
	name := "Kanal-" + u
	return voice.Status{Channel: &name}
}
func (s *fakeSink) joined() string { s.mu.Lock(); defer s.mu.Unlock(); return strings.Join(s.log, " ") }
func (s *fakeSink) lastUser() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.users[len(s.users)-1]
}
func (s *fakeSink) count() int { s.mu.Lock(); defer s.mu.Unlock(); return len(s.packets) }

type rig struct {
	t       *testing.T
	server  *Server
	sink    *fakeSink
	pairing *store.Pairing
}

func newRig(t *testing.T, change func(*Options)) *rig {
	r := &rig{t: t, sink: &fakeSink{}, pairing: store.NewPairing(t.TempDir(), "chef", nil)}
	o := Options{Pairing: r.pairing, Sink: r.sink, Address: "127.0.0.1:0", StatusEvery: time.Minute}
	if change != nil {
		change(&o)
	}
	server, err := New(o)
	if err != nil {
		t.Fatal(err)
	}
	r.server = server
	t.Cleanup(server.Close)
	return r
}

type app struct {
	ws     *websocket.Conn
	mu     sync.Mutex
	inbox  []map[string]any
	closed int
}

func pause(ms int) { time.Sleep(time.Duration(ms) * time.Millisecond) }

func (r *rig) dial(header http.Header) (*websocket.Conn, error) {
	ws, _, err := websocket.DefaultDialer.Dial("ws://"+r.server.Address()+"/relay", header)
	return ws, err
}
func (r *rig) connect(first any) *app {
	r.t.Helper()
	ws, err := r.dial(nil)
	if err != nil {
		r.t.Fatal(err)
	}
	a := &app{ws: ws}
	r.t.Cleanup(func() { ws.Close() })
	go func() {
		for {
			_, data, err := ws.ReadMessage()
			if err != nil {
				var closed *websocket.CloseError
				a.mu.Lock()
				if errors.As(err, &closed) {
					a.closed = closed.Code
				} else {
					a.closed = -1
				}
				a.mu.Unlock()
				return
			}
			var m map[string]any
			json.Unmarshal(data, &m)
			a.mu.Lock()
			a.inbox = append(a.inbox, m)
			a.mu.Unlock()
		}
	}()
	if first != nil {
		ws.WriteJSON(first)
	}
	pause(80)
	return a
}
func (a *app) say(m any)       { a.ws.WriteJSON(m); pause(80) }
func (a *app) audio(p ...byte) { a.ws.WriteMessage(websocket.BinaryMessage, p) }
func (a *app) code() int       { a.mu.Lock(); defer a.mu.Unlock(); return a.closed }
func (a *app) msg(i int) map[string]any {
	a.mu.Lock()
	defer a.mu.Unlock()
	if i < 0 {
		i += len(a.inbox)
	}
	return a.inbox[i]
}
func (a *app) types() []string {
	a.mu.Lock()
	defer a.mu.Unlock()
	var t []string
	for _, m := range a.inbox {
		t = append(t, m["type"].(string))
	}
	return t
}

type m = map[string]any

func hello(token string) m   { return m{"type": "hello", "version": 1, "token": token} }
func pairWith(code string) m { return m{"type": "pair", "version": 1, "code": code} }
func command(name string) m  { return m{"type": name} }
func (r *rig) token(user string) string {
	_, token, _, _ := r.pairing.Redeem(r.pairing.CreateCode(user))
	return token
}

func TestKoppelnStartenPaketeUnveraendertStoppen(t *testing.T) {
	r := newRig(t, nil)
	a := r.connect(pairWith(r.pairing.CreateCode("chef")))
	if !slices.Equal(a.types(), []string{"paired", "ready"}) {
		t.Fatal(a.types())
	}
	// genau die Felder, die die App erwartet
	ready := a.msg(1)
	for _, field := range []string{"streaming", "channel", "buffered", "dropped", "underruns"} {
		if _, ok := ready[field]; !ok {
			t.Fatal("Feld fehlt: ", field)
		}
	}
	a.audio(9, 9)
	pause(40)
	if r.sink.count() != 0 {
		t.Fatal("vor „start“ angenommen")
	}
	a.say(command("start"))
	a.audio(1, 2, 3)
	a.audio(4)
	pause(80)
	r.sink.mu.Lock()
	ok := len(r.sink.packets) == 2 && bytes.Equal(r.sink.packets[0], []byte{1, 2, 3}) && bytes.Equal(r.sink.packets[1], []byte{4})
	r.sink.mu.Unlock()
	if !ok || a.msg(-1)["streaming"] != true {
		t.Fatal("Pakete")
	}
	a.say(command("stop"))
	if r.sink.joined() != "start stop" {
		t.Fatal(r.sink.joined())
	}
	again := r.connect(hello(a.msg(0)["token"].(string)))
	if again.msg(0)["type"] != "ready" {
		t.Fatal(again.types())
	}
}

func TestOhneGueltigenSchluesselGehtNichts(t *testing.T) {
	r := newRig(t, func(o *Options) { o.AuthTimeout = 150 * time.Millisecond })
	r.token("chef")
	for _, c := range []struct {
		first m
		code  int
	}{{hello("falsch"), CloseUnauthorized}, {pairWith("AAAA-AAAA"), CloseUnauthorized}, {m{"type": "start", "version": 1}, CloseUnauthorized}, {m{"type": "hello", "version": 99, "token": "x"}, CloseProtocol}, {m{"type": "hello", "version": "1"}, CloseProtocol}} {
		if got := r.connect(c.first).code(); got != c.code {
			t.Fatal(c.first, got)
		}
	}
	binary := r.connect(nil)
	binary.audio(1)
	pause(300)
	if binary.code() != CloseTimeout || r.sink.count() != 0 || r.sink.joined() != "" {
		t.Fatal(binary.code(), r.sink.joined())
	}
}

func TestBrowserFremdePfadeZuVieleUnangemeldeteUndHealth(t *testing.T) {
	r := newRig(t, nil)
	if _, err := r.dial(http.Header{"Origin": {"https://evil.example"}}); err == nil {
		t.Fatal("Origin angenommen")
	}
	get := func(path string) int {
		res, err := http.Get("http://" + r.server.Address() + path)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	if get("/health") != 200 || get("/relay") != 404 || get("/anderes") != 404 {
		t.Fatal("Pfade")
	}
	var waiting []*app
	for range 5 {
		waiting = append(waiting, r.connect(nil))
	}
	if _, err := r.dial(nil); err == nil {
		t.Fatal("sechste angenommen")
	}
	waiting[0].ws.Close()
	pause(80)
	if next := r.connect(hello(r.token("chef"))); next.msg(0)["type"] != "ready" {
		t.Fatal(next.types())
	}
}

func TestDasNeuereGeraetGewinntAbbruchStopptUnpairTrennt(t *testing.T) {
	r := newRig(t, nil)
	token := r.token("chef")
	first := r.connect(hello(token))
	first.say(command("start"))
	second := r.connect(hello(token))
	if first.code() != CloseReplaced || r.sink.joined() != "start stop" {
		t.Fatal(first.code(), r.sink.joined())
	}
	second.say(command("start"))
	second.ws.NetConn().Close() // Abbruch ohne Abschied
	pause(150)
	if r.sink.joined() != "start stop start stop" {
		t.Fatal(r.sink.joined())
	}
	third := r.connect(hello(token))
	third.say(command("start"))
	r.server.Disconnect("chef")
	pause(120)
	if third.code() != CloseUnauthorized || !strings.HasSuffix(r.sink.joined(), "start stop") {
		t.Fatal(third.code(), r.sink.joined())
	}
}

func TestStopUeberholtStartNichtUndBeitrittsfehlerKommenAn(t *testing.T) {
	r := newRig(t, nil)
	a := r.connect(hello(r.token("chef")))
	gate := make(chan struct{})
	r.sink.mu.Lock()
	r.sink.gate = gate
	r.sink.mu.Unlock()
	a.ws.WriteJSON(command("start"))
	a.ws.WriteJSON(command("stop"))
	pause(80)
	close(gate)
	pause(100)
	if r.sink.joined() != "start stop" {
		t.Fatal(r.sink.joined())
	}
	r.sink.mu.Lock()
	r.sink.gate, r.sink.fail = nil, "Du bist in keinem Sprachkanal"
	r.sink.mu.Unlock()
	a.say(command("start"))
	if last := a.msg(-1); last["type"] != "error" || last["message"] != "Du bist in keinem Sprachkanal" || a.code() != 0 {
		t.Fatal(last, a.code())
	}
}

func TestAbbruchWaehrendDesBeitretensLaesstNichtsLaufen(t *testing.T) {
	r := newRig(t, nil)
	a := r.connect(hello(r.token("chef")))
	gate := make(chan struct{})
	r.sink.mu.Lock()
	r.sink.gate = gate
	r.sink.mu.Unlock()
	a.ws.WriteJSON(command("start"))
	pause(60)
	a.ws.Close()
	pause(80)
	close(gate)
	pause(100)
	if r.sink.joined() != "start stop" {
		t.Fatal(r.sink.joined())
	}
}

func TestFlutUndUebergroesseWerdenBegrenzt(t *testing.T) {
	r := newRig(t, nil)
	a := r.connect(hello(r.token("chef")))
	a.say(command("start"))
	for range 1000 {
		a.audio(1)
	}
	pause(200)
	if n := r.sink.count(); n > 300 || n == 0 {
		t.Fatal("angenommen: ", n)
	}
	a.ws.WriteMessage(websocket.BinaryMessage, make([]byte, MaxFrame+1))
	pause(150)
	if a.code() != websocket.CloseMessageTooBig || !strings.HasSuffix(r.sink.joined(), "stop") {
		t.Fatal(a.code(), r.sink.joined())
	}
}

func TestStummeVerbindungenWerdenAbgeraeumt(t *testing.T) {
	r := newRig(t, func(o *Options) { o.PingEvery = 60 * time.Millisecond })
	ws, err := r.dial(nil) // liest nie, beantwortet also keinen Ping
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	ws.WriteJSON(hello(r.token("chef")))
	pause(40)
	ws.WriteJSON(command("start"))
	pause(300)
	if r.server.Connected("chef") || r.sink.joined() != "start stop" {
		t.Fatal(r.sink.joined())
	}
}

func TestMeldetDasKoppelnGenauEinmalUndEinFehlerDortStoertNicht(t *testing.T) {
	var mu sync.Mutex
	var paired []string
	r := newRig(t, func(o *Options) {
		o.OnPaired = func(u string) { mu.Lock(); paired = append(paired, u); mu.Unlock(); panic("DM gesperrt") }
	})
	r.connect(pairWith("FALSCH00"))
	if r.server.Connected("chef") {
		t.Fatal("verbunden")
	}
	a := r.connect(pairWith(r.pairing.CreateCode("chef")))
	r.connect(hello(a.msg(0)["token"].(string)))
	mu.Lock()
	defer mu.Unlock()
	if !slices.Equal(paired, []string{"chef"}) || !r.server.Connected("chef") {
		t.Fatal(paired)
	}
	r.server.Disconnect("chef")
	if r.server.Connected("chef") {
		t.Fatal("noch verbunden")
	}
}

func TestMehrereBenutzerGleichzeitig(t *testing.T) {
	r := newRig(t, nil)
	chef := r.connect(hello(r.token("chef")))
	gast := r.connect(hello(r.token("gast")))
	if chef.code() != 0 || gast.code() != 0 || gast.msg(-1)["channel"] != "Kanal-gast" {
		t.Fatal("verdrängen sich")
	}
	gast.say(command("start"))
	chef.audio(1)
	gast.audio(2)
	pause(80)
	r.sink.mu.Lock()
	ok := len(r.sink.packets) == 1 && r.sink.packets[0][0] == 2 && !slices.Contains(r.sink.users, "push:chef")
	r.sink.mu.Unlock()
	if !ok {
		t.Fatal("wer nicht „start“ gesagt hat, wird gehört")
	}
	r.server.Disconnect("gast")
	pause(80)
	if gast.code() != CloseUnauthorized || chef.code() != 0 || r.sink.lastUser() != "stop:gast" {
		t.Fatal(gast.code(), chef.code(), r.sink.lastUser())
	}
}

func TestUebernommenErstSpieltNichtMehrDannDieMeldung(t *testing.T) {
	r := newRig(t, nil)
	gast := r.connect(hello(r.token("gast")))
	r.server.Taken("gast")
	pause(40)
	if gast.msg(-1)["type"] != "ready" {
		t.Fatal("ohne Senden gemeldet")
	}
	gast.say(command("start"))
	r.server.Taken("gast")
	pause(80)
	if gast.msg(-2)["type"] != "status" || gast.msg(-2)["streaming"] != false || gast.msg(-1)["code"] != "taken" {
		t.Fatal(gast.msg(-2), gast.msg(-1))
	}
	gast.audio(5)
	pause(40)
	if r.sink.count() != 0 {
		t.Fatal("nimmt weiter an")
	}
}

func TestOhneBerechtigungWederAlterSchluesselNochOffenerCode(t *testing.T) {
	var mu sync.Mutex
	allowed := true
	r := newRig(t, func(o *Options) {
		o.Allowed = func(u string) bool { mu.Lock(); defer mu.Unlock(); return u == "chef" || allowed }
	})
	token, code := r.token("gast"), r.pairing.CreateCode("gast")
	if r.connect(hello(token)).code() != 0 {
		t.Fatal("erlaubt abgewiesen")
	}
	mu.Lock()
	allowed = false
	mu.Unlock()
	if r.connect(hello(token)).code() != CloseUnauthorized || r.connect(pairWith(code)).code() != CloseUnauthorized {
		t.Fatal("ohne Berechtigung angenommen")
	}
}
