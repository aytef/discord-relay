# Bot in Go (im Aufbau)

Zweite Variante neben `bot-bun/`. **`bot-bun` ist erprobt und bleibt der Standard**, auch für die App und `compose.yaml`. Ziel hier: eine kleine Datei.

## Stand: Probe
Kommt in den Sprachkanal von `DISCORD_OWNER_ID`, spielt den Testton und folgt beim Wechsel von Kanal und Server. Mehr nicht.
**Registriert keine Slash-Befehle** (sonst überschriebe die Probe die des Bun-Bots). Denselben Token nie in zwei laufenden Bots verwenden.

| Ziel (`CGO_ENABLED=0`, `-trimpath -ldflags "-s -w"`) | Probe in Go | Bot in Bun (voller Umfang) |
|---|---|---|
| Windows x64 | 11,5 MB (LZMA 3,4) | 118,3 MB (LZMA 42,5) |
| macOS arm64 | 10,7 MB (LZMA 3,0) | 91,5 MB (LZMA 27,5) |
| Linux x64 | 11,2 MB (LZMA 3,3) | 112,0 MB (LZMA 40,0) |

Mit vollem Funktionsumfang wird die Go-Datei etwas größer. Alle drei Ziele lassen sich von Linux aus bauen (kein C-Code).
Geprüft: `go vet`, `go test -race`, Start im leeren Container.

**Hörtest (2026-11-27):** Der Testton war in Discord hörbar, die DAVE-Verbindung steht also. **Aber erst 15 Sekunden nach dem Beitritt:** Das Log zeigt
„commit not confirmed by Discord, triggering recovery“, „no MLS group after processing proposals“ und „invalid commit or welcome, MLS state reset“; erst die
Erholung führte zum Ziel. Ein einzelner Versuch, die Ursache ist offen. **Muss vor einem Nachbau geklärt werden** (Bun-Variante: kein solcher Hänger bekannt).
Im Log steht nur ein Beitritt auf einem Server: **Folgen bei Kanal- und Serverwechsel ist noch nicht belegt.**
Im Container braucht die Datei die Wurzelzertifikate des Systems (`/etc/ssl/certs`).

## Bauen und testen
    go test -race ./...
    CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o dist/relay-bot .
    DISCORD_TOKEN=… DISCORD_OWNER_ID=… dist/relay-bot

## Bibliotheken
- [disgo](https://github.com/disgoorg/disgo) (Discord und Sprachverbindung)
- DAVE: [dave-go](https://github.com/thomas-vilte/dave-go) (Apache 2.0) mit [mls-go](https://github.com/thomas-vilte/mls-go) (MIT)

**Risiko:** Die beiden DAVE-Bibliotheken stammen von einem Einzelautor, sind jung, und ein unabhängiges Audit habe ich nicht gefunden. Geprüft wurde nur
grob: außerhalb der Tests keine Netz- oder CGO-Zugriffe; Dateizugriffe nur im Speicher-Paket von mls-go, das dave-go nicht einbindet. Die Versionen sind in
`go.mod`/`go.sum` festgeschrieben; vor einem Update den Unterschied ansehen.

## Fehlt zur Gleichwertigkeit
WebSocket-Relay nach `PROTOCOL.md` mit Jitterpuffer und Durchreichen · Kopplung und Speicher je Benutzer · Freischaltungen und „wem gehört der Bot“ ·
Slash-Befehle, Embeds, Verwaltung · Statusanzeige · Serverfolgen abschaltbar · `/test` · lokaler Modus (`@relay`-Meldungen, Ende mit der App) ·
Leerlauf-Austritt · Docker-Image. Maßstab sind die Tests in `bot-bun/test/` und der Durchlauftest mit dem App-Kern.
