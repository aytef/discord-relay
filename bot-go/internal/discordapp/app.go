package discordapp

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/disgoorg/disgo/bot"
	"github.com/disgoorg/disgo/discord"
	"github.com/disgoorg/disgo/events"
	"github.com/disgoorg/disgo/gateway"
	"github.com/disgoorg/snowflake/v2"

	"discord-relay/bot-go/internal/config"
	"discord-relay/bot-go/internal/store"
	"discord-relay/bot-go/internal/voice"
)

const (
	notAllowed = "Du darfst diesen Bot nicht benutzen."
	dmNeeded   = "Das geht nur in der Direktnachricht an mich."
	// ein Code oder Entkoppeln von hier würde die App abhängen, die den Bot gestartet hat; andere Geräte erreichen ihn nicht
	localPairing = "Dieser Bot läuft lokal in der Companion-App. Sie koppelt sich selbst."
)

// Relay ist, was die Oberfläche vom WebSocket-Relay braucht.
type Relay interface {
	Connected(user string) bool
	Disconnect(user string)
}

// App verbindet Discord mit Speicher, Sprachkanal und Relay.
type App struct {
	Client    *bot.Client
	Config    config.Config
	Access    *store.Access
	Pairing   *store.Pairing
	Settings  *store.Settings
	Arbiter   *voice.Arbiter
	Transport *voice.Disgo
	Relay     Relay
	Log       *slog.Logger
	// TestTone liefert die Pakete für /test.
	TestTone func() [][]byte

	mu        sync.Mutex
	notices   map[string]*PairingNotice
	registrar *Registrar
	presence  *Presence
}

// Invite ist der Link, mit dem man den Bot einem Server hinzufügt.
func Invite(application snowflake.ID) string {
	return fmt.Sprintf("https://discord.com/oauth2/authorize?client_id=%s&scope=bot%%20applications.commands&permissions=3146752", application)
}

// Servers: auf so vielen Servern ist der Bot.
func (a *App) Servers() int { return a.Client.Caches.GuildsLen() }

// ── Sprachkanäle ──

// Channel beschreibt einen Sprachkanal samt der Frage, ob der Bot hineindarf.
func (a *App) Channel(guild, id snowflake.ID) voice.Channel {
	c := voice.Channel{GuildID: guild, ID: id, Name: id.String(), GuildName: guild.String(), Joinable: true}
	if g, ok := a.Client.Caches.Guild(guild); ok {
		c.GuildName = g.Name
	}
	channel, ok := a.Client.Caches.Channel(id)
	if !ok {
		return c
	}
	c.Name = channel.Name()
	if self, ok := a.Client.Caches.SelfMember(guild); ok {
		permissions := a.Client.Caches.MemberPermissionsInChannel(channel, self)
		c.Joinable = permissions.Has(discord.PermissionViewChannel, discord.PermissionConnect)
	}
	return c
}

// ChannelOf sucht auf allen Servern des Bots; ein Konto ist immer nur in einem Sprachkanal.
func (a *App) ChannelOf(user string) (voice.Channel, bool) {
	id, err := snowflake.Parse(user)
	if err != nil {
		return voice.Channel{}, false
	}
	var guilds []snowflake.ID
	for g := range a.Client.Caches.Guilds() {
		guilds = append(guilds, g.ID)
	}
	for _, guild := range guilds {
		if state, ok := a.Client.Caches.VoiceState(guild, id); ok && state.ChannelID != nil {
			return a.Channel(guild, *state.ChannelID), true
		}
	}
	return voice.Channel{}, false
}

func (a *App) onVoiceState(e *events.GuildVoiceStateUpdate) {
	state := e.VoiceState
	if state.UserID == a.Client.ApplicationID {
		a.Transport.SelfState(state.GuildID, state.ChannelID != nil)
		return
	}
	old := e.OldVoiceState.ChannelID
	if state.ChannelID == nil || (old != nil && *old == *state.ChannelID) {
		return
	}
	user, channel := state.UserID.String(), a.Channel(state.GuildID, *state.ChannelID)
	// nie im Ereignis-Thread beitreten: dort kommt auch die Bestätigung an, auf die der Beitritt wartet
	go func() {
		if err := a.Arbiter.Follow(context.Background(), user, channel); err != nil {
			a.Log.Error("Nachfolgen nicht möglich", slog.Any("err", err))
		}
	}()
}

