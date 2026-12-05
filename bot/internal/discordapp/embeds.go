package discordapp

import (
	"fmt"
	"strings"
	"time"

	"github.com/disgoorg/disgo/discord"

	"discord-relay/bot/internal/i18n"
	"discord-relay/bot/internal/store"
	"discord-relay/bot/internal/voice"
)

const (
	accent = 0x6a4fd0 // Lila aus dem Theme der App
	// wie die Punkte am Tray-Symbol der App
	green, yellow, red = 0x22c55e, 0xfacc15, 0xef4444
)

// Kennungen der Knöpfe. Sie wirken auch an Nachrichten, die vor einem Neustart des Bots verschickt wurden.
const (
	ButtonPair    = "relay:pair"
	ButtonUnpair  = "relay:unpair"
	ButtonRefresh = "relay:refresh"
	ButtonShow    = "relay:show"
)

// Kennungen der Verwalter-Optionen (nur für den Verwalter).
const (
	UsersOpen   = "users:open"
	UsersAdd    = "users:add"
	UsersRemove = "users:remove"
	UsersPick   = "users:pick"
	UsersBack   = "users:back"
	UsersFollow = "users:follow"
	UsersModal  = "users:modal"
	UsersInput  = "users:input"
)

// Message ist eine Nachricht aus Embeds und Bedienelementen, zum Senden oder zum Ändern einer bestehenden.
type Message struct {
	Embeds     []discord.Embed
	Components []discord.LayoutComponent
}

// nobody: Nennungen werden angezeigt, benachrichtigen aber niemanden.
func nobody() *discord.AllowedMentions {
	return &discord.AllowedMentions{Parse: []discord.AllowedMentionType{}}
}

// Create macht daraus eine neue Nachricht.
func (m Message) Create(ephemeral bool) discord.MessageCreate {
	create := discord.MessageCreate{Embeds: m.Embeds, Components: m.Components, AllowedMentions: nobody()}
	if ephemeral {
		create.Flags = discord.MessageFlagEphemeral
	}
	return create
}

// Update ersetzt Embeds und Bedienelemente.
func (m Message) Update() discord.MessageUpdate {
	components := m.Components
	if components == nil {
		components = []discord.LayoutComponent{}
	}
	embeds := m.Embeds
	return discord.MessageUpdate{Embeds: &embeds, Components: &components, AllowedMentions: nobody()}
}

func field(name, value string, inline bool) discord.EmbedField {
	return discord.EmbedField{Name: name, Value: value, Inline: &inline}
}

// als Codeblock: Discord bietet dann einen Knopf zum Kopieren an
func block(text string) string { return "```\n" + text + "\n```" }

// PairingMessage is the reply to /pair. Discord itself shows "in 5 minutes" from the expiry time and counts down.
func PairingMessage(l i18n.Lang, code string, expires time.Time, publicURL string) Message {
	var fields []discord.EmbedField
	if publicURL != "" {
		fields = append(fields, field(l.T("pairing.serverAddress"), block(publicURL), false))
	}
	fields = append(fields, field(l.T("pairing.code"), block(code), false), field(l.T("pairing.valid"), l.T("pairing.expires", "time", fmt.Sprint(expires.Unix())), false))
	return Message{Embeds: []discord.Embed{{Color: accent, Title: l.T("pairing.title"), Description: l.T("pairing.description"),
		Fields: fields, Footer: &discord.EmbedFooter{Text: l.T("pairing.footer")}}}}
}

// RelayState ist, was das Panel zeigt.
type RelayState struct {
	voice.Status
	Paired, Connected, Sending bool
	// BusyBy: wer sonst gerade sendet (Benutzer-Kennung)
	BusyBy string
	// Manager zeigt dem Verwalter seine Optionen
	Manager, FollowServers bool
	// Local: läuft in der Companion-App; sie koppelt sich selbst, und andere Geräte erreichen den Bot nicht
	Local bool
	// Invite: Link, mit dem der Verwalter den Bot auf weitere Server holt (lokal bietet das die App an)
	Invite string
}

func yesNo(l i18n.Lang, v bool) string {
	if v {
		return l.T("yes")
	}
	return l.T("no")
}

