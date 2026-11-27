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

## Nötige Änderungen
1. Testton: `opusscript` lädt seine WASM-Datei von der Festplatte und scheitert kompiliert. Lösung aus der Probe: die 150 Pakete vorab erzeugen und einbetten (49 KB).
2. `--external ffmpeg-static` (optionale, ungenutzte Abhängigkeit).
3. `DATA_DIR` gibt die App vor: die Voreinstellung zeigt kompiliert in das schreibgeschützte Innere der Datei.
4. Als Beiprogramm: beendet sich, wenn die App weg ist (auch nach Absturz); freier Port statt fest 8790, an die App gemeldet; nur 127.0.0.1.
5. App: Auswahl „lokal / Server-Adresse“, Eingabe von Token und eigener Benutzer-ID, Token im Schlüsselspeicher (nur als Umgebungsvariable weitergeben),
   Kopplung automatisch, Einrichtungsanleitung für die eigene Discord-Anwendung.

## Vor einer Veröffentlichung
Signierung und Apple-Notarisierung (auch des Beiprogramms), Lizenz und Drittlizenzen, Updates.
