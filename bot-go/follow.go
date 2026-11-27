package main

import (
	"context"
	"log/slog"
	"sync"

	"github.com/disgoorg/snowflake/v2"
)

// target ist ein Sprachkanal auf einem Server.
type target struct {
	guild, channel snowflake.ID
}

// driver ist die eine Sprachverbindung (in voice.go; in den Tests nachgestellt).
type driver interface {
	// Join verlässt, wenn nötig, den bisherigen Kanal und tritt dem neuen bei.
	Join(ctx context.Context, t target) error
	Leave(ctx context.Context)
}

// follower bringt den Bot nacheinander dorthin, wo der Benutzer ist. Kommen Wechsel schneller, als beigetreten werden
// kann, gewinnt der letzte; die dazwischen werden übersprungen.
type follower struct {
	driver driver
	log    *slog.Logger

	mu     sync.Mutex
	wanted *target
	wake   chan struct{}
}

func newFollower(d driver, log *slog.Logger) *follower {
	return &follower{driver: d, log: log, wake: make(chan struct{}, 1)}
}

// Want merkt sich das neue Ziel und kehrt sofort zurück (wird aus der Ereignisschleife von Discord aufgerufen).
func (f *follower) Want(t target) {
	f.mu.Lock()
	f.wanted = &t
	f.mu.Unlock()
	select {
	case f.wake <- struct{}{}:
	default:
	}
}

func (f *follower) take() (target, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.wanted == nil {
		return target{}, false
	}
	t := *f.wanted
	f.wanted = nil
	return t, true
}

// Run arbeitet, bis der Kontext endet.
func (f *follower) Run(ctx context.Context) {
	var current target
	for {
		select {
		case <-ctx.Done():
			return
		case <-f.wake:
		}
		t, ok := f.take()
		if !ok || t == current {
			continue
		}
		if err := f.driver.Join(ctx, t); err != nil {
			f.log.Error("Beitritt fehlgeschlagen", slog.Any("err", err))
			current = target{} // beim nächsten Wechsel neu versuchen, auch zurück in denselben Kanal
			continue
		}
		current = t
	}
}