// ── Kopplung ──

func (a *App) noticeFor(user string) *PairingNotice {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.notices == nil {
		a.notices = map[string]*PairingNotice{}
	}
	n := a.notices[user]
	if n == nil {
		n = &PairingNotice{
			Direct: func() error {
				id, err := snowflake.Parse(user)
				if err != nil {
					return err
				}
				dm, err := a.Client.Rest.CreateDMChannel(id)
				if err != nil {
					return err
				}
				_, err = a.Client.Rest.CreateMessage(dm.ID(), PairedMessage(time.Now()).Create(false))
				return err
			},
			OnError: func(err error) { a.Log.Error("Bestätigung des Koppelns", slog.Any("err", err)) },
		}
		a.notices[user] = n
	}
	return n
}

// OnPaired: eine App hat ihren Code eingelöst. Lokal koppelt sie sich bei jedem Start selbst: dann keine Nachricht.
func (a *App) OnPaired(user string) {
	if !a.Config.Local {
		a.noticeFor(user).Send()
	}
}

func (a *App) rememberForNotice(user string, application snowflake.ID, token string) {
	a.noticeFor(user).Remember(func() error {
		_, err := a.Client.Rest.CreateFollowupMessage(application, token, PairedMessage(time.Now()).Create(true))
		return err
	})
}

func (a *App) newPairing(user string) Message {
	return PairingMessage(a.Pairing.CreateCode(user), time.Now().Add(store.CodeTTL), a.Config.PublicURL)
}

// Panel ist der Stand für diesen Benutzer.
func (a *App) Panel(user string) Message {
	return RelayPanel(RelayState{
		Status: a.Arbiter.Status(user), Paired: a.Pairing.Paired(user), Connected: a.Relay.Connected(user),
		Sending: a.Arbiter.Sending(user), BusyBy: a.Arbiter.BusyBy(user),
		Manager: a.Access.IsOwner(user), FollowServers: a.Settings.FollowServers(), Local: a.Config.Local,
		Invite: Invite(a.Client.ApplicationID),
	}, time.Now())
}

// unpair meldet ab und sagt, ob es etwas abzumelden gab.
func (a *App) unpair(user string) Message {
	was := a.Pairing.Paired(user)
	if err := a.Pairing.Revoke(user); err != nil {
		a.Log.Error("Entkoppeln", slog.Any("err", err))
	}
	a.Relay.Disconnect(user)
	return UnpairedMessage(was)
}

// removeUser entzieht die Freischaltung; danach ist nichts mehr übrig, womit der Benutzer senden könnte.
func (a *App) removeUser(user string) bool {
	removed, err := a.Access.Remove(user)
	if err != nil {
		a.Log.Error("Freischaltung entfernen", slog.Any("err", err))
		return false
	}
	if !removed {
		return false
	}
	a.unpair(user)
	a.Arbiter.Release(user)
	a.mu.Lock()
	delete(a.notices, user)
	a.mu.Unlock()
	return true
}

// ── Befehle ──

func private(text string) discord.MessageCreate {
	return discord.MessageCreate{Content: text, Flags: discord.MessageFlagEphemeral, AllowedMentions: nobody()}
}

func (a *App) report(what string, err error) {
	if err != nil {
		a.Log.Error(what, slog.Any("err", err))
	}
}

