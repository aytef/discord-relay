package discordapp

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/disgoorg/disgo/discord"

	"discord-relay/bot/internal/i18n"
	"discord-relay/bot/internal/store"
	"discord-relay/bot/internal/voice"
)

// the tests check the German texts; every other language has the same keys (see the i18n package)
var de = i18n.Parse("de")

// asJSON zeigt, was wirklich an Discord geht.
func asJSON(t *testing.T, v any) map[string]any {
	t.Helper()
	data, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}
func rows(t *testing.T, m Message) [][]map[string]any {
	list, _ := asJSON(t, m.Create(true))["components"].([]any)
	var out [][]map[string]any
	for _, row := range list {
		var items []map[string]any
		for _, c := range row.(map[string]any)["components"].([]any) {
			items = append(items, c.(map[string]any))
		}
		out = append(out, items)
	}
	return out
}
func ids(t *testing.T, m Message) string {
	var all []string
	for _, row := range rows(t, m) {
		var line []string
		for _, c := range row {
			id := c["custom_id"].(string)
			if c["disabled"] == true {
				id += " (aus)"
			}
			line = append(line, id)
		}
		all = append(all, strings.Join(line, ","))
	}
	return strings.Join(all, " | ")
}
func fieldValue(m Message, name string) string {
	for _, f := range m.Embeds[0].Fields {
		if f.Name == name {
			return f.Value
		}
	}
	return ""
}

func TestPairingEmbedKopierbarMitDiscordZeitstempel(t *testing.T) {
	m := PairingMessage(de, "ABCD-2345", time.UnixMilli(1_800_000_300_500), "wss://musik.example.org/relay")
	var names []string
	for _, f := range m.Embeds[0].Fields {
		names = append(names, f.Name)
	}
	if !slices.Equal(names, []string{"Server-Adresse", "Code", "Gültig"}) || fieldValue(m, "Code") != "```\nABCD-2345\n```" ||
		fieldValue(m, "Server-Adresse") != "```\nwss://musik.example.org/relay\n```" || !strings.Contains(fieldValue(m, "Gültig"), "<t:1800000300:R>") {
		t.Fatal(m.Embeds[0])
	}
	if without := PairingMessage(de, "X", time.Now(), ""); len(without.Embeds[0].Fields) != 2 {
		t.Fatal("leeres Adressfeld lehnt Discord ab")
	}
	if asJSON(t, m.Create(true))["flags"] != float64(discord.MessageFlagEphemeral) {
		t.Fatal("nicht privat")
	}
}

var state = RelayState{Paired: true, Connected: true, Status: voice.Status{Buffered: 6, Dropped: 1, Underruns: 2}}

func TestPanelFarbeKnoepfeUndVerwalterReihe(t *testing.T) {
	with := func(change func(*RelayState)) Message {
		s := state
		change(&s)
		return RelayPanel(de, s, time.Unix(0, 0))
	}
	colors := []int{with(func(*RelayState) {}).Embeds[0].Color, with(func(s *RelayState) { s.Connected = false }).Embeds[0].Color,
		with(func(s *RelayState) { s.Paired, s.Connected = false, false }).Embeds[0].Color}
	if !slices.Equal(colors, []int{green, yellow, red}) {
		t.Fatal(colors)
	}
	plain := with(func(*RelayState) {})
	if ids(t, plain) != "relay:pair,relay:unpair,relay:refresh" || fieldValue(plain, "Puffer") != "" || fieldValue(plain, "Serverfolgen") != "" {
		t.Fatal(ids(t, plain))
	}
	if got := ids(t, with(func(s *RelayState) { s.Paired = false })); got != "relay:pair,relay:unpair (aus),relay:refresh" {
		t.Fatal(got)
	}
	sending := with(func(s *RelayState) { s.Sending, s.BusyBy = true, "42" })
	if fieldValue(sending, "Puffer") != "120 ms" || fieldValue(sending, "Aussetzer · verworfen") != "2 · 1" || fieldValue(sending, "Bot belegt von") != "<@42>" {
		t.Fatal(sending.Embeds[0].Fields)
	}
	for _, on := range []bool{true, false} {
		m := with(func(s *RelayState) { s.Manager, s.FollowServers = true, on })
		label := rows(t, m)[1][1]["label"]
		want := map[bool][2]string{true: {"an", "Serverfolgen ausschalten"}, false: {"aus", "Serverfolgen einschalten"}}[on]
		if ids(t, m) != "relay:pair,relay:unpair,relay:refresh | users:open,users:follow" || fieldValue(m, "Serverfolgen") != want[0] || label != want[1] {
			t.Fatal(ids(t, m), label)
		}
	}
	long := strings.Repeat("ä", 200)
	if got := with(func(s *RelayState) { s.Channel = &long }); len([]rune(fieldValue(got, "Sprachkanal"))) != 100 {
		t.Fatal("Kanalname nicht gekürzt")
	}
}

