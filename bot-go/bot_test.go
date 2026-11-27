package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"os"
	"slices"
	"sync"
	"testing"
	"time"
)

func TestTestton(t *testing.T) {
	frames, err := toneFrames()
	if err != nil || len(frames) != 150 {
		t.Fatalf("%d Pakete, %v", len(frames), err)
	}
	// beide Bots sollen denselben Ton haben
	other, err := os.ReadFile("../bot-bun/src/tone-frames.json")
	if err != nil || !bytes.Equal(other, toneFile) {
		t.Fatalf("assets/tone-frames.json weicht von der Bun-Variante ab (%v)", err)
	}
}

func TestPlayerGibtJedesPaketEinmal(t *testing.T) {
	first := 0
	p := &player{frames: [][]byte{{1}, {2}}, onFirst: func() { first++ }}
	var got []byte
	for range 5 {
		frame, err := p.ProvideOpusFrame()
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, frame...)
	}
	if !bytes.Equal(got, []byte{1, 2}) || first != 1 {
		t.Fatalf("%v, erstes Abholen %d-mal", got, first)
	}
}

type fake struct {
	mu    sync.Mutex
	joins []target
	gate  chan struct{}
	fail  bool
}

func (f *fake) Join(_ context.Context, t target) error {
	if f.gate != nil {
		<-f.gate
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.joins = append(f.joins, t)
	if f.fail {
		f.fail = false
		return errors.New("kein Recht")
	}
	return nil
}
func (f *fake) Leave(context.Context) {}
func (f *fake) seen() []target {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.joins)
}

func start(t *testing.T, d driver) *follower {
	f := newFollower(d, slog.New(slog.NewTextHandler(io.Discard, nil)))
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go f.Run(ctx)
	return f
}
func settle() { time.Sleep(50 * time.Millisecond) }

func TestBeiSchnellenWechselnGewinntDerLetzte(t *testing.T) {
	d := &fake{gate: make(chan struct{})}
	f := start(t, d)
	a, b, c := target{1, 10}, target{2, 20}, target{3, 30}
	f.Want(a)
	settle() // der Beitritt zu a läuft und hängt
	f.Want(b)
	f.Want(c)
	close(d.gate)
	settle()
	if got := d.seen(); !slices.Equal(got, []target{a, c}) {
		t.Fatalf("%v", got)
	}
}

func TestGleicherKanalNurEinmalAberNachFehlerErneut(t *testing.T) {
	d := &fake{fail: true}
	f := start(t, d)
	a := target{1, 10}
	for range 3 {
		f.Want(a) // der erste Versuch scheitert, der zweite gelingt, der dritte ist unnötig
		settle()
	}
	if got := d.seen(); !slices.Equal(got, []target{a, a}) {
		t.Fatalf("%v", got)
	}
}