func (a *App) onCommand(e *events.ApplicationCommandInteractionCreate) {
	user, name := e.User().ID.String(), e.SlashCommandInteractionData().CommandName()
	reply := func(text string) { a.report("Antwort auf /"+name, e.CreateMessage(private(text))) }
	send := func(m Message) { a.report("Antwort auf /"+name, e.CreateMessage(m.Create(true))) }
	switch {
	case !a.Access.Has(user): // wer koppeln darf, darf über den Bot Ton senden
		reply(notAllowed)
		return
	// zusätzlich zur Beschränkung beim Eintragen: Discord zeigt alte Befehle noch eine Weile an
	case DMOnly[name] && e.GuildID() != nil:
		reply(dmNeeded)
		return
	case a.Config.Local && (name == "pair" || name == "unpair"):
		reply(localPairing)
		return
	}
	switch name {
	case "relay":
		send(a.Panel(user))
	case "pair":
		a.rememberForNotice(user, e.ApplicationID(), e.Token())
		send(a.newPairing(user))
	case "unpair":
		send(a.unpair(user))
	case "status":
		reply(a.statusLine(user))
	case "join", "leave", "test":
		if err := e.DeferCreateMessage(true); err != nil { // Beitreten kann länger als 3 s dauern
			a.report("Antwort auf /"+name, err)
			return
		}
		text, err := a.voiceCommand(name, user)
		if err != nil {
			a.Log.Error("/"+name, slog.Any("err", err))
			text = "Fehler: " + err.Error()
		}
		_, err = a.Client.Rest.UpdateInteractionResponse(e.ApplicationID(), e.Token(), discord.MessageUpdate{Content: &text, AllowedMentions: nobody()})
		a.report("Antwort auf /"+name, err)
	}
}

func (a *App) statusLine(user string) string {
	s := a.Arbiter.Status(user)
	channel := "keiner"
	if s.Channel != nil {
		channel = *s.Channel
	}
	text := fmt.Sprintf("Kanal: %s · App gekoppelt: %s · sendet: %s · Puffer: %d · verworfen: %d · Aussetzer: %d",
		channel, yesNo(a.Pairing.Paired(user)), yesNo(a.Arbiter.Sending(user)), s.Buffered, s.Dropped, s.Underruns)
	if other := a.Arbiter.BusyBy(user); other != "" {
		text += " · belegt von <@" + other + ">"
	}
	return text
}

func (a *App) voiceCommand(name, user string) (string, error) {
	switch name {
	case "leave":
		return "Bin raus.", a.Arbiter.Leave(user)
	case "join":
		channel, err := a.Arbiter.Join(context.Background(), user)
		return "Bin in „" + channel.Name + "“.", err
	}
	if a.Arbiter.Sending(user) {
		return "", errors.New("Gerade sendet deine App. Stoppe sie für den Testton.")
	}
	if err := a.Arbiter.Start(context.Background(), user); err != nil {
		return "", err
	}
	go a.playTone(user)
	return "Testton läuft (tief, dann hoch).", nil
}

// playTone liefert im Takt zu wie die App, damit auch der Puffer mitgeprüft wird.
func (a *App) playTone(user string) {
	frames, next, began := a.TestTone(), 0, time.Now()
	ticker := time.NewTicker(voice.FrameMS * time.Millisecond)
	defer ticker.Stop()
	for next < len(frames) {
		for next < len(frames) && time.Duration(next*voice.FrameMS)*time.Millisecond <= time.Since(began)+100*time.Millisecond {
			a.Arbiter.Push(user, frames[next])
			next++
		}
		<-ticker.C
	}
	time.Sleep(600 * time.Millisecond)
	a.Arbiter.Stop(user)
}

// onComponent bedient Knöpfe und Menüs. Berechtigung wird bei JEDEM Klick geprüft: Nachrichten bleiben stehen.
func (a *App) onComponent(e *events.ComponentInteractionCreate) {
	id, user := e.Data.CustomID(), e.User().ID.String()
	if isManagement(id) {
		a.onManageComponent(e)
		return
	}
	refuse := func(text string) { a.report("Knopf "+id, e.CreateMessage(private(text))) }
	switch {
	case !a.Access.Has(user):
		refuse(notAllowed)
	case e.GuildID() != nil:
		refuse(dmNeeded)
	case a.Config.Local && (id == ButtonPair || id == ButtonUnpair):
		refuse(localPairing)
	case id == ButtonPair:
		a.rememberForNotice(user, e.ApplicationID(), e.Token())
		a.report("Knopf "+id, e.CreateMessage(a.newPairing(user).Create(true)))
	case id == ButtonShow: // als eigene Nachricht, damit die Bestätigung stehen bleibt
		a.report("Knopf "+id, e.CreateMessage(a.Panel(user).Create(true)))
	case id == ButtonRefresh:
		a.report("Knopf "+id, e.UpdateMessage(a.Panel(user).Update()))
	case id == ButtonUnpair:
		result := a.unpair(user)
		a.report("Knopf "+id, e.UpdateMessage(a.Panel(user).Update())) // das Panel zeigt gleich den neuen Stand
		_, err := a.Client.Rest.CreateFollowupMessage(e.ApplicationID(), e.Token(), result.Create(true))
		a.report("Knopf "+id, err)
	}
}