func TestPanelLokalOhneKoppelnUndBenutzer(t *testing.T) {
	local := state
	local.Local, local.Manager, local.FollowServers = true, true, true
	m := RelayPanel(de, local, time.Unix(0, 0))
	if ids(t, m) != "relay:refresh | users:follow" || fieldValue(m, "Betrieb") != "Lokal in der Companion-App" {
		t.Fatal(ids(t, m), m.Embeds[0].Fields)
	}
	local.Manager = false
	if got := ids(t, RelayPanel(de, local, time.Unix(0, 0))); got != "relay:refresh" {
		t.Fatal(got)
	}
	if got := fieldValue(RelayPanel(de, state, time.Unix(0, 0)), "Betrieb"); got != "Über einen Server" {
		t.Fatal(got)
	}
}

func TestPanelEinladenNurImServerbetriebFuerDenVerwalter(t *testing.T) {
	const url = "https://discord.com/oauth2/authorize?client_id=1"
	links := func(manager, local bool) []map[string]any {
		s := state
		s.Manager, s.Local, s.Invite = manager, local, url
		var found []map[string]any
		for _, row := range rows(t, RelayPanel(de, s, time.Unix(0, 0))) {
			for _, c := range row {
				if c["url"] != nil {
					found = append(found, c)
				}
			}
		}
		return found
	}
	got := links(true, false)
	if len(got) != 1 || got[0]["url"] != url || got[0]["label"] != "Bot einladen" || got[0]["style"] != float64(discord.ButtonStyleLink) || got[0]["custom_id"] != nil {
		t.Fatal(got)
	}
	if len(links(false, false)) != 0 || len(links(true, true)) != 0 {
		t.Fatal("Einladen darf hier nicht erscheinen")
	}
}

func TestEntkoppelnUndBestaetigung(t *testing.T) {
	if UnpairedMessage(de, true).Embeds[0].Title != "App entkoppelt" || UnpairedMessage(de, false).Embeds[0].Title != "Keine App gekoppelt" {
		t.Fatal("Titel")
	}
	done := PairedMessage(de, time.Now())
	if done.Embeds[0].Title != "App erfolgreich gekoppelt" || ids(t, done) != "relay:show" {
		t.Fatal(ids(t, done))
	}
	// beim Ändern einer Nachricht müssen Knöpfe auch verschwinden können
	if list, ok := asJSON(t, UnpairedMessage(de, true).Update())["components"].([]any); !ok || len(list) != 0 {
		t.Fatal("alte Knöpfe blieben stehen")
	}
}

func TestVerwaltungsansicht(t *testing.T) {
	var users []store.AllowedUser
	if ids(t, UsersMessage(de, users, UsersView{})) != "users:add,users:back" {
		t.Fatal("leer")
	}
	for i := range store.MaxAllowed {
		users = append(users, store.AllowedUser{ID: strings.Repeat("1", 10) + string(rune('a'+i)), Name: "u"})
	}
	full := UsersMessage(de, users, UsersView{})
	if ids(t, full) != "users:remove | users:add (aus),users:back" || len(rows(t, full)[0][0]["options"].([]any)) != store.MaxAllowed {
		t.Fatal(ids(t, full))
	}
	pick := UsersMessage(de, nil, UsersView{Notice: "Bitte wählen", Candidates: []Candidate{{ID: "1", Username: "max", Name: "Max"}}})
	if !strings.HasPrefix(ids(t, pick), "users:pick") || !strings.Contains(pick.Embeds[0].Description, "**Bitte wählen**") {
		t.Fatal(ids(t, pick))
	}
}

