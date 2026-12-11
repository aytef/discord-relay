// Package local ist der Betrieb als Beiprogramm der Companion-App (Schnittstelle: README, Abschnitt „The bot“). Die App gibt alles
// über Umgebungsvariablen vor, liest Zeilen „@relay {JSON}“ aus der Standardausgabe und hält die Standardeingabe offen.
package local

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"net"
	"strings"

	"github.com/gorilla/websocket"

	"discord-relay/bot/internal/i18n"
)

// Prefix kennzeichnet Meldungen an die App.
const Prefix = "@relay "

// Ready: bereit auf diesem Port (nur 127.0.0.1), mit diesem Einmalcode koppeln.
type Ready struct {
	Event   string `json:"event"`
	Port    int    `json:"port"`
	Code    string `json:"code"`
	Bot     string `json:"bot"`
	Invite  string `json:"invite"`
	Servers int    `json:"servers"`
}

// Servers: der Bot wurde einem Server hinzugefügt oder entfernt.
type Servers struct {
	Event   string `json:"event"`
	Servers int    `json:"servers"`
}

// Renamed: der Bot heißt jetzt so (Antwort auf den Befehl "rename").
type Renamed struct {
	Event string `json:"event"`
	Bot   string `json:"bot"`
}

// RenameFailed: Discord hat den Namen nicht angenommen. Code ist "length", "rate" oder "rejected".
type RenameFailed struct {
	Event   string `json:"event"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// Command ist eine Zeile der App an den Bot (Standardeingabe, ein JSON-Objekt je Zeile).
type Command struct {
	Cmd  string `json:"cmd"`
	Name string `json:"name"`
}

// Error: der Start ist gescheitert. Code ist "config", "token", "network" oder "unknown".
type Error struct {
	Event   string `json:"event"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// Emit schreibt eine Meldung als eine Zeile.
func Emit(w io.Writer, event any) {
	data, err := json.Marshal(event)
	if err == nil {
		io.WriteString(w, Prefix+string(data)+"\n")
	}
}

// Failure ordnet einen Startfehler verständlich ein. Der Text enthält nie den Token.
func Failure(err error) Error {
	var closed *websocket.CloseError
	var network net.Error
	switch {
	case errors.As(err, &closed) && closed.Code == 4004:
		return TokenRejected()
	case errors.As(err, &network):
		return Error{"error", "network", i18n.Default().T("local.network")}
	}
	message := []rune(err.Error())
	if len(message) > 300 {
		message = message[:300]
	}
	return Error{"error", "unknown", strings.TrimSpace(string(message))}
}

// ClientFailure ordnet ein, warum sich der Discord-Client nicht anlegen ließ. disgo fragt dabei schon bei Discord an: ohne
// Netz scheitert das genauso. Alles andere liegt am Token (aus ihm wird dort die Kennung des Bots gelesen).
func ClientFailure(err error) Error {
	if f := Failure(err); f.Code == "network" {
		return f
	}
	return TokenRejected()
}

// TokenRejected ist die Meldung zu einem Token, den Discord nicht annimmt.
func TokenRejected() Error {
	return Error{"error", "token", i18n.Default().T("local.token")}
}

// WatchParent ruft gone auf, sobald die Eingabe endet: die App ist beendet oder abgestürzt, ihr Ende der Leitung ist zu.
// So bleibt auf keinem Betriebssystem ein verwaister Bot zurück.
func WatchParent(input io.Reader, gone func()) {
	Listen(input, nil, gone)
}

// Listen liest Befehle der App Zeile für Zeile und ruft für jeden gültigen handle auf (nil: nur zuhören); Zeilen, die kein
// Befehl sind, werden übergangen. Wie WatchParent ruft es gone auf, sobald die Eingabe endet.
func Listen(input io.Reader, handle func(Command), gone func()) {
	go func() {
		scanner := bufio.NewScanner(input)
		scanner.Buffer(make([]byte, 0, 4096), 16*1024)
		for scanner.Scan() { // endet bei Dateiende und bei Fehlern (auch zu langen Zeilen)
			var c Command
			if handle != nil && json.Unmarshal(scanner.Bytes(), &c) == nil && c.Cmd != "" {
				handle(c)
			}
		}
		io.Copy(io.Discard, input) // nach einem Fehler der Zeilenleser weiter abholen, bis die Leitung wirklich zu ist
		gone()
	}()
}
