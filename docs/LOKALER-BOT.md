# Bot mit der App ausliefern: Plan und Machbarkeitsprobe

Ziel: beim Einrichten wählen zwischen **lokalem Bot** (bringt die App mit, eigener Discord-Token) und **Server-Adresse** (wie bisher). Später öffentlich,
vorerst für den Verwalter und Ausgewählte: keine privaten Adressen oder IDs fest einbauen.

## Probe (2026-11-27, Bun 1.4.5, in einer Wegwerfkopie)
`bun build --compile --minify src/main.ts --external ffmpeg-static` (Ziele per `--target`; vorher `bun install --os=… --cpu=…` für das passende DAVE-Paket).

| Ziel | Größe | Ergebnis |
|---|---|---|
| Linux x64 | 107 MB | In leerem Debian-Container **ausgeführt**: Relay lauscht, DAVE-Modul erzeugt ein Schlüsselpaket, AudioPlayer läuft, Anmeldung wird erreicht (Platzhalter-Token) |
| Windows x64 | 113 MB | gebaut, natives DAVE-Modul vollständig enthalten, **nicht ausgeführt** |
| macOS arm64 | 88 MB | gebaut, natives DAVE-Modul vollständig enthalten, **nicht ausgeführt** |

**Echte Sprachverbindung belegt:** Die Linux-Datei lief anstelle des normalen Bots in einem leeren Debian-Container (schreibgeschützt, `/tmp` mit `exec`,
weil das native Modul dorthin entpackt wird). `/test` war in Discord hörbar, also stehen Sprachverbindung und DAVE-Verschlüsselung. „`davey: not found`“ im
Abhängigkeitsbericht ist nur die fehlende Versionsanzeige. Für Windows und macOS gilt das noch nicht: dort wurde die Datei nicht ausgeführt.
(Beim Ausprobieren nie denselben Token an zwei laufenden Bots verwenden.)

## Stand der Änderungen
**Bot, erledigt:** eingebetteter Testton (`bot-bun/tools/make-tone.ts` erzeugt ihn, `opusscript` ist nur noch Entwicklungsabhängigkeit), lokaler Modus,
`bun run compile` (baut `bot-bun/dist/relay-bot` für den Rechner, auf dem es läuft). Unter Linux kompiliert geprüft: Fehlermeldungen; Ende des Beiprozesses nach
`kill -9` der Eltern (mit Gegenprobe). Die Bereit-Meldung nach erfolgreicher Anmeldung ist **noch nicht mit echtem Token** geprüft.

### Schnittstelle zur App
Start mit `RELAY_LOCAL=1`, `DISCORD_TOKEN`, `DISCORD_OWNER_ID`, `DATA_DIR`. Eine `.env` wird nicht gelesen; `HOST`, `PORT`, `PUBLIC_URL` werden ignoriert
(immer `127.0.0.1`, freier Port). Die App **hält die Standardeingabe als Leitung offen**; endet sie, beendet sich der Bot. Meldungen sind Zeilen
`@relay {JSON}` auf der Standardausgabe (alle anderen Zeilen sind gewöhnliches Log):

| `event` | Felder | Bedeutung |
|---|---|---|
| `ready` | `port`, `code`, `bot`, `invite`, `servers` | mit `ws://127.0.0.1:<port>/relay` und dem Einmalcode koppeln (bei jedem Start neu) |
| `servers` | `servers` | Bot wurde einem Server hinzugefügt oder entfernt |
| `error` | `code` (`config`, `token`, `network`, `unknown`), `message` | Start gescheitert, der Prozess endet |

`/pair`, `/unpair`, die zugehörigen Knöpfe und die Benutzerverwaltung sind lokal gesperrt; das `/relay`-Panel blendet sie aus und nennt unter „Betrieb“, dass der Bot lokal läuft.

**App, eingebaut:** Reiter „server-adresse / eigener bot“, Token im Schlüsselspeicher (Weitergabe nur als Umgebungsvariable), Start und Überwachung
(`app/core/src/sidecar.rs`, `app/src-tauri/src/local.rs`), automatische Kopplung ohne gespeicherten Schlüssel, Einladungslink und Neustart in den
Einstellungen. Tauri baut das Beiprogramm vor jedem Bau selbst (`bot-bun/tools/sidecar.ts`), nur für das System, auf dem gebaut wird.
Unter macOS ist dafür „Hardened Runtime“ abgeschaltet; für eine Notarisierung braucht das Beiprogramm JIT-Entitlements.

**Auf Windows und macOS noch zu prüfen:**
1. `cargo tauri build` läuft durch; die App enthält `relay-bot` neben sich.
2. Eigener Bot einrichten (eigene Test-Anwendung): Status „läuft“, einladen, `/test` hörbar, Start in der App spielt.
3. App beenden und auch hart abschießen: kein Prozess `relay-bot` bleibt übrig. Unter Windows erscheint kein Konsolenfenster.
4. Falscher Token: verständliche Meldung.
5. Zurück zum Server-Modus: entfernen, mit Adresse und Code koppeln.

## Vor einer Veröffentlichung
Signierung und Apple-Notarisierung (auch des Beiprogramms), Lizenz und Drittlizenzen, Updates.
