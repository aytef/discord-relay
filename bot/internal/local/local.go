// Package local ist der Betrieb als Beiprogramm der Companion-App (Schnittstelle: README, Abschnitt „The bot“). Die App gibt alles
// über Umgebungsvariablen vor, liest Zeilen „@relay {JSON}“ aus der Standardausgabe und hält die Standardeingabe offen.
package local

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"strings"

	"github.com/gorilla/websocket"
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
		return Error{"error", "network", "Discord ist nicht erreichbar. Prüfe die Internetverbindung."}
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
	return Error{"error", "token", "Discord lehnt den Bot-Token ab. Bitte neu kopieren."}
}

// WatchParent ruft gone auf, sobald die Eingabe endet: die App ist beendet oder abgestürzt, ihr Ende der Leitung ist zu.
// So bleibt auf keinem Betriebssystem ein verwaister Bot zurück.
func WatchParent(input io.Reader, gone func()) {
	go func() {
		io.Copy(io.Discard, input) // endet bei Dateiende und bei Fehlern
		gone()
	}()
}
