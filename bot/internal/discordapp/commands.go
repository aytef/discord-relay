// Package discordapp ist alles, was Benutzer in Discord sehen: Befehle, Embeds, Verwaltung und Statusanzeige.
package discordapp

import (
	"sync"
	"time"

	"github.com/disgoorg/disgo/discord"

	"discord-relay/bot/internal/i18n"
)

// Everything around the app is registered globally because only global commands show up in the DM with the bot. Everything around
// the voice channel is registered per server: it is there immediately, also on a server that was just added.
// The command names are the same in every language; Discord shows the description in the language of the user's client.
func command(name string, contexts ...discord.InteractionContextType) discord.ApplicationCommandCreate {
	key := "cmd." + name
	localized := map[discord.Locale]string{}
	for _, code := range i18n.Codes() {
		for _, locale := range i18n.DiscordLocales(code) {
			localized[discord.Locale(locale)] = i18n.Parse(code).T(key)
		}
	}
	return discord.SlashCommandCreate{Name: name, Description: i18n.Parse(i18n.Fallback).T(key), DescriptionLocalizations: localized, Contexts: contexts,
		IntegrationTypes: []discord.ApplicationIntegrationType{discord.ApplicationIntegrationTypeGuildInstall}}
}

const (
	inGuild = discord.InteractionContextTypeGuild
	botDM   = discord.InteractionContextTypeBotDM
)

// GlobalCommands: pairing only by DM, so the code never shows up on a server.
var GlobalCommands = []discord.ApplicationCommandCreate{
	command("relay", botDM),
	command("pair", botDM),
	command("unpair", botDM),
	command("status", botDM, inGuild),
}

// GuildCommands around the voice channel.
var GuildCommands = []discord.ApplicationCommandCreate{
	command("join", inGuild),
	command("leave", inGuild),
	command("test", inGuild),
}

// DMOnly sind die Befehle, die nur in der Direktnachricht gehen.
var DMOnly = map[string]bool{"relay": true, "pair": true, "unpair": true}

const registerRetry = time.Minute

// Registrar trägt Befehle ein. Scheitert das, läuft der Bot weiter und versucht es erneut (ein Absturz brächte nur eine
// Anmeldeschleife). Present verhindert Versuche auf Servern, die der Bot verlassen hat.
type Registrar struct {
	Set     func(target uint64) error // 0 = global
	Present func(target uint64) bool
	OnError func(target uint64, err error)
	Retry   time.Duration

	mu      sync.Mutex
	waiting map[uint64]*time.Timer
}

// Register trägt die Befehle für dieses Ziel ein.
func (r *Registrar) Register(target uint64) {
	r.mu.Lock()
	if t := r.waiting[target]; t != nil {
		t.Stop()
		delete(r.waiting, target)
	}
	r.mu.Unlock()
	if !r.Present(target) {
		return
	}
	if err := r.Set(target); err != nil {
		r.OnError(target, err)
		retry := r.Retry
		if retry == 0 {
			retry = registerRetry
		}
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.waiting == nil {
			r.waiting = map[uint64]*time.Timer{}
		}
		if t := r.waiting[target]; t != nil {
			t.Stop()
		}
		r.waiting[target] = time.AfterFunc(retry, func() { r.Register(target) })
	}
}
