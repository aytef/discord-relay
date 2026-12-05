package discordapp

import (
	"fmt"
	"log/slog"
	"strings"

	"github.com/disgoorg/disgo/discord"
	"github.com/disgoorg/disgo/events"
	"github.com/disgoorg/snowflake/v2"

	"discord-relay/bot/internal/i18n"
	"discord-relay/bot/internal/store"
)

// Verwalter-Optionen komplett über Embeds: Knöpfe unter /relay (Benutzer verwalten, Serverfolgen), nur für den Verwalter
// in der DM. Die Berechtigung wird bei JEDER Aktion geprüft: die Nachrichten bleiben in Discord stehen.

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

func (a *App) usersView(l i18n.Lang, view UsersView) Message {
	return UsersMessage(l, a.Access.List(), view)
}

// allow allows a user and says what came of it.
func (a *App) allow(l i18n.Lang, c Candidate) string {
	if c.Bot {
		return l.T("users.notice.bot")
	}
	result, err := a.Access.Add(c.ID, c.Username)
	switch {
	case err != nil:
		a.Log.Error("allow", slog.Any("err", err))
		return l.T("users.notice.saveFailed")
	case result == store.Exists:
		return l.T("users.notice.exists", "name", c.Name)
	case result == store.Full:
		return l.T("users.notice.full", "max", fmt.Sprint(store.MaxAllowed))
	}
	return l.T("users.notice.allowed", "name", c.Name)
}

func (a *App) managementDenied(l i18n.Lang, id, user string, guild *snowflake.ID) string {
	switch {
	case !a.Access.IsOwner(user):
		return l.T("deny.ownerNeeded")
	case guild != nil:
		return l.T("deny.dmNeeded")
	// alte Nachrichten aus dem Serverbetrieb behalten ihre Knöpfe
	case a.Config.Local && id != UsersFollow:
		return l.T("deny.localUsers")
	}
	return ""
}

func (a *App) onManageComponent(e *events.ComponentInteractionCreate) {
	id, user := e.Data.CustomID(), e.User().ID.String()
	l := a.langOf(user, e.Locale())
	what := "management " + id
	if text := a.managementDenied(l, id, user, e.GuildID()); text != "" {
		a.report(what, e.CreateMessage(private(text)))
		return
	}
	switch id {
	case UsersOpen:
		a.report(what, e.UpdateMessage(a.usersView(l, UsersView{}).Update()))
	case UsersBack:
		a.report(what, e.UpdateMessage(a.Panel(user, l).Update()))
	case UsersAdd:
		a.report(what, e.Modal(AddUserModal(l)))
	case UsersFollow:
		a.report(what, a.Settings.ToggleFollowServers())
		a.report(what, e.UpdateMessage(a.Panel(user, l).Update()))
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
			notice := l.T("users.notice.alreadyRemoved")
			// erst antworten: das Abmelden kann auf das Verlassen des Sprachkanals warten
			if err := e.DeferUpdateMessage(); err != nil {
				a.report(what, err)
				return
			}
			if a.removeUser(chosen) {
				notice = l.T("users.notice.removed", "name", name)
			}
			a.edit(e.ApplicationID(), e.Token(), what, a.usersView(l, UsersView{Notice: notice}))
			return
		}
		if err := e.DeferUpdateMessage(); err != nil {
			a.report(what, err)
			return
		}
		// neu nachschlagen statt der Anzeige zu glauben: die Auswahl kann alt sein
		notice := l.T("users.notice.notOnServer")
		if exact, _, err := FindUsers(chosen, a.directories()); err == nil && exact != nil {
			notice = a.allow(l, *exact)
		}
		a.edit(e.ApplicationID(), e.Token(), what, a.usersView(l, UsersView{Notice: notice}))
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
	user := e.User().ID.String()
	l := a.langOf(user, e.Locale())
	what := "management " + UsersModal
	if text := a.managementDenied(l, e.Data.CustomID, user, e.GuildID()); text != "" {
		a.report(what, e.CreateMessage(private(text)))
		return
	}
	if err := e.DeferUpdateMessage(); err != nil { // the search can take longer than 3 s
		a.report(what, err)
		return
	}
	view := UsersView{Notice: l.T("users.notice.nobody")}
	exact, candidates, err := FindUsers(e.Data.Text(UsersInput), a.directories())
	switch {
	case err != nil:
		a.Log.Error("user search", slog.Any("err", err))
		view.Notice = l.T("users.notice.searchFailed")
	case exact != nil:
		view.Notice = a.allow(l, *exact)
	case len(candidates) > 0:
		view = UsersView{Notice: l.T("users.notice.choose"), Candidates: candidates}
	}
	a.edit(e.ApplicationID(), e.Token(), what, a.usersView(l, view))
}
