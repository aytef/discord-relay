package discordapp

import (
	"fmt"
	"strings"
	"time"

	"github.com/disgoorg/disgo/discord"

	"discord-relay/bot-go/internal/store"
	"discord-relay/bot-go/internal/voice"
)

const (
	accent = 0x6a4fd0 // Lila aus dem Theme der App
	// wie die Punkte am Tray-Symbol der App
	green, yellow, red = 0x22c55e, 0xfacc15, 0xef4444
)

// Variant steht unter dem Status: welche Variante des Bots läuft, sieht man sonst nicht (siehe bot-bun).
const Variant = "Bot: Go-Variante"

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

// PairingMessage ist die Antwort auf /pair. Discord zeigt aus expires selbst „in 5 Minuten“ und zählt herunter.
func PairingMessage(code string, expires time.Time, publicURL string) Message {
	var fields []discord.EmbedField
	if publicURL != "" {
		fields = append(fields, field("Server-Adresse", block(publicURL), false))
	}
	fields = append(fields, field("Code", block(code), false), field("Gültig", fmt.Sprintf("Läuft <t:%d:R> ab und gilt nur einmal.", expires.Unix()), false))
	return Message{Embeds: []discord.Embed{{Color: accent, Title: "Companion-App koppeln", Description: "Gib diese Angaben in der App ein.",
		Fields: fields, Footer: &discord.EmbedFooter{Text: "Eine bisher gekoppelte App wird beim Einlösen abgemeldet."}}}}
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

func yesNo(v bool) string {
	if v {
		return "ja"
	}
	return "nein"
}

func truncate(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

// RelayPanel ist die Antwort auf /relay: Zustand auf einen Blick, darunter Koppeln, Entkoppeln und Aktualisieren.
func RelayPanel(s RelayState, now time.Time) Message {
	color, summary := yellow, "Gekoppelt, aber die App ist gerade nicht verbunden."
	switch {
	case !s.Paired:
		color, summary = red, "Keine App gekoppelt."
	case s.Connected:
		color, summary = green, "Die App ist verbunden."
	}
	channel := "–"
	if s.Channel != nil && *s.Channel != "" {
		channel = truncate(*s.Channel, 100)
	}
	mode := "Über einen Server"
	if s.Local {
		mode = "Lokal in der Companion-App"
	}
	fields := []discord.EmbedField{field("Betrieb", mode, true), field("Gekoppelt", yesNo(s.Paired), true), field("App verbunden", yesNo(s.Connected), true),
		field("Sendet", yesNo(s.Sending), true), field("Sprachkanal", channel, true)}
	if s.BusyBy != "" {
		fields = append(fields, field("Bot belegt von", "<@"+s.BusyBy+">", true))
	}
	if s.Sending {
		fields = append(fields, field("Puffer", fmt.Sprintf("%d ms", s.Buffered*voice.FrameMS), true),
			field("Aussetzer · verworfen", fmt.Sprintf("%d · %d", s.Underruns, s.Dropped), true))
	}
	pairLabel := "Koppeln"
	if s.Paired {
		pairLabel = "Neu koppeln"
	}
	var own []discord.InteractiveComponent
	if !s.Local {
		own = append(own, discord.NewPrimaryButton(pairLabel, ButtonPair), discord.NewDangerButton("Entkoppeln", ButtonUnpair).WithDisabled(!s.Paired))
	}
	rows := []discord.LayoutComponent{discord.NewActionRow(append(own, discord.NewSecondaryButton("Aktualisieren", ButtonRefresh))...)}
	if s.Manager {
		state, follow := "aus", discord.NewSuccessButton("Serverfolgen einschalten", UsersFollow)
		if s.FollowServers {
			state, follow = "an", discord.NewSecondaryButton("Serverfolgen ausschalten", UsersFollow)
		}
		fields = append(fields, field("Serverfolgen", state, true))
		// eigene Reihe: so sind die Verwalter-Optionen von den eigenen Knöpfen getrennt
		var options []discord.InteractiveComponent
		if !s.Local {
			options = append(options, discord.NewSecondaryButton("Benutzer verwalten", UsersOpen))
		}
		options = append(options, follow)
		// ein Link-Knopf öffnet nur die Adresse: er hat keine Kennung und löst beim Bot nichts aus
		if !s.Local && s.Invite != "" {
			options = append(options, discord.NewLinkButton("Bot einladen", s.Invite))
		}
		rows = append(rows, discord.NewActionRow(options...))
	}
	return Message{Embeds: []discord.Embed{{Color: color, Title: "Relay-Status",
		Description: fmt.Sprintf("%s\nStand: <t:%d:T>", summary, now.Unix()), Fields: fields,
		Footer: &discord.EmbedFooter{Text: Variant}}}, Components: rows}
}

// UnpairedMessage nach dem Entkoppeln.
func UnpairedMessage(wasPaired bool) Message {
	title, text := "Keine App gekoppelt", "Es gab nichts abzumelden. Zum Koppeln: /pair"
	if wasPaired {
		title, text = "App entkoppelt", "Die App wurde abgemeldet und kann nichts mehr senden. Zum erneuten Koppeln: /pair"
	}
	return Message{Embeds: []discord.Embed{{Color: red, Title: title, Description: text}}}
}

// PairedMessage, sobald die App den Code eingelöst hat.
func PairedMessage(now time.Time) Message {
	return Message{
		Embeds: []discord.Embed{{Color: green, Title: "App erfolgreich gekoppelt",
			Description: "Die Companion-App ist verbunden. Tritt einem Sprachkanal bei und drücke in der App auf Start.",
			Footer:      &discord.EmbedFooter{Text: "Warst du das nicht? Mit /unpair sofort abmelden."}, Timestamp: &now}},
		Components: []discord.LayoutComponent{discord.NewActionRow(discord.NewPrimaryButton("Relay-Status anzeigen", ButtonShow))},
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
func UsersMessage(users []store.AllowedUser, view UsersView) Message {
	list := "Außer dir ist niemand freigeschaltet."
	if len(users) > 0 {
		lines := make([]string, len(users))
		for i, u := range users {
			lines[i] = fmt.Sprintf("• <@%s> (%s)", u.ID, u.Name)
		}
		list = strings.Join(lines, "\n")
	}
	text := list + "\n\nDu als Verwalter darfst immer."
	if view.Notice != "" {
		text += "\n\n**" + view.Notice + "**"
	}
	var rows []discord.LayoutComponent
	if len(view.Candidates) > 0 {
		var ids, labels []string
		for _, c := range view.Candidates {
			ids, labels = append(ids, c.ID), append(labels, fmt.Sprintf("%s (%s)", c.Name, c.Username))
		}
		rows = append(rows, menu(UsersPick, "Wen freischalten?", ids, labels))
	}
	if len(users) > 0 {
		var ids, labels []string
		for _, u := range users {
			ids, labels = append(ids, u.ID), append(labels, u.Name)
		}
		rows = append(rows, menu(UsersRemove, "Benutzer entfernen …", ids, labels))
	}
	rows = append(rows, discord.NewActionRow(
		discord.NewPrimaryButton("Hinzufügen", UsersAdd).WithDisabled(len(users) >= store.MaxAllowed),
		discord.NewSecondaryButton("Zurück zum Status", UsersBack),
	))
	return Message{Embeds: []discord.Embed{{Color: accent, Title: "Benutzer verwalten", Description: text,
		Footer: &discord.EmbedFooter{Text: fmt.Sprintf("%d von %d", len(users), store.MaxAllowed)}}}, Components: rows}
}

// AddUserModal ist das Eingabefenster hinter „Hinzufügen“.
func AddUserModal() discord.ModalCreate {
	input := discord.NewShortTextInput(UsersInput).WithRequired(true).WithMaxLength(40).WithPlaceholder("z. B. max.muster oder 123456789012345678")
	return discord.NewModalCreate(UsersModal, "Benutzer freischalten",
		discord.NewLabel("Benutzername oder Benutzer-ID", input).WithDescription("Die Person muss auf einem Server mit dem Bot sein."))
}
