package voice

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/disgoorg/snowflake/v2"
)

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

func frame(n byte) []byte { return []byte{n} }

func TestJitterSammeltGibtInReihenfolgeAusUndSammeltNachLeerlaufNeu(t *testing.T) {
	j := NewJitter(3, 8)
	j.Push(frame(1))
	j.Push(frame(2))
	if j.Pull() != nil {
		t.Fatal("zu früh")
	}
	j.Push(frame(3))
	got := []byte{j.Pull()[0], j.Pull()[0], j.Pull()[0]}
	if !slices.Equal(got, []byte{1, 2, 3}) || j.Pull() != nil {
		t.Fatal(got)
	}
	j.Push(frame(4))
	if _, _, underruns := j.Stats(); underruns != 1 || j.Pull() != nil {
		t.Fatal(underruns)
	}
}

func TestJitterBegrenztDieVerzoegerung(t *testing.T) {
	j := NewJitter(3, 8)
	for i := 1; i <= 100; i++ {
		j.Push(frame(byte(i)))
	}
	size, dropped, _ := j.Stats()
	if size > 8 || size+dropped != 100 {
		t.Fatal(size, dropped)
	}
	var last byte
	for b := j.Pull(); b != nil; b = j.Pull() {
		last = b[0]
	}
	if last != 100 {
		t.Fatal(last)
	}
}

func TestTestton(t *testing.T) {
	frames := TestTone()
	if len(frames) != 150 {
		t.Fatal(len(frames))
	}
	for _, f := range frames {
		if len(f) <= 2 || len(f) >= 4000 {
			t.Fatal(len(f))
		}
	}
}

// fakeTransport merkt sich, welche Verbindungen offen sind.
type fakeTransport struct {
	mu    sync.Mutex
	joins []snowflake.ID
	open  map[*fakeLink]bool
	lost  func()
	gate  chan struct{} // gesetzt: Connect wartet darauf (oder auf den Abbruch)
	fail  bool
}
type fakeLink struct {
	t       *fakeTransport
	channel snowflake.ID
}

func (l *fakeLink) Close() {
	l.t.mu.Lock()
	defer l.t.mu.Unlock()
	delete(l.t.open, l)
}
func (f *fakeTransport) Connect(ctx context.Context, c Channel, _ Source, lost func()) (Link, error) {
	f.mu.Lock()
	gate := f.gate
	f.joins = append(f.joins, c.ID)
	f.mu.Unlock()
	if gate != nil {
		select {
		case <-gate:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.fail {
		return nil, errors.New("UDP")
	}
	link := &fakeLink{f, c.ID}
	if f.open == nil {
		f.open = map[*fakeLink]bool{}
	}
	f.open[link], f.lost = true, lost
	return link, nil
}
func (f *fakeTransport) channels() []snowflake.ID {
	f.mu.Lock()
	defer f.mu.Unlock()
	var ids []snowflake.ID
	for l := range f.open {
		ids = append(ids, l.channel)
	}
	slices.Sort(ids)
	return ids
}
func (f *fakeTransport) joined() []snowflake.ID {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.joins)
}

// Server = Hunderter, Kanal = Rest: 101 und 102 liegen auf Server 1, 201 auf Server 2.
func ch(id snowflake.ID) Channel {
	return Channel{GuildID: id / 100, ID: id, Name: "k" + id.String(), GuildName: "s", Joinable: true}
}

var ctx = context.Background()

func setup(follow func() bool) (*fakeTransport, *Connection) {
	f := &fakeTransport{}
	return f, NewConnection(f, follow, quiet)
}
func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func expect(t *testing.T, got, want []snowflake.ID) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Fatalf("%v statt %v", got, want)
	}
}

func TestFolgtAuchAufEinenAnderenServerMitNurEinerVerbindung(t *testing.T) {
	f, c := setup(nil)
	must(t, c.Start(ctx, ch(101)))
	must(t, c.Follow(ctx, ch(201)))
	expect(t, f.channels(), []snowflake.ID{201})
	if *c.Status().Channel != "k201" || !c.Busy() {
		t.Fatal("Wiedergabe läuft nicht weiter")
	}
	c.Leave()
	expect(t, f.channels(), nil)
}

func TestOhneVerbindungKommtDerBotNichtVonSelbst(t *testing.T) {
	f, c := setup(nil)
	must(t, c.Follow(ctx, ch(201)))
	must(t, c.Join(ctx, ch(101)))
	c.Leave()
	must(t, c.Follow(ctx, ch(201)))
	expect(t, f.joined(), []snowflake.ID{101})
}

