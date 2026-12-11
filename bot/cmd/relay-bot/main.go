// Der Discord-Relay-Bot.
//
//	relay-bot          starten
//	relay-bot health   prüft das laufende Relay (für Docker)
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/disgoorg/disgo"
	"github.com/disgoorg/disgo/bot"
	"github.com/disgoorg/disgo/cache"
	"github.com/disgoorg/disgo/discord"
	"github.com/disgoorg/disgo/events"
	"github.com/disgoorg/disgo/gateway"
	"github.com/disgoorg/disgo/rest"
	disgovoice "github.com/disgoorg/disgo/voice"
	"github.com/thomas-vilte/dave-go/session"

	"discord-relay/bot/internal/config"
	"discord-relay/bot/internal/discordapp"
	"discord-relay/bot/internal/i18n"
	"discord-relay/bot/internal/local"
	"discord-relay/bot/internal/relay"
	"discord-relay/bot/internal/store"
	"discord-relay/bot/internal/voice"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "health" {
		os.Exit(health())
	}
	os.Exit(run())
}

func health() int {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8790"
	}
	client := http.Client{Timeout: 4 * time.Second}
	res, err := client.Get("http://127.0.0.1:" + port + "/health")
	if err != nil || res.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

func run() int {
	env := config.Environment()
	// im lokalen Modus liest die App die Standardausgabe; Logzeilen darin stören sie nicht.
	// Nie die Debug-Stufe: darin stünden Bot-Token und Schlüssel (siehe voice.StepLogger).
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(log)
	voiceOptions := []disgovoice.ManagerConfigOpt{disgovoice.WithDaveSessionCreateFunc(session.CreateFunc())}
	if env["RELAY_DEBUG"] == "1" {
		voiceOptions = append(voiceOptions, disgovoice.WithDaveSessionLogger(voice.StepLogger(log)))
	}

	fail := func(cfg config.Config, what string, err error, report local.Error) int {
		log.Error(what, slog.Any("err", err))
		if cfg.Local {
			local.Emit(os.Stdout, report)
		}
		return 1
	}
	i18n.SetDefault(env["BOT_LANGUAGE"]) // also for the messages about a failed start; the file may still set it (below)
	cfg, err := config.Load(env)
	if err == nil {
		i18n.SetDefault(cfg.Language)
	}
	if err != nil {
		return fail(config.Config{Local: env["RELAY_LOCAL"] == "1"}, "settings", err, local.Error{Event: "error", Code: "config", Message: err.Error()})
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	var command atomic.Pointer[func(local.Command)] // gesetzt, sobald der Discord-Client da ist
	if cfg.Local {
		// endet die App, endet der Bot; hängt das Aufräumen, spätestens nach drei Sekunden. Die Zeilen der App sind Befehle.
		local.Listen(os.Stdin, func(c local.Command) {
			if h := command.Load(); h != nil {
				(*h)(c)
			}
		}, func() {
			time.AfterFunc(3*time.Second, func() { os.Exit(0) })
			stop()
		})
	}

	access := store.NewAccess(cfg.DataDir, cfg.OwnerID)
	pairing := store.NewPairing(cfg.DataDir, cfg.OwnerID, nil)
	settings := store.NewSettings(cfg.DataDir)

	client, err := disgo.New(cfg.Token,
		bot.WithLogger(log),
		bot.WithGatewayConfigOpts(gateway.WithIntents(gateway.IntentGuilds, gateway.IntentGuildVoiceStates)),
		// Kanäle, Rollen und der eigene Eintrag als Mitglied: nötig, um Rechte und Kanalnamen zu kennen
		bot.WithCacheConfigOpts(cache.WithCaches(cache.FlagGuilds, cache.FlagVoiceStates, cache.FlagChannels, cache.FlagRoles, cache.FlagMembers)),
		bot.WithVoiceManagerConfigOpts(voiceOptions...),
	)
	if err != nil { // Token unlesbar oder Discord nicht erreichbar
		return fail(cfg, "Discord client", err, local.ClientFailure(err))
	}

	if cfg.Local {
		handler := func(c local.Command) {
			if c.Cmd == "rename" {
				go rename(client, c.Name)
			}
		}
		command.Store(&handler)
	}

	app := &discordapp.App{Client: client, Config: cfg, Access: access, Pairing: pairing, Settings: settings, Log: log, TestTone: voice.TestTone}
	app.Transport = &voice.Disgo{Client: client, Log: log}
	var server *relay.Server
	app.Arbiter = voice.NewArbiter(voice.NewConnection(app.Transport, settings.FollowServers, log), app.ChannelOf, access.IsOwner,
		func(user string) { server.Taken(user) })
	server, err = relay.New(relay.Options{
		Pairing: pairing, Sink: app.Arbiter, Address: cfg.Host + ":" + strconv.Itoa(cfg.Port),
		Allowed: access.Has, OnPaired: app.OnPaired, Log: log,
	})
	if err != nil {
		return fail(cfg, "Relay", err, local.Failure(err))
	}
	defer server.Close()
	app.Relay = server
	app.Setup()

	var ready atomic.Bool
	client.AddEventListeners(app.Listeners(func(e *events.Ready) {
		invite := discordapp.Invite(client.ApplicationID)
		name := e.User.Username
		if e.User.Discriminator != "" && e.User.Discriminator != "0" {
			name += "#" + e.User.Discriminator
		}
		log.Info(fmt.Sprintf("Logged in as %s, on %d server(s). Add more: %s", name, len(e.Guilds), invite))
		if cfg.Local {
			local.Emit(os.Stdout, local.Ready{Event: "ready", Port: server.Port, Code: pairing.CreateCode(cfg.OwnerID), Bot: name, Invite: invite, Servers: len(e.Guilds)})
		}
		ready.Store(true)
	}, func() {
		if cfg.Local && ready.Load() {
			local.Emit(os.Stdout, local.Servers{Event: "servers", Servers: app.Servers()})
		}
	})...)

	log.Info(fmt.Sprintf("Relay listening on %s:%d (WebSocket at /relay)", cfg.Host, server.Port))
	if err := client.OpenGateway(ctx); err != nil {
		if ctx.Err() != nil {
			return 0
		}
		return fail(cfg, "login to Discord", err, local.Failure(err))
	}
	<-ctx.Done()

	bye, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	server.Close()
	_ = app.Arbiter.Leave(cfg.OwnerID)
	client.Close(bye)
	return 0
}

// rename ändert den Namen des Bots bei Discord (Befehl der App) und meldet das Ergebnis. Discord erlaubt das nur wenige Male pro Stunde.
func rename(client *bot.Client, wanted string) {
	name := strings.TrimSpace(wanted)
	if n := utf8.RuneCountInString(name); n < 2 || n > 32 {
		local.Emit(os.Stdout, local.RenameFailed{Event: "renamefailed", Code: "length", Message: i18n.Default().T("local.renameLength")})
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	user, err := client.Rest.UpdateCurrentUser(discord.UserUpdate{Username: name}, rest.WithCtx(ctx))
	if err != nil {
		local.Emit(os.Stdout, renameFailure(err))
		return
	}
	local.Emit(os.Stdout, local.Renamed{Event: "renamed", Bot: user.Username})
}

// renameFailure ordnet die Antwort von Discord ein. Der Text von Discord steht dabei, damit man sieht, was nicht gefällt.
func renameFailure(err error) local.RenameFailed {
	var failure *rest.Error
	if errors.As(err, &failure) {
		if failure.Response != nil && failure.Response.StatusCode == http.StatusTooManyRequests ||
			strings.Contains(strings.ToLower(failure.Message+string(failure.Errors)), "too fast") {
			return local.RenameFailed{Event: "renamefailed", Code: "rate", Message: i18n.Default().T("local.renameRate")}
		}
		text := failure.Message
		if text == "" || len(failure.Errors) > 2 {
			text = string(failure.Errors)
		}
		return local.RenameFailed{Event: "renamefailed", Code: "rejected", Message: i18n.Default().T("local.renameRejected", "error", truncate(text, 200))}
	}
	return local.RenameFailed{Event: "renamefailed", Code: "rejected", Message: i18n.Default().T("local.renameRejected", "error", truncate(err.Error(), 200))}
}

func truncate(text string, n int) string {
	if r := []rune(text); len(r) > n {
		return string(r[:n])
	}
	return text
}
