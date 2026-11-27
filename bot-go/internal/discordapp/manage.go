package discordapp

import (
	"fmt"
	"log/slog"
	"strings"

	"github.com/disgoorg/disgo/discord"
	"github.com/disgoorg/disgo/events"
	"github.com/disgoorg/snowflake/v2"

	"discord-relay/bot-go/internal/store"
)

// Verwalter-Optionen komplett über Embeds: Knöpfe unter /relay (Benutzer verwalten, Serverfolgen), nur für den Verwalter
// in der DM. Die Berechtigung wird bei JEDER Aktion geprüft: die Nachrichten bleiben in Discord stehen.

const ownerNeeded = "Das darf nur der Verwalter des Bots."

const localUsers = "Dieser Bot läuft lokal in der Companion-App. Dort gibt es keine weiteren Benutzer."

func isManagement(customID string) bool { return strings.HasPrefix(customID, "users:") }

// guildDirectory sucht auf einem Server. Beides geht ohne die privilegierte Berechtigung „Server Members“.
type guildDirectory struct {
	app   *App
	guild snowflake.ID
}

func candidate(m discord.Member) Candidate {
	return Candidate{ID: m.User.ID.String(), Username: m.User.Username, Name: m.EffectiveName(), Bot: m.User.Bot}
}

func (d guildDirectory) Get(id string) (Candidate, bool) {
	user, err := snowflake.Parse(id)
	if err != nil {
		return Candidate{}, false
	}
	member, err := d.app.Client.Rest.GetMember(d.guild, user)
	if err != nil {
		return Candidate{}, false
	}
	return candidate(*member), true
}

func (d guildDirectory) Search(query string) ([]Candidate, error) {
	members, err := d.app.Client.Rest.SearchMembers(d.guild, query, 10)
	if err != nil {
		return nil, err
	}
	found := make([]Candidate, len(members))
	for i, m := range members {
		found[i] = candidate(m)
	}
	return found, nil
}

func (a *App) directories() []Directory {
	var ids []snowflake.ID
	for g := range a.Client.Caches.Guilds() {
		ids = append(ids, g.ID)
	}
	all := make([]Directory, len(ids))
	for i, id := range ids {
		all[i] = guildDirectory{a, id}
	}
	return all
}

func (a *App) usersView(view UsersView) Message { return UsersMessage(a.Access.List(), view) }

// allow schaltet frei und sagt, was dabei herauskam.
func (a *App) allow(c Candidate) string {
	if c.Bot {
		return "Bots lassen sich nicht freischalten."
	}
	result, err := a.Access.Add(c.ID, c.Username)
	switch {
	case err != nil:
		a.Log.Error("Freischalten", slog.Any("err", err))
		return "Das ließ sich nicht speichern."
	case result == store.Exists:
		return c.Name + " ist schon freigeschaltet."
	case result == store.Full:
		return fmt.Sprintf("Es sind höchstens %d Benutzer möglich.", store.MaxAllowed)
	}
	return c.Name + " ist freigeschaltet. Zum Koppeln schickt die Person dem Bot per DM /relay."
}

func (a *App) managementDenied(id, user string, guild *snowflake.ID) string {
	switch {
	case !a.Access.IsOwner(user):
		return ownerNeeded
	case guild != nil:
		return dmNeeded
	// alte Nachrichten aus dem Serverbetrieb behalten ihre Knöpfe
	case a.Config.Local && id != UsersFollow:
		return localUsers
	}
	return ""
}

func (a *App) onManageComponent(e *events.ComponentInteractionCreate) {
	id, user := e.Data.CustomID(), e.User().ID.String()
	what := "Verwaltung " + id
	if text := a.managementDenied(id, user, e.GuildID()); text != "" {
		a.report(what, e.CreateMessage(private(text)))
		return
	}
	switch id {
	case UsersOpen:
		a.report(what, e.UpdateMessage(a.usersView(UsersView{}).Update()))
	case UsersBack:
		a.report(what, e.UpdateMessage(a.Panel(user).Update()))
	case UsersAdd:
		a.report(what, e.Modal(AddUserModal()))
	case UsersFollow:
		a.report(what, a.Settings.ToggleFollowServers())
		a.report(what, e.UpdateMessage(a.Panel(user).Update()))
	case UsersRemove, UsersPick:
		values := e.StringSelectMenuInteractionData().Values
		if len(values) == 0 {
			return
		}
		chosen := values[0]
		if id == UsersRemove {
			name := chosen
			for _, u := range a.Access.List() {
				if u.ID == chosen {
					name = u.Name
				}
			}
			notice := "War schon entfernt."
			// erst antworten: das Abmelden kann auf das Verlassen des Sprachkanals warten
			if err := e.DeferUpdateMessage(); err != nil {
				a.report(what, err)
				return
			}
			if a.removeUser(chosen) {
				notice = name + " ist entfernt und abgemeldet."
			}
			a.edit(e.ApplicationID(), e.Token(), what, a.usersView(UsersView{Notice: notice}))
			return
		}
		if err := e.DeferUpdateMessage(); err != nil {
			a.report(what, err)
			return
		}
		// neu nachschlagen statt der Anzeige zu glauben: die Auswahl kann alt sein
		notice := "Diese Person ist auf keinem Server mit dem Bot."
		if exact, _, err := FindUsers(chosen, a.directories()); err == nil && exact != nil {
			notice = a.allow(*exact)
		}
		a.edit(e.ApplicationID(), e.Token(), what, a.usersView(UsersView{Notice: notice}))
	}
}

func (a *App) edit(application snowflake.ID, token, what string, m Message) {
	_, err := a.Client.Rest.UpdateInteractionResponse(application, token, m.Update())
	a.report(what, err)
}

func (a *App) onModal(e *events.ModalSubmitInteractionCreate) {
	if e.Data.CustomID != UsersModal {
		return
	}
	what := "Verwaltung " + UsersModal
	if text := a.managementDenied(e.Data.CustomID, e.User().ID.String(), e.GuildID()); text != "" {
		a.report(what, e.CreateMessage(private(text)))
		return
	}
	if err := e.DeferUpdateMessage(); err != nil { // die Suche kann länger als 3 s dauern
		a.report(what, err)
		return
	}
	view := UsersView{Notice: "Niemand gefunden. Gesucht wird unter den Mitgliedern der Server mit dem Bot; mit der Benutzer-ID klappt es sicher."}
	exact, candidates, err := FindUsers(e.Data.Text(UsersInput), a.directories())
	switch {
	case err != nil:
		a.Log.Error("Benutzersuche", slog.Any("err", err))
		view.Notice = "Die Suche ist fehlgeschlagen. Versuch es mit der Benutzer-ID."
	case exact != nil:
		view.Notice = a.allow(*exact)
	case len(candidates) > 0:
		view = UsersView{Notice: "Kein genauer Benutzername. Bitte wähle aus.", Candidates: candidates}
	}
	a.edit(e.ApplicationID(), e.Token(), what, a.usersView(view))
}
