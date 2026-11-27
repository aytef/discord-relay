# discord-relay

Spielt den Ton deines Windows-PCs über einen eigenen Discord-Bot im Sprachkanal ab.

```
Windows: Programm → Companion-App (Aufnahme, Opus) ──wss──▶ Reverse Proxy ──ws──▶ Bot (VPS, Bun) ──▶ Discord-Sprachkanal
```

| Ordner | Inhalt |
|---|---|
| `bot-go/` | Derselbe Bot in **Go** (viel kleiner), in Discord noch zu erproben: siehe `bot-go/README.md` |
| `bot-bun/` | Discord-Bot und WebSocket-Relay, Laufzeit **Bun** (erprobt, der Standard). In `src/`: `discord/`, `voice/`, `relay/`, `store/`. Reicht die Opus-Pakete ohne Umkodieren durch (kein FFmpeg). |
| `app/core/` | Plattformunabhängiger Kern der App (Takten, Opus, Verbindung, Programmauswahl), unter Linux testbar |
| `app/src-tauri/`, `app/ui/` | Windows-App (Tauri): Aufnahme über WASAPI „Process Loopback“, Oberfläche |
| `PROTOCOL.md` | Protokoll zwischen App und Bot |

`DISCORD_OWNER_ID` ist der **Verwalter**. Er kann weitere Benutzer freischalten (siehe „Mehrere Benutzer“). Je Benutzer ist genau ein Gerät gekoppelt. Der Bot läuft auf **beliebig vielen
Servern**: Er kommt dorthin, wo du gerade im Sprachkanal bist, und folgt dir beim Wechsel, auch auf einen anderen Server.

## 1. Discord-Anwendung anlegen

1. <https://discord.com/developers/applications> → **New Application** → Seite **Bot** → **Reset Token**. Den Token nur in `.env` eintragen.
   „Privileged Gateway Intents“ werden **nicht** gebraucht. „Public Bot“ ausschalten (dann kann nur du ihn einladen, auf jeden Server, auf dem du die nötigen Rechte hast).
2. Einladen (deine Application-ID einsetzen). Rechte: Kanal sehen, Verbinden, Sprechen:
   `https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot%20applications.commands&permissions=3146752`
   Für jeden weiteren Server denselben Link erneut öffnen (der Bot gibt ihn beim Start auch im Log aus).
   Einladen kann nur, wer auf dem Server „Server verwalten“ darf.
3. In Discord den Entwicklermodus einschalten und **deine Benutzer-ID** kopieren.

## 2. Bot auf dem VPS

    cp .env.example .env && chmod 600 .env     # ausfüllen
    docker compose up -d --build
    docker compose logs -f                     # „Angemeldet als …“
    curl http://127.0.0.1:8790/health          # ok

Danach in Discord: Sprachkanal betreten → **`/test`**. Hörst du zwei Töne, stehen Verbindung und Verschlüsselung.
Weitere Befehle auf dem Server: `/join`, `/leave`, `/status`. **In der Direktnachricht an den Bot:** `/relay` (Status mit Knöpfen zum Koppeln, Entkoppeln und
Aktualisieren), `/pair`, `/unpair` (auch `/status`). Sobald die App einen Code eingelöst hat, bestätigt der Bot das (wie die anderen Antworten nur für dich und verwerfbar).
Die DM öffnest du per Klick auf den Bot in der Mitgliederliste; dafür müssen Direktnachrichten von Servermitgliedern erlaubt sein. Globale Befehle zeigt
Discord manchmal erst nach einem Neuladen (Strg+R). Antworten sieht nur du.

**Mitkommen:** Solange der Bot in einem Kanal ist, folgt er dir, wenn du den Kanal oder den Server wechselst; eine laufende Wiedergabe geht nach dem
Verbindungsaufbau weiter. Nach `/leave` bleibt er weg, bis du erneut startest oder `/join` ausführst. Gehst du aus dem Sprachkanal oder auf einen Server ohne
den Bot (oder in einen Kanal, den er nicht betreten darf), bleibt er, wo er ist.

Ohne Docker: `cd bot-bun && bun install && bun src/main.ts`.

### Mehrere Benutzer

