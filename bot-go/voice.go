package main

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/disgoorg/disgo/bot"
	"github.com/disgoorg/disgo/voice"
	"github.com/disgoorg/snowflake/v2"
)

const (
	joinTimeout  = 20 * time.Second
	leaveTimeout = 5 * time.Second
)

// discordVoice ist die Sprachverbindung über disgo. Jeder Wechsel baut sie neu auf, samt neuer DAVE-Sitzung.
type discordVoice struct {
	client *bot.Client
	frames [][]byte
	log    *slog.Logger

	mu   sync.Mutex
	conn voice.Conn
	left map[snowflake.ID]chan struct{} // wartet auf Discords Bestätigung, dass wir draußen sind
}

// SelfLeft: Discord meldet, dass der Bot auf diesem Server in keinem Kanal mehr ist.
func (v *discordVoice) SelfLeft(guild snowflake.ID) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if done, ok := v.left[guild]; ok {
		close(done)
		delete(v.left, guild)
	}
}

func (v *discordVoice) Join(ctx context.Context, t target) error {
	v.Leave(ctx)
	conn := v.client.VoiceManager.CreateConn(t.guild)
	ctx, cancel := context.WithTimeout(ctx, joinTimeout)
	defer cancel()
	if err := conn.Open(ctx, t.channel, false, true); err != nil {
		v.close(conn)
		return fmt.Errorf("Sprachverbindung kam nicht zustande: %w", err)
	}
	v.mu.Lock()
	v.conn = conn
	v.mu.Unlock()
	began := time.Now()
	conn.SetOpusFrameProvider(&player{frames: v.frames, onFirst: func() {
		v.log.Info("DAVE bereit, Testton läuft", slog.Duration("nach", time.Since(began).Round(time.Millisecond)))
	}})
	v.log.Info("Im Sprachkanal", slog.String("server", t.guild.String()), slog.String("kanal", t.channel.String()))
	return nil
}

func (v *discordVoice) Leave(ctx context.Context) {
	v.mu.Lock()
	conn := v.conn
	v.conn = nil
	v.mu.Unlock()
	if conn != nil {
		v.close(conn)
	}
}

// close wartet auf die Bestätigung: käme sie erst nach einem neuen Beitritt auf demselben Server an, würde die
// Bibliothek damit die NEUE Verbindung schließen.
func (v *discordVoice) close(conn voice.Conn) {
	guild := conn.GuildID()
	done := make(chan struct{})
	v.mu.Lock()
	v.left[guild] = done
	v.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), leaveTimeout)
	defer cancel()
	conn.Close(ctx)
	select {
	case <-done:
	case <-ctx.Done():
		v.log.Warn("Keine Bestätigung fürs Verlassen bekommen")
	}
}