func truncate(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

// RelayPanel is the reply to /relay: the state at a glance, below it pair, unpair and refresh.
func RelayPanel(l i18n.Lang, s RelayState, now time.Time) Message {
	color, summary := yellow, l.T("panel.summary.disconnected")
	switch {
	case !s.Paired:
		color, summary = red, l.T("panel.summary.notPaired")
	case s.Connected:
		color, summary = green, l.T("panel.summary.connected")
	}
	channel := "–"
	if s.Channel != nil && *s.Channel != "" {
		channel = truncate(*s.Channel, 100)
	}
	mode := l.T("panel.mode.server")
	if s.Local {
		mode = l.T("panel.mode.local")
	}
	fields := []discord.EmbedField{field(l.T("panel.mode"), mode, true), field(l.T("panel.paired"), yesNo(l, s.Paired), true), field(l.T("panel.appConnected"), yesNo(l, s.Connected), true),
		field(l.T("panel.sending"), yesNo(l, s.Sending), true), field(l.T("panel.voiceChannel"), channel, true)}
	if s.BusyBy != "" {
		fields = append(fields, field(l.T("panel.busyBy"), "<@"+s.BusyBy+">", true))
	}
	if s.Sending {
		fields = append(fields, field(l.T("panel.buffer"), fmt.Sprintf("%d ms", s.Buffered*voice.FrameMS), true),
			field(l.T("panel.dropouts"), fmt.Sprintf("%d · %d", s.Underruns, s.Dropped), true))
	}
	pairLabel := l.T("panel.btn.pair")
	if s.Paired {
		pairLabel = l.T("panel.btn.repair")
	}
	var own []discord.InteractiveComponent
	if !s.Local {
		own = append(own, discord.NewPrimaryButton(pairLabel, ButtonPair), discord.NewDangerButton(l.T("panel.btn.unpair"), ButtonUnpair).WithDisabled(!s.Paired))
	}
	rows := []discord.LayoutComponent{discord.NewActionRow(append(own, discord.NewSecondaryButton(l.T("panel.btn.refresh"), ButtonRefresh))...)}
	if s.Manager {
		state, follow := l.T("panel.off"), discord.NewSuccessButton(l.T("panel.btn.followOn"), UsersFollow)
		if s.FollowServers {
			state, follow = l.T("panel.on"), discord.NewSecondaryButton(l.T("panel.btn.followOff"), UsersFollow)
		}
		fields = append(fields, field(l.T("panel.followServers"), state, true))
		// its own row: the manager options are kept apart from the buttons everybody has
		var options []discord.InteractiveComponent
		if !s.Local {
			options = append(options, discord.NewSecondaryButton(l.T("panel.btn.users"), UsersOpen))
		}
		options = append(options, follow)
		// a link button only opens the address: it has no id and triggers nothing at the bot
		if !s.Local && s.Invite != "" {
			options = append(options, discord.NewLinkButton(l.T("panel.btn.invite"), s.Invite))
		}
		rows = append(rows, discord.NewActionRow(options...))
	}
	return Message{Embeds: []discord.Embed{{Color: color, Title: l.T("panel.title"),
		Description: fmt.Sprintf("%s\n%s", summary, l.T("panel.asOf", "time", fmt.Sprint(now.Unix()))), Fields: fields}}, Components: rows}
}

// UnpairedMessage nach dem Entkoppeln.
func UnpairedMessage(l i18n.Lang, wasPaired bool) Message {
	title, text := l.T("unpaired.nothing.title"), l.T("unpaired.nothing.text")
	if wasPaired {
		title, text = l.T("unpaired.done.title"), l.T("unpaired.done.text")
	}
	return Message{Embeds: []discord.Embed{{Color: red, Title: title, Description: text}}}
}

// PairedMessage as soon as the app has redeemed the code.
func PairedMessage(l i18n.Lang, now time.Time) Message {
	return Message{
		Embeds: []discord.Embed{{Color: green, Title: l.T("paired.title"),
			Description: l.T("paired.description"),
			Footer:      &discord.EmbedFooter{Text: l.T("paired.footer")}, Timestamp: &now}},
		Components: []discord.LayoutComponent{discord.NewActionRow(discord.NewPrimaryButton(l.T("paired.btn.show"), ButtonShow))},
	}
}

// UsersView ergänzt die Benutzerverwaltung.
type UsersView struct {
	Notice     string      // Ergebnis der letzten Aktion
	Candidates []Candidate // Treffer, aus denen der Verwalter wählen muss
}

func menu(id, placeholder string, ids, labels []string) discord.LayoutComponent {
	options := make([]discord.StringSelectMenuOption, len(ids))
	for i := range ids {
		options[i] = discord.NewStringSelectMenuOption(truncate(labels[i], 100), ids[i]).WithDescription(ids[i])
	}
	return discord.NewActionRow(discord.NewStringSelectMenu(id, placeholder, options...))
}

// UsersMessage ist die Benutzerverwaltung: wer freigeschaltet ist, Hinzufügen, Entfernen und zurück zum Status.
func UsersMessage(l i18n.Lang, users []store.AllowedUser, view UsersView) Message {
	list := l.T("users.none")
	if len(users) > 0 {
		lines := make([]string, len(users))
		for i, u := range users {
			lines[i] = fmt.Sprintf("• <@%s> (%s)", u.ID, u.Name)
		}
		list = strings.Join(lines, "\n")
	}
	text := list + "\n\n" + l.T("users.managerAlways")
	if view.Notice != "" {
		text += "\n\n**" + view.Notice + "**"
	}
	var rows []discord.LayoutComponent
	if len(view.Candidates) > 0 {
		var ids, labels []string
		for _, c := range view.Candidates {
			ids, labels = append(ids, c.ID), append(labels, fmt.Sprintf("%s (%s)", c.Name, c.Username))
		}
		rows = append(rows, menu(UsersPick, l.T("users.pickPlaceholder"), ids, labels))
	}
	if len(users) > 0 {
		var ids, labels []string
		for _, u := range users {
			ids, labels = append(ids, u.ID), append(labels, u.Name)
		}
		rows = append(rows, menu(UsersRemove, l.T("users.removePlaceholder"), ids, labels))
	}
	rows = append(rows, discord.NewActionRow(
		discord.NewPrimaryButton(l.T("users.btn.add"), UsersAdd).WithDisabled(len(users) >= store.MaxAllowed),
		discord.NewSecondaryButton(l.T("users.btn.back"), UsersBack),
	))
	return Message{Embeds: []discord.Embed{{Color: accent, Title: l.T("users.title"), Description: text,
		Footer: &discord.EmbedFooter{Text: l.T("users.count", "n", fmt.Sprint(len(users)), "max", fmt.Sprint(store.MaxAllowed))}}}, Components: rows}
}

// AddUserModal ist das Eingabefenster hinter „Hinzufügen“.
func AddUserModal(l i18n.Lang) discord.ModalCreate {
	input := discord.NewShortTextInput(UsersInput).WithRequired(true).WithMaxLength(40).WithPlaceholder(l.T("users.modal.placeholder"))
	return discord.NewModalCreate(UsersModal, l.T("users.modal.title"),
		discord.NewLabel(l.T("users.modal.label"), input).WithDescription(l.T("users.modal.description")))
}
