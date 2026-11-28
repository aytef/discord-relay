package voice

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/disgoorg/disgo/bot"
	"github.com/disgoorg/disgo/voice"
	"github.com/disgoorg/snowflake/v2"
)

const leaveTimeout = 5 * time.Second

// Disgo ist der Transport über die Bibliothek disgo. Jeder Wechsel baut die Verbindung neu auf, samt neuer
// DAVE-Sitzung. SelfState muss bei jeder Änderung des eigenen Sprachzustands aufgerufen werden.
type Disgo struct {
	Client *bot.Client
	Log    *slog.Logger

	mu      sync.Mutex
	leaving map[snowflake.ID]chan struct{} // wartet auf Discords Bestätigung, dass wir draußen sind
	watched map[snowflake.ID]func()        // je Server: was tun, wenn wir von außen rausfliegen
}

// SelfState: der Bot ist auf diesem Server jetzt in einem Kanal (inChannel) oder in keinem. Blockiert nicht.
func (d *Disgo) SelfState(guild snowflake.ID, inChannel bool) {
	if inChannel {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if done, ok := d.leaving[guild]; ok {
		close(done)
		delete(d.leaving, guild)
		return
	}
	if lost, ok := d.watched[guild]; ok {
		delete(d.watched, guild)
		go lost()
	}
}

// frames reicht die Pakete an die Bibliothek. Sie holt erst ab, wenn die DAVE-Verschlüsselung bereit ist: das erste
// Abholen sagt also, wie lange das gedauert hat.
type frames struct {
	source Source
	once   sync.Once
	ready  func()
}

func (f *frames) ProvideOpusFrame() ([]byte, error) {
	f.once.Do(f.ready)
	return f.source.Frame(), nil
}
func (f *frames) Close() {}

type disgoLink struct {
	d    *Disgo
	conn voice.Conn
	once sync.Once
}

func (l *disgoLink) Close() { l.once.Do(func() { l.d.close(l.conn) }) }

// Connect tritt dem Kanal bei.
func (d *Disgo) Connect(ctx context.Context, channel Channel, source Source, lost func()) (Link, error) {
	conn := d.Client.VoiceManager.CreateConn(channel.GuildID)
	began := time.Now()
	if err := conn.Open(ctx, channel.ID, false, true); err != nil {
		d.close(conn)
		return nil, err
	}
	d.mu.Lock()
	if d.watched == nil {
		d.watched = map[snowflake.ID]func(){}
	}
	d.watched[channel.GuildID] = lost
	d.mu.Unlock()
	conn.SetOpusFrameProvider(&frames{source: source, ready: func() {
		d.Log.Info("Verschlüsselung bereit", slog.Duration("nach_dem_beitritt", time.Since(began).Round(time.Millisecond)))
	}})
	return &disgoLink{d: d, conn: conn}, nil
}

// close wartet auf die Bestätigung: käme sie erst nach einem neuen Beitritt auf demselben Server an, würde die
// Bibliothek damit die NEUE Verbindung schließen.
func (d *Disgo) close(conn voice.Conn) {
	guild := conn.GuildID()
	done := make(chan struct{})
	d.mu.Lock()
	delete(d.watched, guild)
	if d.leaving == nil {
		d.leaving = map[snowflake.ID]chan struct{}{}
	}
	d.leaving[guild] = done
	d.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), leaveTimeout)
	defer cancel()
	inChannel := conn.ChannelID() != nil
	conn.Close(ctx)
	if inChannel {
		select {
		case <-done:
		case <-ctx.Done():
			d.Log.Warn("Keine Bestätigung fürs Verlassen bekommen")
		}
	}
	d.mu.Lock()
	if d.leaving[guild] == done {
		delete(d.leaving, guild)
	}
	d.mu.Unlock()
}
