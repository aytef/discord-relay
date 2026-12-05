package voice

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeVoice struct {
	mu      sync.Mutex
	log     []string
	playing bool
	gate    chan struct{}
}

func (v *fakeVoice) note(s string) { v.mu.Lock(); v.log = append(v.log, s); v.mu.Unlock() }
func (v *fakeVoice) Join(_ context.Context, c Channel) error {
	v.note("join " + c.Name)
	return nil
}
func (v *fakeVoice) Start(_ context.Context, c Channel) error {
	if v.gate != nil {
		<-v.gate
	}
	v.mu.Lock()
	v.playing = true
	v.mu.Unlock()
	v.note("start " + c.Name)
	return nil
}
func (v *fakeVoice) Follow(_ context.Context, c Channel) error {
	v.note("follow " + c.Name)
	return nil
}
func (v *fakeVoice) Push(p []byte) { v.note(fmt.Sprint("push ", p[0])) }
func (v *fakeVoice) Stop()         { v.set(false); v.note("stop") }
func (v *fakeVoice) Leave()        { v.set(false); v.note("leave") }
func (v *fakeVoice) set(p bool)    { v.mu.Lock(); v.playing = p; v.mu.Unlock() }
func (v *fakeVoice) Busy() bool    { v.mu.Lock(); defer v.mu.Unlock(); return v.playing }
func (v *fakeVoice) Status() Status {
	name := "Lounge"
	return Status{Channel: &name, Buffered: 1}
}
func (v *fakeVoice) seen() []string { v.mu.Lock(); defer v.mu.Unlock(); return slices.Clone(v.log) }
func (v *fakeVoice) tail(n int) string {
	l := v.seen()
	return strings.Join(l[len(l)-n:], ", ")
}

type arbiterRig struct {
	*Arbiter
	voice    *fakeVoice
	channels map[string]Channel
	mu       sync.Mutex
	taken    []string
}

func newRig() *arbiterRig {
	r := &arbiterRig{voice: &fakeVoice{}, channels: map[string]Channel{"chef": {Name: "c-chef"}, "anna": {Name: "c-anna"}, "ben": {Name: "c-ben"}}}
	r.Arbiter = NewArbiter(r.voice, func(u string) (Channel, bool) { c, ok := r.channels[u]; return c, ok },
		func(u string) bool { return u == "chef" }, func(u string) { r.mu.Lock(); r.taken = append(r.taken, u); r.mu.Unlock() })
	return r
}

func TestWaehrendJemandSendetKoennenAndereNichtsStoeren(t *testing.T) {
	r := newRig()
	must(t, r.Start(ctx, "anna"))
	_, joinErr := r.Join(ctx, "ben")
	if !errors.Is(r.Start(ctx, "ben"), ErrBusy) || !errors.Is(joinErr, ErrBusy) || !errors.Is(r.Leave("ben"), ErrBusy) {
		t.Fatal("nicht abgewiesen")
	}
	r.Push("ben", frame(2))
	r.Stop("ben")
	r.Release("ben")
	r.Follow(ctx, "ben", Channel{Name: "woanders"})
	r.Push("anna", frame(1))
	if got := strings.Join(r.voice.seen(), ", "); got != "start c-anna, push 1" {
		t.Fatal(got)
	}
	if !r.Sending("anna") || r.BusyBy("ben") != "anna" || r.Status("ben").Channel != nil || *r.Status("anna").Channel != "Lounge" {
		t.Fatal("Sicht")
	}
}

func TestDerVerwalterUebernimmtUndDerVerdraengteErfaehrtEs(t *testing.T) {
	r := newRig()
	must(t, r.Start(ctx, "anna"))
	must(t, r.Start(ctx, "chef"))
	if r.voice.tail(3) != "start c-anna, stop, start c-chef" || !slices.Equal(r.taken, []string{"anna"}) {
		t.Fatal(r.voice.seen(), r.taken)
	}
}

func TestOhneEigenenSprachkanalVerdraengtAuchDerVerwalterNiemanden(t *testing.T) {
	r := newRig()
	must(t, r.Start(ctx, "anna"))
	delete(r.channels, "chef")
	if err := r.Start(ctx, "chef"); err == nil || !strings.Contains(err.Error(), "not in a voice channel") || !r.Sending("anna") || r.taken != nil {
		t.Fatal(err)
	}
}

func TestSendetNiemandBekommtIhnDerNaechsteUndDerBotFolgtDiesem(t *testing.T) {
	r := newRig()
	must(t, r.Start(ctx, "anna"))
	r.Stop("anna")
	must(t, r.Start(ctx, "ben"))
	r.Follow(ctx, "anna", Channel{Name: "a2"})
	r.Follow(ctx, "ben", Channel{Name: "b2"})
	if r.voice.tail(2) != "start c-ben, follow b2" || r.taken != nil {
		t.Fatal(r.voice.seen(), r.taken)
	}
}

func TestSchonWaehrendDesBeitretensIstErBelegt(t *testing.T) {
	r := newRig()
	r.voice.gate = make(chan struct{})
	first, second := make(chan error, 1), make(chan error, 1)
	go func() { first <- r.Start(ctx, "anna") }()
	time.Sleep(20 * time.Millisecond)
	if r.BusyBy("ben") != "anna" || r.Occupant() != "anna" {
		t.Fatal("nicht belegt")
	}
	go func() { second <- r.Start(ctx, "ben") }()
	time.Sleep(20 * time.Millisecond)
	close(r.voice.gate)
	must(t, <-first)
	if !errors.Is(<-second, ErrBusy) {
		t.Fatal("zweiter Start gelang")
	}
}

func TestEntzugWaehrendDesBeitretensDanachLaeuftNichtsOhneBesitzer(t *testing.T) {
	r := newRig()
	r.voice.gate = make(chan struct{})
	first := make(chan error, 1)
	go func() { first <- r.Start(ctx, "anna") }()
	time.Sleep(20 * time.Millisecond)
	r.Release("anna")
	close(r.voice.gate)
	if !errors.Is(<-first, ErrBusy) || r.voice.tail(2) != "start c-anna, leave" || r.voice.Busy() {
		t.Fatal(r.voice.seen())
	}
}

func TestEntzugUndVerlassenDurchDenVerwalter(t *testing.T) {
	r := newRig()
	must(t, r.Start(ctx, "anna"))
	r.Release("anna")
	if r.voice.tail(1) != "leave" || r.BusyBy("chef") != "" || r.Occupant() != "" {
		t.Fatal("nicht frei")
	}
	must(t, r.Start(ctx, "ben"))
	must(t, r.Leave("chef"))
	if r.voice.tail(1) != "leave" || !slices.Equal(r.taken, []string{"ben"}) {
		t.Fatal(r.taken)
	}
}
