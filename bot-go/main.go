// Go-Variante des Bots, Stand: PROBE. Kommt in den Sprachkanal des Verwalters, spielt den Testton und folgt ihm, auch auf
// einen anderen Server. Registriert absichtlich keine Slash-Befehle (siehe README.md).
package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/disgoorg/disgo"
	"github.com/disgoorg/disgo/bot"
	"github.com/disgoorg/disgo/cache"
	"github.com/disgoorg/disgo/events"
	"github.com/disgoorg/disgo/gateway"
	"github.com/disgoorg/disgo/voice"
	"github.com/disgoorg/snowflake/v2"
	"github.com/thomas-vilte/dave-go/session"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(log)
	if err := run(log); err != nil {
		log.Error(err.Error())
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	token := os.Getenv("DISCORD_TOKEN")
	if token == "" {
		return fmt.Errorf("DISCORD_TOKEN fehlt")
	}
	owner, err := snowflake.Parse(os.Getenv("DISCORD_OWNER_ID"))
	if err != nil {
		return fmt.Errorf("DISCORD_OWNER_ID fehlt oder ist keine Zahl")
	}
	frames, err := toneFrames()
	if err != nil {
		return fmt.Errorf("Testton: %w", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	sound := &discordVoice{frames: frames, log: log, left: map[snowflake.ID]chan struct{}{}}
	follow := newFollower(sound, log)

	client, err := disgo.New(token,
		bot.WithLogger(log),
		bot.WithGatewayConfigOpts(gateway.WithIntents(gateway.IntentGuilds, gateway.IntentGuildVoiceStates)),
		bot.WithCacheConfigOpts(cache.WithCaches(cache.FlagGuilds, cache.FlagVoiceStates)),
		bot.WithVoiceManagerConfigOpts(voice.WithDaveSessionCreateFunc(session.CreateFunc())),
		// beim Anmelden (und für neue Server): ist der Verwalter dort schon in einem Sprachkanal?
		bot.WithEventListenerFunc(func(e *events.GuildReady) {
			if state, ok := e.Client().Caches.VoiceState(e.GuildID, owner); ok && state.ChannelID != nil {
				follow.Want(target{e.GuildID, *state.ChannelID})
			}
		}),
		bot.WithEventListenerFunc(func(e *events.GuildVoiceStateUpdate) {
			state := e.VoiceState
			switch {
			case state.UserID == e.Client().ApplicationID && state.ChannelID == nil:
				sound.SelfLeft(state.GuildID)
			case state.UserID == owner && state.ChannelID != nil:
				follow.Want(target{state.GuildID, *state.ChannelID})
			}
		}),
	)
	if err != nil {
		return fmt.Errorf("Discord: %w", err)
	}
	sound.client = client
	if err := client.OpenGateway(ctx); err != nil {
		return fmt.Errorf("Anmeldung bei Discord: %w", err)
	}
	log.Info("Angemeldet. Geh in einen Sprachkanal.")

	follow.Run(ctx)

	bye, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	sound.Leave(bye)
	client.Close(bye)
	return nil
}
