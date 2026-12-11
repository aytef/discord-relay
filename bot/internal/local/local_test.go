package local

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestMeldungenSindEineZeileUndPassenZurApp(t *testing.T) {
	var out bytes.Buffer
	Emit(&out, Error{"error", "unknown", "a\nb"})
	Emit(&out, Ready{"ready", 5123, "ABCD-2345", "b#1", "https://x", 2})
	lines := strings.Split(strings.TrimSuffix(out.String(), "\n"), "\n")
	if len(lines) != 2 || lines[0] != `@relay {"event":"error","code":"unknown","message":"a\nb"}` {
		t.Fatal(lines)
	}
	// genau die Felder, die app/core/src/sidecar.rs erwartet
	if lines[1] != `@relay {"event":"ready","port":5123,"code":"ABCD-2345","bot":"b#1","invite":"https://x","servers":2}` {
		t.Fatal(lines[1])
	}
}

func TestStartfehlerWerdenEingeordnet(t *testing.T) {
	token := Failure(fmt.Errorf("gateway: %w", &websocket.CloseError{Code: 4004}))
	network := Failure(fmt.Errorf("rest: %w", &net.DNSError{Err: "no such host"}))
	other := Failure(errors.New(strings.Repeat("ä", 900)))
	if token.Code != "token" || network.Code != "network" || other.Code != "unknown" || len([]rune(other.Message)) != 300 {
		t.Fatal(token, network, other.Code)
	}
}

func TestClientAnlegenOhneNetzIstKeinTokenfehler(t *testing.T) {
	offline := fmt.Errorf("error doing request in rest client: %w", &url.Error{Op: "Get", URL: "https://discord.com", Err: &net.OpError{Op: "dial", Err: errors.New("unreachable")}})
	if ClientFailure(offline).Code != "network" || ClientFailure(errors.New("token must be base64 id")).Code != "token" {
		t.Fatal(ClientFailure(offline))
	}
}

func TestEndeDerEingabeRaeumtAufDatenAlleinNicht(t *testing.T) {
	r, w := io.Pipe()
	gone := make(chan struct{}, 2)
	WatchParent(r, func() { gone <- struct{}{} })
	w.Write([]byte("irgendwas"))
	select {
	case <-gone:
		t.Fatal("zu früh")
	case <-time.After(20 * time.Millisecond):
	}
	w.Close()
	select {
	case <-gone:
	case <-time.After(time.Second):
		t.Fatal("nicht bemerkt")
	}
}

func TestBefehleDerAppWerdenGelesenUndDasEndeMeldet(t *testing.T) {
	r, w := io.Pipe()
	commands := make(chan Command, 4)
	gone := make(chan struct{}, 1)
	Listen(r, func(c Command) { commands <- c }, func() { gone <- struct{}{} })
	io.WriteString(w, "kein json\n{\"cmd\":\"rename\",\"name\":\"Neuer Name\"}\n{\"name\":\"ohne Befehl\"}\n\n")
	select {
	case c := <-commands:
		if c.Cmd != "rename" || c.Name != "Neuer Name" {
			t.Fatal(c)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("kein Befehl")
	}
	select {
	case c := <-commands:
		t.Fatal("unerwartet", c)
	case <-gone:
		t.Fatal("zu früh beendet")
	case <-time.After(150 * time.Millisecond):
	}
	w.Close()
	select {
	case <-gone:
	case <-time.After(2 * time.Second):
		t.Fatal("Ende der Eingabe nicht gemeldet")
	}
}

func TestNamensmeldungenPassenZurApp(t *testing.T) {
	var out bytes.Buffer
	Emit(&out, Renamed{"renamed", "Neu"})
	Emit(&out, RenameFailed{"renamefailed", "rate", "später"})
	want := "@relay {\"event\":\"renamed\",\"bot\":\"Neu\"}\n@relay {\"event\":\"renamefailed\",\"code\":\"rate\",\"message\":\"später\"}\n"
	if out.String() != want {
		t.Fatal(out.String())
	}
}