// ── Anmeldung, Befehle eintragen, Statusanzeige ──

// Listeners liefert alle Ereignis-Empfänger. onReady wird bei der ersten Anmeldung aufgerufen, onServers, wenn sich die
// Zahl der Server ändert. Setup muss vorher gelaufen sein.
func (a *App) Listeners(onReady func(event *events.Ready), onServers func()) []bot.EventListener {
	var once sync.Once
	return []bot.EventListener{
		bot.NewListenerFunc(func(e *events.Ready) {
			a.presence.Reset()
			once.Do(func() {
				go a.registrar.Register(0)
				go a.keepPresence()
				onReady(e)
			})
		}),
		bot.NewListenerFunc(func(e *events.Resumed) { a.presence.Reset() }),
		bot.NewListenerFunc(func(e *events.GuildReady) { go a.registrar.Register(uint64(e.GuildID)) }),
		bot.NewListenerFunc(func(e *events.GuildJoin) {
			go a.registrar.Register(uint64(e.GuildID))
			onServers()
		}),
		bot.NewListenerFunc(func(e *events.GuildLeave) { onServers() }),
		bot.NewListenerFunc(a.onVoiceState),
		bot.NewListenerFunc(func(e *events.ApplicationCommandInteractionCreate) { go a.onCommand(e) }),
		bot.NewListenerFunc(func(e *events.ComponentInteractionCreate) { go a.onComponent(e) }),
		bot.NewListenerFunc(func(e *events.ModalSubmitInteractionCreate) { go a.onModal(e) }),
	}
}

// Setup bereitet das Eintragen der Befehle und die Statusanzeige vor.
func (a *App) Setup() {
	a.registrar = &Registrar{
		Set: func(target uint64) error {
			if target == 0 {
				_, err := a.Client.Rest.SetGlobalCommands(a.Client.ApplicationID, GlobalCommands)
				return err
			}
			_, err := a.Client.Rest.SetGuildCommands(a.Client.ApplicationID, snowflake.ID(target), GuildCommands)
			return err
		},
		Present: func(target uint64) bool {
			if target == 0 {
				return true
			}
			_, ok := a.Client.Caches.Guild(snowflake.ID(target))
			return ok
		},
		OnError: func(target uint64, err error) {
			where := "global"
			if target != 0 {
				where = fmt.Sprintf("Server %d", target)
			}
			a.Log.Error(fmt.Sprintf("Slash-Befehle (%s) nicht eingetragen. Bot mit diesem Link (neu) einladen: %s Nächster Versuch in 60 s.", where, Invite(a.Client.ApplicationID)), slog.Any("err", err))
		},
	}
	names := map[string]string{}
	var namesMu sync.Mutex
	a.presence = &Presence{
		Occupant: a.Arbiter.Occupant,
		NameOf: func(user string) (string, error) {
			namesMu.Lock()
			defer namesMu.Unlock()
			if name := names[user]; name != "" {
				return name, nil
			}
			id, err := snowflake.Parse(user)
			if err != nil {
				return "", err
			}
			found, err := a.Client.Rest.GetUser(id)
			if err != nil {
				return "", err
			}
			names[user] = found.EffectiveName()
			return names[user], nil
		},
		Apply: func(status discord.OnlineStatus, text string) error {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			return a.Client.SetPresence(ctx, gateway.WithOnlineStatus(status), gateway.WithCustomActivity(text))
		},
	}
}

func (a *App) keepPresence() {
	for ; ; time.Sleep(3 * time.Second) {
		a.report("Statusanzeige", a.presence.Update())
	}
}
