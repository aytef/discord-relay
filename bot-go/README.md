# Bot in Go

Zweite Variante neben `bot-bun/`, mit **demselben Funktionsumfang** und **denselben Datendateien** (`pairing.json`, `allowed.json`, `settings.json`): beim
Umstieg bleiben Kopplungen, Freischaltungen und Einstellungen erhalten. **`bot-bun` ist in Discord erprobt und bleibt der Standard**, bis diese Variante es
auch ist. Nie beide gleichzeitig mit demselben Token betreiben.

## Aufbau (wie in bot-bun/src)
| Ordner | Inhalt | bot-bun |
|---|---|---|
| `cmd/relay-bot/` | Einstieg, Zusammenstecken; `relay-bot health` für Docker | `main.ts` |
| `internal/config/`, `internal/local/` | Einstellungen; Betrieb als Beiprogramm der App | `config.ts`, `local.ts` |
| `internal/store/` | Kopplung, Freischaltungen, Einstellungen | `store/` |
| `internal/relay/` | WebSocket zur App (`../PROTOCOL.md`) | `relay/` |
| `internal/voice/` | Sprachverbindung, „wem gehört der Bot“, Jitterpuffer, Testton; nur `disgo.go` kennt die Bibliothek | `voice/` |
| `internal/discordapp/` | Befehle, Embeds, Verwaltung, Statusanzeige | `discord/` |
| `tools/sidecar/` | baut das Beiprogramm der App | `tools/` |

## Betreiben
    docker compose -f compose.yaml -f compose.go.yaml up -d --build     # Go statt Bun
    docker compose up -d --build                                        # zurück zu Bun

Ohne Docker: `CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o dist/relay-bot ./cmd/relay-bot`, dann mit `.env` starten.
`RELAY_DEBUG=1` protokolliert zusätzlich die **Schritte** der Sprachverschlüsselung, ohne Werte.
**Nie die Debug-Stufe einschalten:** disgo schriebe dann jede Nachricht samt Bot-Token ins Log, dave-go Anfangsstücke geheimer Schlüssel. Beim Ändern am
Logging beachten (`internal/voice/davelog.go`).

**Als Beiprogramm der App:** `go run ./tools/sidecar` (jedes Ziel von jedem Rechner, über `TAURI_ENV_TARGET_TRIPLE`). Die App baut weiterhin die
Bun-Variante; zum Umstellen in `app/src-tauri/tauri.conf.json` in beiden `before…Command` den Aufruf `bun tools/sidecar.ts` (samt `cd ../../bot-bun`) durch
`cd ../../bot-go && go run ./tools/sidecar` ersetzen.

## Größe
| | Go | Bun |
|---|---|---|
| Windows x64 | 12,2 MB (LZMA 3,6) | 118,3 MB (LZMA 42,5) |
| macOS arm64 | 11,4 MB (LZMA 3,2) | 91,5 MB (LZMA 27,5) |
| Docker-Image | 22,7 MB | 321 MB |

## Prüfen
    go vet ./... && go test -race ./...
    # mit echten Gegenstellen (siehe e2e_test.go bzw. bun_e2e_test.go):
    PROBE=…/target/debug/examples/probe go test -tags e2e -run Durchlauf -v ./internal/relay
    BUN_DATA=… BUN_TOKEN=… go test -tags e2e -run Bun -v ./internal/store

**Geprüft (2026-11-27):** Tests mit Datenrennen-Prüfung, die die Fälle aus `bot-bun/test/` nachbilden; Kern der App (Rust) ↔ Go-Relay mit echtem Jitterpuffer
(rund 296 Pakete, 20-ms-Takt, nichts verworfen); vom Bun-Code geschriebene Datendateien; die Prozess-Steuerung der App mit der kompilierten Datei (falscher
Token); Docker-Image bis zur Anmeldung.

**In Discord noch nicht geprüft** (außer dem Testton der frühen Probe): Slash-Befehle, Embeds, Verwaltung samt Benutzersuche, Statusanzeige, Wiedergabe aus
der App, Folgen bei Kanal- und Serverwechsel, Bereit-Meldung im lokalen Modus. Unter Windows und macOS nie ausgeführt.

## Offener Punkt: Verschlüsselung brauchte beim Hörtest 15 Sekunden
Beim Hörtest der Probe begann der Ton erst 15 s nach dem Beitritt: „commit not confirmed by Discord, triggering recovery“, „no MLS group after processing
proposals“, „invalid commit or welcome, MLS state reset“; erst die Erholung führte zum Ziel. Ein einzelner Versuch, Ursache unbekannt. Der Bot meldet jetzt
bei jedem Beitritt „Verschlüsselung bereit nach_dem_beitritt=…“. **Vor einem Umstieg beobachten und klären.**

## Unterschiede zu bot-bun
- Ein Kanalwechsel (auch auf demselben Server) baut die Sprachverbindung neu auf: kurze Lücke samt neuem Schlüsselaustausch.

## Bibliotheken
- [disgo](https://github.com/disgoorg/disgo) (Discord und Sprachverbindung)
- DAVE: [dave-go](https://github.com/thomas-vilte/dave-go) (Apache 2.0) mit [mls-go](https://github.com/thomas-vilte/mls-go) (MIT)

**Risiko:** Die beiden DAVE-Bibliotheken stammen von einem Einzelautor, sind jung, und ein unabhängiges Audit habe ich nicht gefunden. Geprüft wurde nur
grob: außerhalb der Tests keine Netz- oder CGO-Zugriffe; Dateizugriffe nur im Speicher-Paket von mls-go, das dave-go nicht einbindet. Die Versionen sind in
`go.mod`/`go.sum` festgeschrieben; vor einem Update den Unterschied ansehen.