Nur der Verwalter, in der DM: **`/relay` → „Benutzer verwalten“**. **Hinzufügen** öffnet ein Eingabefeld für Benutzername oder Benutzer-ID (die Person
muss auf einem Server mit dem Bot sein; passt nur ein Spitzname, wählst du aus den Treffern). Entfernt wird über das Auswahlmenü.
Höchstens 25 Benutzer; gespeichert in `allowed.json` im Datenordner. Freigeschaltete nutzen alles andere wie du: Sie koppeln ihre eigene App per DM
(`/relay`) und brauchen die Companion-App sowie Netzzugang zur Relay-Adresse (bei „NetBird-Only Access“ also dein NetBird). Entziehst du die Freischaltung,
wird ihre App sofort abgemeldet.

**Statusanzeige** am Bot: grün „Frei“, rot „Besetzt: Anzeigename“. Besetzt heißt, jemand sendet gerade. Das sehen **alle** auf den Servern des Bots.

**Bot einladen** (nur Verwalter, nur im Serverbetrieb): der Link-Knopf unter `/relay` öffnet Discords Seite, um den Bot auf einen weiteren Server zu holen.

**Serverfolgen** (nur Verwalter, Knopf unter `/relay`, gilt für alle, anfangs an): Aus heißt, der Bot folgt von selbst nur noch bei Kanalwechseln auf
demselben Server. Ein neuer Start in der App oder `/join` holt ihn weiterhin auf jeden Server.

Es gibt **nur eine Sprachverbindung**:
- Während jemand sendet, werden andere abgewiesen; **nur der Verwalter kann übernehmen** (nur wenn er selbst in einem Sprachkanal ist).
- Sendet niemand, bekommt den Bot, wer als Nächstes startet oder `/join` ausführt. Er folgt immer nur dieser Person.
- Fremde Kanalnamen und Messwerte sieht man nicht. `/relay` und `/status` zeigen aber, wer den Bot gerade belegt.

## 3. Reverse Proxy

Der Bot spricht unverschlüsselt und gehört **hinter einen Proxy mit TLS**; er muss WebSockets durchreichen. Es genügt der Pfad `/relay`
(optional `/health`). Läuft der Proxy auf demselben Server, bleibt `BIND_IP=127.0.0.1`; sonst die private Adresse eintragen (z. B. die NetBird-Adresse),
**nicht** `0.0.0.0`.

Caddy:

    musik.example.org {
        reverse_proxy 127.0.0.1:8790
    }

nginx (innerhalb des `server`-Blocks mit TLS):

    location /relay {
        proxy_pass http://127.0.0.1:8790;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 1h;
    }

Dem Zertifikat muss Windows vertrauen. Bei einer eigenen Zertifizierungsstelle deren Stammzertifikat in Windows installieren (die App nutzt den
Windows-Zertifikatsspeicher). `PUBLIC_URL=wss://…/relay` in `.env` zeigt die Adresse bei `/pair` mit an.

## 4. Companion-App unter Windows bauen

