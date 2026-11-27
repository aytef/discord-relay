# Discord Relay: Companion-App 0.2.0

Neu sind macOS, ein eigener Bot direkt in der App und eine zweite Ansicht mit Orb.

## Neu seit 0.1.0

**macOS (Apple Silicon)**
- Tonaufnahme und „Hier stumm“ über Core Audio: Das Original wird direkt stumm geschaltet
- Hilfsprozesse (z. B. von Browsern) werden unter dem Namen ihres Programms zusammengefasst
- Bei einem Wechsel des Ausgabegeräts wird die Aufnahme neu aufgebaut
- Eigene Fensterknöpfe, Symbol in der Menüleiste, Schlüssel im Schlüsselbund

**Eigener Bot, ohne Server**
- Beim Einrichten wählbar: „Server-Adresse“ oder „Eigener Bot“
- Die App startet den mitgelieferten Bot selbst und koppelt sich automatisch; mit der App endet auch der Bot
- Der Bot-Token liegt im Schlüsselspeicher des Systems
- Bot einladen (im Browser oder Link kopieren), stoppen, neu starten oder entfernen
- Wechsel zwischen Server und eigenem Bot, ohne etwas zu entfernen

**Oberfläche**
- Zweite Ansicht „Orb“: Der Orb ist der Start-/Stopp-Knopf und reagiert auf den Pegel
- Neuer Info-Reiter mit Entwickler, Version und Quellcode

**Windows-Installer**
- Companion-App und Discord-Bot einzeln wählbar; die Wahl bleibt bei Updates erhalten
- Unbeaufsichtigt: `/S`, dazu `/NOBOT` oder `/NOAPP`
- „Nur Bot“: Start über das Startmenü, beim ersten Start wird die Konfiguration angelegt

**Bot**
- `/relay` zeigt im Feld „Betrieb“, ob der Bot lokal oder auf einem Server läuft
- Lokal ohne Koppeln und Benutzerverwaltung
- Auf dem Server neuer Knopf „Bot einladen“ (nur Verwalter)
- Neue Go-Variante zur Erprobung, deutlich kleiner; Standard bleibt der Bun-Bot. Das Status-Embed nennt die Variante

**Selbst bauen**
- Neue Build-Skripte für die App mit Bun- oder Go-Bot; App und Bot liegen auch einzeln unter `build/`

## Voraussetzungen
- Windows 11 mit WebView2 (Windows 10 ist ungetestet) oder macOS ab 14.4 auf Apple Silicon
- Ein eigener Bot in der App oder ein laufender Discord-Relay-Bot auf einem Server, im passenden Stand
- Für den eigenen Bot: eine eigene Discord-Anwendung mit Token und deine Benutzer-ID
- Beim Server-Bot: Du bist sein Verwalter oder von ihm freigeschaltet

## Bekannte Einschränkungen
- Die Pakete sind nicht für die Weitergabe signiert: Windows SmartScreen kann warnen, unter macOS fehlt die Notarisierung.
- Eigener Bot: Nimm nicht den Token eines Bots, der schon anderswo läuft.
- Der Go-Bot ist in Discord noch nicht vollständig erprobt. Beim Hörtest kam der Ton einmal erst nach 15 Sekunden.
- macOS: Die Zuordnung der Hilfsprozesse nutzt eine nicht öffentliche Apple-Schnittstelle. Fällt sie weg, erscheint jeder Hilfsprozess einzeln.
- Windows: „Hier stumm“ geht nur bei einem einzelnen Programm und wirkt auf das ganze Programm. Verstelle währenddessen dessen Lautstärke nicht. Bleibt es danach leise, korrigiere das im Windows-Lautstärkemixer.
- Windows: Discord im Browser lässt sich bei „Alles außer Discord“ nicht ausschließen.
- „Gesamter PC-Ton“ enthält auch die Stimmen aus Discord und erzeugt ein Echo.
- Der Bot hat nur eine Sprachverbindung: Während jemand sendet, kann nur der Verwalter übernehmen.
- Die Klangqualität im Kanal begrenzt auch die Bitrate des Discord-Sprachkanals.
