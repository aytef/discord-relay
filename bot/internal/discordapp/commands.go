// Package discordapp ist alles, was Benutzer in Discord sehen: Befehle, Embeds, Verwaltung und Statusanzeige.
package discordapp

import (
	"sync"
	"time"

	"github.com/disgoorg/disgo/discord"
)

// Alles rund um die App geht global ein, weil nur globale Befehle in der DM mit dem Bot erscheinen. Alles rund um den
// Sprachkanal geht je Server ein: so ist es sofort da, auch auf einem gerade erst hinzugefügten Server.
func command(name, description string, contexts ...discord.InteractionContextType) discord.ApplicationCommandCreate {
	return discord.SlashCommandCreate{Name: name, Description: description, Contexts: contexts,
		IntegrationTypes: []discord.ApplicationIntegrationType{discord.ApplicationIntegrationTypeGuildInstall}}
}

const (
	inGuild = discord.InteractionContextTypeGuild
	botDM   = discord.InteractionContextTypeBotDM
)

// GlobalCommands: koppeln nur per DM, der Code taucht so nie auf einem Server auf.
var GlobalCommands = []discord.ApplicationCommandCreate{
	command("relay", "Status der App mit Knöpfen zum Koppeln und Entkoppeln", botDM),
	command("pair", "Einmalcode, um die Companion-App zu koppeln", botDM),
	command("unpair", "Gekoppelte App abmelden", botDM),
	command("status", "Zustand anzeigen", botDM, inGuild),
}

// GuildCommands rund um den Sprachkanal.
var GuildCommands = []discord.ApplicationCommandCreate{
	command("join", "Kommt in deinen Sprachkanal", inGuild),
	command("leave", "Verlässt den Sprachkanal", inGuild),
	command("test", "Spielt einen kurzen Testton", inGuild),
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