Voraussetzungen:
- **Windows 11** (die Aufnahme einzelner Programme ist laut Microsoft ab Build 20348 unterstützt; Windows 10 liegt darunter und ist ungetestet)
- [Rust](https://rustup.rs) (Standard: MSVC)
- Visual Studio Build Tools mit **„Desktopentwicklung mit C++“**
- **CMake** im PATH (`winget install Kitware.CMake`), für den Opus-Codec. LLVM wird nicht gebraucht.
- WebView2 (bei Windows 11 vorhanden)
- [Bun](https://bun.sh) im PATH, für die Oberfläche (`winget install Oven-sh.Bun`)

Dann:

    cargo install tauri-cli --version "^2" --locked
    cd app\src-tauri
    cargo tauri build          # Installer: app\target\release\bundle\nsis\
    cargo tauri dev            # zum Entwickeln

Die Oberfläche (`app/ui`: Vite, React, Tailwind, shadcn/ui; Theme aus harnessey) baut Tauri dabei selbst. Wer ohne `cargo tauri` baut oder prüft, führt
vorher einmal `bun install && bun run build` in `app/ui` aus, denn der Rust-Teil bettet `app/ui/dist` ein. Außerdem muss das Beiprogramm da sein
(`app/src-tauri/binaries/`; `bun tools/sidecar.ts` in `bot-bun/` baut es für den eigenen Rechner, zum reinen Prüfen eines fremden Ziels genügt eine leere Datei
mit dem passenden Namen).

**Mit Build-Skript** (vom Projektordner aus, Windows und macOS), wahlweise mit dem einen oder dem anderen Bot als Beiprogramm:

    bun tools/build-app-bun.ts     # App mit Bun-Bot (erprobt)   → build/bun/
    bun tools/build-app-go.ts      # App mit Go-Bot (kleiner)    → build/go/     (braucht zusätzlich Go ab 1.26)

In `build/<Variante>/` liegen danach der Installer (Windows) bzw. App und DMG (macOS) **und die beiden Programme einzeln**: `relay-companion` und
`relay-bot` (unter Windows mit `.exe`). Liegen beide im selben Ordner, findet die App ihren Bot auch ohne Installation. Einzeln fehlt, was der Installer
erledigt: Unter Windows muss WebView2 vorhanden sein (bei Windows 11 dabei), der Bot allein braucht eine `.env` und die Angaben `ENV_FILE` und `DATA_DIR`
(siehe `start-bot.cmd` des Installers: er schreibt genau diese). Unter macOS ist für die Freigabe zur Tonaufnahme die `.app` der richtige Weg. Zusätzliche Angaben gehen an `cargo tauri build` weiter.
Ein einfaches `cargo tauri build` baut wie bisher mit dem Bun-Bot.

**Teile im Windows-Installer.** Auf der Seite „Komponenten“ wählst du **Companion-App** und **Discord-Bot**, mindestens eines davon. Updates und eine
erneute Installation behalten die Wahl; abgewählte Teile werden entfernt. Unbeaufsichtigt: `/S`, dazu `/NOBOT` oder `/NOAPP`. Der Download ist immer gleich
groß, nur die Installation unterscheidet sich.
- **Nur App:** zum Betrieb mit einem Bot auf einem Server. „eigener bot“ zeigt dann, wie man ihn nachinstalliert.
- **Nur Bot:** Startmenü → **„Discord Relay Bot“** (`start-bot.cmd`). Beim ersten Start entsteht eine `.env`, die im Editor aufgeht: `DISCORD_TOKEN` und
  `DISCORD_OWNER_ID` eintragen, speichern, Editor schließen. Der Bot läuft, solange das Fenster offen ist (kein Autostart). Voreingestellt hört er nur auf
  diesem Rechner (`ws://127.0.0.1:8790/relay`); für andere Geräte braucht es einen Reverse Proxy mit TLS. `.env` und Daten (`bot-data/`) liegen im
  Installationsordner; die Deinstallation löscht sie nur mit dem Häkchen zum Löschen der App-Daten.

Dafür benutzt der Installer eine angepasste Kopie von Tauris NSIS-Vorlage (`app/src-tauri/windows/installer.nsi`, Stand Tauri-CLI **2.12.6**, eigene Stellen
mit „RELAY“ markiert). **Mit einer anderen Version der Tauri-CLI** die dortige Vorlage holen und diese Stellen übertragen.

Der Installer ist **nicht signiert**: Windows SmartScreen warnt beim ersten Start.

### Eigener Bot in der App (ohne Server)
Beim Einrichten statt „server-adresse“ den Reiter **„eigener bot“** wählen. Die App startet dann den mitgelieferten Bot auf deinem Rechner; er läuft nur,
solange die App läuft, und braucht weder Server noch Reverse Proxy.

1. <https://discord.com/developers/applications> → **New Application** → **Bot** → **Reset Token** und kopieren. „Privileged Gateway Intents“ sind nicht nötig.
   Nimm **nicht** den Token eines Bots, der schon anderswo läuft.
2. In Discord den Entwicklermodus einschalten, Rechtsklick auf dich → **Benutzer-ID kopieren**.
3. Beides in der App eingeben. Der Token liegt im Schlüsselspeicher des Systems.
4. **Einstellungen → verbindung → einladen** öffnet den Link im Browser (das Symbol daneben kopiert ihn); lade den Bot auf deinen Server ein. Dort kannst du den Bot auch anhalten („bot stoppen“) und wieder starten; „Start“ im Player und der nächste Programmstart starten ihn ebenfalls.

Koppeln musst du nichts; `/pair` ist bei diesem Bot gesperrt. Unter `/relay` fehlen deshalb „Koppeln“, „Entkoppeln“ und „Benutzer verwalten“ (andere Geräte erreichen den Bot nicht), „Serverfolgen“ bleibt. Das Feld „Betrieb“ zeigt, ob der Bot lokal oder über einen Server läuft.

## 5. Benutzen

1. Dem Bot per Direktnachricht `/pair` schicken → Adresse und Code in der App eingeben (Code: 5 Minuten, einmalig). Der Schlüssel liegt danach in der
   Windows-Anmeldeinformationsverwaltung.
2. Tonquelle wählen:
   - **ein Programm** (samt Unterprozessen; bei Browsern alle Tabs). Die Liste zeigt Programme mit Ton auf allen aktiven Ausgabegeräten.
   - **alles außer Discord**: kein Echo. Windows kann nur *ein* Programm ausschließen; Discord im Browser lässt sich so nicht ausnehmen.
   - **gesamter PC-Ton**: samt Discord, das ergibt ein Echo.
3. Optional **„hier stumm“** (nur bei einem einzelnen Programm): Solange der Bot spielt, stellt die App das Programm im Windows-Lautstärkemixer auf 0,1 %
   (−60 dB, am PC praktisch unhörbar) und verstärkt die Aufnahme um denselben Betrag. Echtes Stummschalten geht nicht, weil dann auch die Aufnahme stumm ist.
   Das gilt für das ganze Programm, bei Browsern also für alle Tabs und Fenster. Beim Stoppen, bei Verbindungsabbruch, Quellenwechsel und Beenden kommt die
   alte Lautstärke zurück. Ziehst du den Regler währenddessen selbst hoch, verstärkt die App nicht mehr und lässt deine Einstellung stehen. Eine Sicherung
   verhindert die Verstärkung, wenn die Aufnahme trotz Absenkung laut bleibt. Die alten Werte stehen vorher in `quiet.json` und werden nach einem Absturz beim
   nächsten Start zurückgegeben (bleibt doch etwas leise oder stumm: Lautstärkemixer).
4. Das Fenster hat eine feste Größe und eigene Knöpfe zum Minimieren und Schließen. **Schließen legt die App in den Infobereich**, sie sendet weiter. Dort:
   Linksklick zeigt das Fenster, Rechtsklick das Menü (Fenster anzeigen, Start/Stopp, Kanal verlassen, **Beenden**). Ein zweiter Start holt nur das Fenster hervor.
   Ein Klick auf den Verbindungsstatus unten links zeigt Puffer, Aussetzer und verworfene Pakete.
   **Zwei Ansichten:** Das Orbit-Symbol in der Titelleiste (oder Einstellungen → darstellung → ansicht) wechselt zwischen **Player** und **Orb**. In der
   Orb-Ansicht ist der Orb der Start-/Stopp-Knopf; Ring und Bewegung folgen dem gemessenen Pegel, daneben stehen Pegel, Puffer, Verluste und Bitrate.
   Über das Reglersymbol in der Titelleiste erreichst du die Einstellungen: **darstellung** (Hell/Dunkel, Akzentfarbe) und **verbindung** (Server, Entkoppeln).
   Der Punkt am Symbol zeigt den Stand: **grün** verbunden und im Sprachkanal, **gelb** verbunden ohne Sprachkanal, **rot** keine Verbindung.
4. In einen Sprachkanal gehen → **start**. Der Bot kommt dazu. Nach **stopp** bleibt er 5 Minuten.

Verzögerung: Der Bot puffert etwa 120 ms gegen Netzschwankungen (höchstens 500 ms, dann wird Altes verworfen); dazu kommen Netz und Discord.

## Rechtliches

Viele Musik- und Videodienste erlauben in ihren Bedingungen nicht, ihre Inhalte an andere weiterzusenden. Prüfe das und die Regeln von Discord,
bevor du fremde Inhalte teilst.

## Entwicklung und Tests

    cd bot-bun && bun test && bunx tsc --noEmit
    cd app && cargo test                      # Kern (läuft auch unter Linux; braucht CMake)
    cargo clippy --all-targets --target x86_64-pc-windows-gnu -p relay-companion -p relay-core -- -D warnings   # Windows-Teil von Linux aus prüfen

`app/core/examples/probe.rs` verhält sich wie die App (mit Testton) und prüft einen laufenden Bot:
`RELAY_URL=ws://127.0.0.1:8790/relay RELAY_CODE=<aus /pair> cargo run -p relay-core --example probe`

## Stand und Grenzen

Geprüft unter Linux: Bot und Relay (Tests), Opus und Taktung, App-Kern gegen den echten Relay und Audio-Player inklusive Neustart des Bots,
Windows-Code mit Compiler und Linter (Ziel `x86_64-pc-windows-gnu`), Oberfläche (gebaut, mit der CSP der App) mit nachgestellter Tauri-Brücke.
In Discord bestätigt: Sprachverbindung (`/test`) und der Betrieb mit der App.
**Auf Windows noch zu prüfen:** „hier stumm“ (Lautstärke und Klang im Kanal, wie leise es am PC ist, kommt die alte Lautstärke zurück).