func TestEingabefensterGehtSoAnDiscord(t *testing.T) {
	modal := asJSON(t, AddUserModal(de))
	label := modal["components"].([]any)[0].(map[string]any)
	if modal["custom_id"] != UsersModal || label["type"] != float64(18) || label["component"].(map[string]any)["custom_id"] != UsersInput {
		t.Fatal(modal)
	}
}

func TestBefehleKoppelnNurPerDMSprachbefehleNurAufServern(t *testing.T) {
	describe := func(list []discord.ApplicationCommandCreate) string {
		var out []string
		for _, c := range list {
			s := c.(discord.SlashCommandCreate)
			var where []string
			for _, ctx := range s.Contexts {
				where = append(where, map[discord.InteractionContextType]string{inGuild: "server", botDM: "dm"}[ctx])
			}
			out = append(out, s.Name+":"+strings.Join(where, "+"))
		}
		return strings.Join(out, " ")
	}
	if got := describe(GlobalCommands); got != "relay:dm pair:dm unpair:dm status:dm+server" {
		t.Fatal(got)
	}
	if got := describe(GuildCommands); got != "join:server leave:server test:server" {
		t.Fatal(got)
	}
}

func TestRegistrarVersuchtEsErneutAberNichtAufVerlassenenServern(t *testing.T) {
	var mu sync.Mutex
	fail, there := 2, true
	var done, failed []uint64
	r := &Registrar{Retry: 10 * time.Millisecond,
		Set: func(g uint64) error {
			mu.Lock()
			defer mu.Unlock()
			if fail > 0 {
				fail--
				return errors.New("Missing Access")
			}
			done = append(done, g)
			return nil
		},
		Present: func(uint64) bool { mu.Lock(); defer mu.Unlock(); return there },
		OnError: func(g uint64, _ error) { mu.Lock(); failed = append(failed, g); mu.Unlock() },
	}
	r.Register(7)
	time.Sleep(80 * time.Millisecond)
	mu.Lock()
	if !slices.Equal(failed, []uint64{7, 7}) || !slices.Equal(done, []uint64{7}) {
		t.Fatal(failed, done)
	}
	there = false
	mu.Unlock()
	r.Register(8)
	if len(done) != 1 {
		t.Fatal("auf verlassenem Server eingetragen")
	}
}

type server []Candidate

func (s server) Get(id string) (Candidate, bool) {
	for _, c := range s {
		if c.ID == id {
			return c, true
		}
	}
	return Candidate{}, false
}
func (s server) Search(q string) ([]Candidate, error) {
	var out []Candidate
	for _, c := range s {
		if strings.HasPrefix(strings.ToLower(c.Username), strings.ToLower(q)) || strings.HasPrefix(strings.ToLower(c.Name), strings.ToLower(q)) {
			out = append(out, c)
		}
	}
	return out, nil
}

func TestBenutzerSuche(t *testing.T) {
	max := Candidate{ID: "111111111111111111", Username: "max", Name: "Maxi"}
	fake := Candidate{ID: "222222222222222222", Username: "maximilian", Name: "max"}
	other := Candidate{ID: "333333333333333333", Username: "moritz", Name: "moritz"}
	for _, input := range []string{max.ID, "<@" + max.ID + ">", "max", " @MAX "} {
		exact, _, err := FindUsers(input, []Directory{server{other}, server{max, fake}})
		if err != nil || exact == nil || exact.ID != max.ID {
			t.Fatal(input, exact, err)
		}
	}
	// ein passender Spitzname allein schaltet niemanden frei
	exact, found, _ := FindUsers("max", []Directory{server{fake}, server{fake}})
	if exact != nil || len(found) != 1 || found[0].ID != fake.ID {
		t.Fatal(exact, found)
	}
	bots := []Directory{server{{ID: "444444444444444444", Username: "musikbot", Name: "Musik", Bot: true}}}
	for _, input := range []string{"", "  ", "999999999999999999", "niemand", "musik"} {
		if exact, found, _ := FindUsers(input, bots); exact != nil || len(found) != 0 {
			t.Fatal(input, exact, found)
		}
	}
}