func TestBeiSchnellenWechselnGewinntDerLetzte(t *testing.T) {
	f, c := setup(nil)
	must(t, c.Join(ctx, ch(101)))
	f.gate = make(chan struct{})
	var wg sync.WaitGroup
	follow := func(id snowflake.ID) { wg.Go(func() { c.Follow(ctx, ch(id)) }); time.Sleep(20 * time.Millisecond) }
	follow(201) // läuft und hängt
	follow(301) // wartet, wird überholt
	follow(401)
	close(f.gate)
	wg.Wait()
	expect(t, f.channels(), []snowflake.ID{401})
	expect(t, f.joined(), []snowflake.ID{101, 201, 401})
}

func TestOhneRechteImZielBleibtErUndSpaetereWechselGehen(t *testing.T) {
	f, c := setup(nil)
	must(t, c.Start(ctx, ch(101)))
	locked := ch(201)
	locked.Joinable = false
	if err := c.Follow(ctx, locked); err == nil || !strings.Contains(err.Error(), "not allowed to enter") {
		t.Fatal(err)
	}
	expect(t, f.channels(), []snowflake.ID{101})
	if !c.Busy() {
		t.Fatal("Wiedergabe weg")
	}
	must(t, c.Follow(ctx, ch(301)))
	expect(t, f.channels(), []snowflake.ID{301})
}

func TestServerfolgenAbschaltbarUndSofortWirksam(t *testing.T) {
	on := false
	f, c := setup(func() bool { return on })
	must(t, c.Start(ctx, ch(101)))
	must(t, c.Follow(ctx, ch(102)))
	must(t, c.Follow(ctx, ch(201)))
	expect(t, f.channels(), []snowflake.ID{102})
	on = true
	must(t, c.Follow(ctx, ch(201)))
	expect(t, f.channels(), []snowflake.ID{201})
	on = false // ausdrücklicher Start oder Beitritt holt ihn trotzdem
	must(t, c.Start(ctx, ch(301)))
	expect(t, f.channels(), []snowflake.ID{301})
}

func TestVerlassenBrichtEinenLaufendenBeitrittAb(t *testing.T) {
	f, c := setup(nil)
	f.gate = make(chan struct{})
	result := make(chan error, 1)
	go func() { result <- c.Start(ctx, ch(101)) }()
	time.Sleep(20 * time.Millisecond)
	c.Leave()
	select {
	case err := <-result:
		if err == nil {
			t.Fatal("kein Fehler")
		}
	case <-time.After(time.Second):
		t.Fatal("Beitritt hängt weiter")
	}
	if c.Busy() || c.Status().Channel != nil || len(f.channels()) != 0 {
		t.Fatal("etwas läuft ohne Verbindung weiter")
	}
}

func TestFehlgeschlagenerBeitrittUndRauswurfRaeumenAuf(t *testing.T) {
	f, c := setup(nil)
	f.fail = true
	if err := c.Start(ctx, ch(101)); err == nil || !strings.Contains(err.Error(), "could not be set up") || c.Busy() || c.Status().Channel != nil {
		t.Fatal(err)
	}
	f.fail = false
	must(t, c.Start(ctx, ch(101)))
	old := f.lost
	must(t, c.Follow(ctx, ch(102)))
	old() // Meldung der ALTEN Verbindung darf die neue nicht treffen
	if !c.Busy() {
		t.Fatal("alte Verbindung beendet die neue")
	}
	f.lost()
	if c.Busy() || c.Status().Channel != nil {
		t.Fatal("Rauswurf nicht bemerkt")
	}
}

func TestWiedergabeNurWaehrendStartUndLeerlaufVerlaesst(t *testing.T) {
	f, c := setup(nil)
	c.idleAfter = 40 * time.Millisecond
	must(t, c.Start(ctx, ch(101)))
	for i := range byte(10) {
		c.Push(frame(i))
	}
	if c.live.Frame() == nil {
		t.Fatal("kein Ton")
	}
	time.Sleep(80 * time.Millisecond)
	if len(f.channels()) != 1 {
		t.Fatal("beim Abspielen verlassen")
	}
	c.Stop()
	c.Push(frame(1))
	if size, _, _ := c.live.jitter.Stats(); size != 0 || c.live.Frame() != nil {
		t.Fatal("nimmt nach Stop noch an")
	}
	time.Sleep(100 * time.Millisecond)
	if len(f.channels()) != 0 {
		t.Fatal("nach Leerlauf nicht verlassen")
	}
}
