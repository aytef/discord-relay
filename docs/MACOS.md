# macOS: Plan (noch nicht umgesetzt)

## Kurz
Machbar. Bot, Protokoll, `app/core` und Oberfläche bleiben; neu sind Aufnahme, Programmliste und Paketierung.
„Hier stumm“ wird einfacher: Core-Audio-Taps können das Original selbst stumm schalten
([CATapMuteBehavior](https://developer.apple.com/documentation/coreaudio/catapmutebehavior.md)). Der Umweg mit 0,1 % und Verstärkung entfällt, `mute.rs` bleibt Windows-Sache.

## Voraussetzungen
- Zielgerät: MacBook Pro mit M2 Max, also nur `aarch64-apple-darwin` (kein Intel-/Universal-Build nötig).
- Prozess-Taps ab macOS 14.2 laut [coreaudio-Crate](https://docs.rs/crate/coreaudio/0.3.3); das Beispiel [AudioCap](https://github.com/insidegui/AudioCap) nennt 14.4. Vorschlag: **14.4 als Minimum**.
- Ein Mac zum Bauen und Testen. Auf dem VPS lässt sich der macOS-Teil nicht prüfen.

## Ablauf der Aufnahme
PID → Core-Audio-Prozessobjekt → `CATapDescription` (ausgewählte Prozesse, oder alle außer ausgewählten) → `AudioHardwareCreateProcessTap` → Aggregatgerät → IOProc → `Framer`/Opus aus `core`.
Anders als Windows kann die Beschreibung mehrere Prozesse aufnehmen.

## Schritte
1. **Machbarkeitsprobe auf dem Mac** (zuerst, entscheidet über den Rest; vorbereitet in [`tools/macos-probe`](../tools/macos-probe/README.md), noch nicht ausgeführt): Kommandozeilenprogramm, das ein Programm tappt, den Pegel zeigt und es stumm schaltet.
   Prüfen: Berechtigungsdialog, Klang und Pegel (im [Apple-Forum](https://developer.apple.com/forums/thread/806799) wird eine Abschwächung je nach Ausgabegerät berichtet), Safari und Chrome.
   Bindung: `coreaudio` (Merkmal `process-tap`) oder direkt `objc2-core-audio`; Ausweichweg: kleine Objective-C-Schicht.
2. **Plattformgrenze ziehen:** `capture.rs`, `mixer.rs` nach `platform/windows/`, neu `platform/macos/`. Gemeinsame Schnittstelle: Programme auflisten, Auswahl auflösen, Aufnahme öffnen/lesen, „hier stumm“. `engine.rs`, `tray.rs` werden gemeinsam.
3. **Programmliste:** Hilfsprozesse zum Programm gruppieren. Bei Safari kommt der Ton vermutlich aus Prozessen, die keine Kinder von Safari sind: dann nach Bundle-Kennung statt Elternprozess.
4. **Rest:** Schlüsselbund (`keyring`, Merkmal `apple-native`), Discord-Namen für „alles außer Discord“.
5. **Oberfläche:** Fensterknöpfe links bzw. native Ampel mit `titleBarStyle: Overlay`; Schriften prüfen; einfarbiges Template-Symbol für die Menüleiste; App ohne Dock-Symbol nach Wunsch.
6. **Paketierung:** `Info.plist` mit Begründung für die Tonaufnahme (`NSAudioCaptureUsageDescription`, so im [AudioCap-Beispiel](https://github.com/insidegui/AudioCap)), DMG-Ziel.
   Für dich allein reicht ein selbst gebautes, lokal signiertes Programm; Notarisierung (bezahltes Apple-Entwicklerkonto) erst zum Weitergeben.

## Stand (2026-11-27)
- **Probe auf macOS 26.6.2 (M2 Max), Musik-App:** kompiliert, Aufnahme in 48 kHz Stereo; im Stumm-Lauf praktisch gleicher Pegel wie hörbar. Vom Benutzer als „scheint zu klappen“ bestätigt.
  Noch nicht berichtet: Safari, Chromium-Browser, Verhalten nach einem Absturz.
- Safari spielt als `com.apple.WebKit.GPU`; diese Kennung nutzen auch andere Programme.
- **Oberfläche und App-Hülle** laufen als Build auf dem Mac (vom Benutzer bestätigt).
- **Aufnahme und „hier stumm“ eingebaut, auf dem Mac noch ungetestet:** `src-tauri/native/macos_tap.m` (Core Audio), `src-tauri/src/macos/` (Ablauf),
  `core/src/procs.rs` (Programme gruppieren) und `core/src/resample.rs` (auf 48 kHz umrechnen).
- Zuordnung der Hilfsprozesse (Safari, Chrome) über `responsibility_get_pid_responsible_for_pid`. Das ist **keine öffentliche Schnittstelle** von Apple:
  fehlt sie einmal, erscheint jeder Hilfsprozess einzeln.
- Freigabe: Text in `src-tauri/Info.plist`. Beim Entwickeln mit `cargo tauri dev` ordnet macOS die Anfrage womöglich dem Terminal zu; maßgeblich ist der
  Test mit der gebauten App (`cargo tauri build`).

### Auf dem Mac zu prüfen
1. Programmliste: Musik, Safari und Helium erscheinen unter ihrem Namen (nicht als Hilfsprozess).
2. Start: Ton im Kanal sauber und in richtiger Geschwindigkeit; fragt macOS nach der Freigabe?
3. „hier stumm“ während der Wiedergabe: Mac still, Kanal weiter hörbar; nach Stopp, Beenden und `pkill -9 relay-companion` ist der Ton wieder da.
4. „alles außer Discord“: Musik ja, Stimmen aus Discord nein.
5. Während der Wiedergabe auf Kopfhörer wechseln (auch mit 44,1 kHz): Ton läuft nach kurzer Lücke weiter.

## Auf dem Mac bauen
Nötig: Command Line Tools (`xcode-select --install`), [Rust](https://rustup.rs), [Bun](https://bun.sh) (Oberfläche), [Go](https://go.dev/dl) ab 1.26 (Bot), CMake (`brew install cmake`, für den Opus-Codec).

    cargo install tauri-cli --version "^2" --locked
    cd app/src-tauri
    cargo tauri dev            # zum Ausprobieren
    cargo tauri build          # App und DMG: app/target/release/bundle/