func TestStatusanzeige(t *testing.T) {
	i18n.SetDefault("de") // the presence is in the default language of the bot
	defer i18n.SetDefault(i18n.Fallback)
	show := func(name string) string { s, text := PresenceFor(de, name); return string(s) + " " + text }
	if show("") != "online Frei" || show("Anna") != "dnd Besetzt: Anna" {
		t.Fatal(show(""), show("Anna"))
	}
	if _, long := PresenceFor(de, strings.Repeat("x", 300)); len(long) != 128 {
		t.Fatal(len(long))
	}
	user, now := "", time.Unix(0, 0)
	var sent []string
	p := &Presence{
		Occupant: func() string { return user },
		NameOf: func(id string) (string, error) {
			if id == "x" {
				return "", errors.New("weg")
			}
			return strings.ToUpper(id), nil
		},
		Apply: func(s discord.OnlineStatus, text string) error { sent = append(sent, string(s)+" "+text); return nil },
		Now:   func() time.Time { return now },
	}
	p.Update()
	p.Update()
	user = "anna"
	p.Update()
	p.Update()
	user = "x"
	p.Update()
	user = ""
	p.Update()
	p.Reset()
	p.Update()
	now = now.Add(11 * time.Minute)
	p.Update()
	want := []string{"online Frei", "dnd Besetzt: ANNA", "dnd Besetzt: jemand", "online Frei", "online Frei", "online Frei"}
	if !slices.Equal(sent, want) {
		t.Fatal(sent)
	}
}

func TestBestaetigungAlsFolgeantwortSonstDirektUndNieEinFehlerNachAussen(t *testing.T) {
	var sent, failed []string
	n := &PairingNotice{Direct: func() error { sent = append(sent, "dm"); return nil }, OnError: func(e error) { failed = append(failed, e.Error()) }}
	origin := func(name string, fails bool) func() error {
		return func() error {
			if fails {
				return errors.New("abgelaufen")
			}
			sent = append(sent, name)
			return nil
		}
	}
	n.Remember(origin("alt", false))
	n.Remember(origin("neu", false))
	n.Send()
	n.Send()
	n.Remember(origin("x", true))
	n.Send()
	n.Direct = func() error { return errors.New("DMs zu") }
	n.Send()
	if !slices.Equal(sent, []string{"neu", "dm", "dm"}) || !slices.Equal(failed, []string{"abgelaufen", "DMs zu"}) {
		t.Fatal(sent, failed)
	}
}

func TestEnglishAndLocales(t *testing.T) {
	en := i18n.Parse("en")
	if got := UnpairedMessage(en, true).Embeds[0].Title; got != "App unpaired" {
		t.Fatalf("english title: %s", got)
	}
	if s, text := PresenceFor(en, "Ann"); string(s) != "dnd" || text != "Busy: Ann" {
		t.Fatalf("english presence: %s %s", s, text)
	}
	// a user's Discord locale picks the language and is remembered for messages the bot sends on its own
	a := &App{}
	if got := a.langOf("1", "de").Code(); got != "de" {
		t.Fatalf("de: %s", got)
	}
	if got := a.langOf("2", "en-GB").Code(); got != "en" {
		t.Fatalf("en-GB: %s", got)
	}
	if got := a.langOf("3", "fr").Code(); got != i18n.Default().Code() {
		t.Fatalf("unknown locale: %s", got)
	}
	if got := a.knownLang("1").Code(); got != "de" {
		t.Fatalf("remembered: %s", got)
	}
}

func TestCommandsAreLocalized(t *testing.T) {
	c := GlobalCommands[0].(discord.SlashCommandCreate)
	if c.Description != "Status of the app with buttons to pair and unpair" || c.DescriptionLocalizations["de"] != "Status der App mit Knöpfen zum Koppeln und Entkoppeln" ||
		c.DescriptionLocalizations["en-GB"] != c.Description {
		t.Fatalf("descriptions: %q %v", c.Description, c.DescriptionLocalizations)
	}
}
