//go:build e2e

// Durchlauf mit echten Gegenstellen: Rust-Kern der App ↔ Relay ↔ Verbindungslogik und Jitterpuffer; nur Discord ist
// nachgestellt (holt wie die Sprachbibliothek alle 20 ms ein Paket ab). PROBE zeigt auf das gebaute Programm
// app/core/examples/probe.rs.
package relay

import (
	"context"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"slices"
	"sync"
	"testing"
	"time"

	"discord-relay/bot-go/internal/store"
	"discord-relay/bot-go/internal/voice"
)

type clockTransport struct {
	mu     sync.Mutex
	played []time.Time
}
type clockLink struct{ stop context.CancelFunc }

func (l clockLink) Close() { l.stop() }
func (c *clockTransport) Connect(_ context.Context, _ voice.Channel, source voice.Source, _ func()) (voice.Link, error) {
	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		ticker := time.NewTicker(voice.FrameMS * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if source.Frame() != nil {
					c.mu.Lock()
					c.played = append(c.played, time.Now())
					c.mu.Unlock()
				}
			}
		}
	}()
	return clockLink{cancel}, nil
}

type counting struct {
	Sink
	mu       sync.Mutex
	received int
	log      []string
	worst    voice.Status
}

func (c *counting) Start(ctx context.Context, u string) error {
	c.mu.Lock()
	c.log = append(c.log, "start")
	c.mu.Unlock()
	return c.Sink.Start(ctx, u)
}
func (c *counting) Push(u string, p []byte) {
	c.Sink.Push(u, p)
	s := c.Sink.Status(u)
	c.mu.Lock()
	defer c.mu.Unlock()
	c.received++
	c.worst.Buffered = max(c.worst.Buffered, s.Buffered)
	c.worst.Dropped, c.worst.Underruns = s.Dropped, s.Underruns
}
func (c *counting) Stop(u string) {
	c.mu.Lock()
	c.log = append(c.log, "stop")
	c.mu.Unlock()
	c.Sink.Stop(u)
}

func TestDurchlaufMitDemKernDerApp(t *testing.T) {
	probe := os.Getenv("PROBE")
	if probe == "" {
		t.Fatal("PROBE fehlt")
	}
	pairing := store.NewPairing(t.TempDir(), "chef", nil)
	discord := &clockTransport{}
	connection := voice.NewConnection(discord, nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
	arbiter := voice.NewArbiter(connection, func(string) (voice.Channel, bool) {
		return voice.Channel{GuildID: 1, ID: 2, Name: "Test", Joinable: true}, true
	},
		func(string) bool { return true }, nil)
	sink := &counting{Sink: arbiter}
	server, err := New(Options{Pairing: pairing, Sink: sink, Address: "127.0.0.1:0"})
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	run := exec.Command(probe)
	run.Env = append(os.Environ(), "RELAY_URL=ws://"+server.Address()+"/relay", "RELAY_CODE="+pairing.CreateCode("chef"), "SECONDS=6")
	out, err := run.CombinedOutput()
	t.Logf("%s", out)
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)
	discord.mu.Lock()
	defer discord.mu.Unlock()
	var gaps []time.Duration
	for i := 1; i < len(discord.played); i++ {
		gaps = append(gaps, discord.played[i].Sub(discord.played[i-1]))
	}
	slices.Sort(gaps)
	median := time.Duration(0)
	if len(gaps) > 0 {
		median = gaps[len(gaps)/2]
	}
	sink.mu.Lock()
	defer sink.mu.Unlock()
	t.Logf("Ablauf %v | angekommen %d | abgespielt %d | Abstand (Median) %v | verworfen %d | Aussetzer %d | größter Puffer %d", sink.log, sink.received, len(discord.played), median, sink.worst.Dropped, sink.worst.Underruns, sink.worst.Buffered)
	if sink.received < 280 || len(discord.played) < sink.received-8 || sink.worst.Dropped > 0 || sink.worst.Underruns > 2 || sink.worst.Buffered > 12 {
		t.Fatal("Werte außerhalb des Erwarteten")
	}
}
