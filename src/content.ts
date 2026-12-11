import type { HudLabels } from "@/components/hero-hud"

// Alle Texte der Seite, englisch und deutsch. Neue Sprache = neuer Block mit denselben Schlüsseln.
export const REPO = "https://git.bytefor.ge/aytef/discord-audio-relay"
export const KOFI = "https://ko-fi.com/aytef"

export type Copy = {
  nav: { features: string; soundboard: string; start: string; status: string; support: string }
  hero: { eyebrow: string; title: string; text: string; download: string; source: string; note: string }
  features: { title: string; items: { title: string; text: string }[] }
  board: { title: string; text: string; items: { title: string; text: string }[]; alt: string }
  start: {
    title: string
    text: string
    common: { title: string; text: string }
    ways: { title: string; badge: string; text: string; pros: string[]; steps: string[]; code?: { title: string; body: string }; note?: string }[]
    pairTitle: string
    pairText: string
  }
  support: { title: string; text: string; button: string; note: string }
  legal: { title: string; items: string[] }
  status: { title: string; items: string[] }
  footer: { description: string; links: { label: string; href: string }[]; license: string }
  hud: HudLabels
}

export const COPY: Record<"en" | "de", Copy> = {
  en: {
    nav: { features: "Features", soundboard: "Soundboard", start: "Get started", status: "Status", support: "Support" },
    hero: {
      eyebrow: "Windows · macOS · your own bot",
      title: "Your computer's sound, in your Discord voice channel.",
      text: "Pick one program, everything except Discord, or all audio, and play it through your own Discord bot. No FFmpeg, no virtual cable, no one else's server.",
      download: "Download",
      source: "Source code",
      note: "MIT license · English and German",
    },
    features: {
      title: "What it does",
      items: [
        { title: "Any audio source", text: "One program with its child processes, everything except Discord (no echo), or all computer audio." },
        { title: "Your own bot", text: "Runs on a server behind a reverse proxy, or as a local bot that the app starts itself. No server needed." },
        { title: "Soundboard", text: "Buttons with your own sounds, global shortcuts, folders with drag and drop, and control from a phone." },
        { title: "Muted here", text: "The program stays quiet on your PC while the channel hears it at full volume." },
        { title: "Light on the wire", text: "The bot passes Opus packets through without re-encoding. About 120 ms of buffer against network jitter." },
        { title: "Yours alone, or shared", text: "One bot can serve several people, each with their own paired device. Pairing keys live in the system's credential store." },
      ],
    },
    board: {
      title: "A soundboard in its own window",
      text: "Sounds are mixed into the stream the app already sends, so the bot needs nothing extra.",
      alt: "The soundboard window with folders and buttons",
      items: [
        { title: "Shortcuts everywhere", text: "Global keys play a sound while a game has the focus." },
        { title: "Folders", text: "Group buttons, fold them, rearrange everything by drag and drop." },
        { title: "See-through and pinned", text: "Set the transparency, keep it on top, lock position and size." },
        { title: "From your phone", text: "Scan a QR code in your local network to play, stop and browse groups." },
        { title: "Backup", text: "Export settings and sounds to one file and restore them on a new PC." },
      ],
    },
    start: {
      title: "Two ways to run the bot",
      text: "The app talks to a Discord bot that you own. It can run inside the app on your PC, or on a server. Pick one; you can switch later.",
      common: { title: "First, in both cases", text: "Create a bot in the Discord developer portal (New Application → Bot → Reset Token). No privileged intents are needed, and \"Public Bot\" can stay off. Copy the token and your own user ID (developer mode → right-click yourself → Copy User ID)." },
      ways: [
        {
          title: "Local bot",
          badge: "easiest",
          text: "The app starts the bundled bot itself. No server, no reverse proxy, nothing to host.",
          pros: ["Nothing to install besides the app", "Token stays in your system's credential store", "No pairing: the app and the bot are one"],
          steps: [
            "In the app's setup choose the tab \"local bot\".",
            "Enter the token and your user ID.",
            "Settings → connection → invite: add the bot to your server.",
            "Join a voice channel and press start.",
          ],
          note: "The bot runs only while the app runs. You can rename it from the app's settings.",
        },
        {
          title: "Self-hosted bot",
          badge: "always on",
          text: "The Go bot runs on a server (Docker, behind a reverse proxy) and the app connects to it. Several people can share one bot.",
          pros: ["Runs when your PC is off or the app is closed", "Several users, each with their own paired device", "Without re-encoding: tiny CPU use on the server"],
          steps: [
            "Put the token and your user ID into .env and start the bot with Docker.",
            "Put a reverse proxy with TLS in front (see the README).",
            "Send /pair to the bot in a direct message.",
            "Enter the address and the code in the app and press start.",
          ],
          code: { title: "On the server", body: "cp .env.example .env && chmod 600 .env   # fill in\ndocker compose up -d --build\ncurl http://127.0.0.1:8790/health          # ok" },
          note: "In a voice channel run /test: two tones mean the connection and encryption work.",
        },
      ],
      pairTitle: "Then",
      pairText: "Pick a source in the app (one program, everything except Discord, or everything), join a voice channel and press start. The bot joins you and follows you when you switch channels.",
    },
    support: {
      title: "Support",
      text: "discord-audio-relay is free and made in my spare time. If it is useful to you, a small donation helps me keep working on it.",
      button: "Support on Ko-fi",
      note: "Thank you! The app stays free either way.",
    },
    status: {
      title: "Honest status",
      items: [
        "Built for personal use, tested on Linux (bot, core, interface). Windows 11 and macOS 14.4 or later are the targets.",
        "Tried on Windows and working: the see-through soundboard window, global shortcuts, file drops, renaming the bot at Discord and the phone QR code. The macOS code is written but not yet compiled or tested.",
        "There is no Linux app: capturing one program's audio needs WASAPI (Windows) or Core Audio (macOS). The bot runs anywhere.",
      ],
    },
    legal: {
      title: "Legal notice",
      items: [
        "Everyone is responsible for the content they stream. The app and the bot only pass on the audio you choose; I do not provide, host, store or check any of it.",
        "I expressly distance myself from using discord-audio-relay to play copyrighted material without the rights holder's permission. Do not use it for that.",
        "Follow the laws that apply to you, the terms of the services whose audio you play, and Discord's Terms of Service and Community Guidelines.",
        "The software is provided as is, without warranty (MIT license). This notice is not legal advice.",
      ],
    },
    footer: { description: "Play your computer's audio in Discord, through your own bot.", links: [], license: "MIT license" },
    hud: { level: "level", buffer: "buffer", loss: "loss", bitrate: "bitrate", idle: "ready", live: "live", start: "Start the demo", stop: "Stop the demo", demo: "Demo with simulated values" },
  },
  de: {
    nav: { features: "Funktionen", soundboard: "Soundboard", start: "Loslegen", status: "Stand", support: "Unterstützen" },
    hero: {
      eyebrow: "Windows · macOS · dein eigener Bot",
      title: "Der Ton deines Computers, in deinem Discord-Sprachkanal.",
      text: "Wähle ein Programm, alles außer Discord oder den ganzen Ton und spiele ihn über deinen eigenen Discord-Bot ab. Ohne FFmpeg, ohne virtuelles Kabel, ohne fremden Server.",
      download: "Herunterladen",
      source: "Quellcode",
      note: "MIT-Lizenz · Englisch und Deutsch",
    },
    features: {
      title: "Was es kann",
      items: [
        { title: "Jede Tonquelle", text: "Ein Programm samt Unterprozessen, alles außer Discord (kein Echo) oder der gesamte Ton des PCs." },
        { title: "Dein eigener Bot", text: "Läuft auf einem Server hinter einem Reverse Proxy oder als lokaler Bot, den die App selbst startet. Ganz ohne Server." },
        { title: "Soundboard", text: "Buttons mit eigenen Sounds, globale Tastenkürzel, Ordner mit Drag and drop und Bedienung per Handy." },
        { title: "Hier stumm", text: "Das Programm bleibt am PC leise, während der Kanal es in voller Lautstärke hört." },
        { title: "Schlank auf der Leitung", text: "Der Bot reicht Opus-Pakete ohne Neukodierung durch. Rund 120 ms Puffer gegen Netzschwankungen." },
        { title: "Allein oder gemeinsam", text: "Ein Bot kann mehrere Personen bedienen, jede mit ihrem gekoppelten Gerät. Die Schlüssel liegen im Schlüsselspeicher des Systems." },
      ],
    },
    board: {
      title: "Ein Soundboard im eigenen Fenster",
      text: "Die Klänge werden in den Strom gemischt, den die App ohnehin sendet. Der Bot braucht dafür nichts Zusätzliches.",
      alt: "Das Soundboard-Fenster mit Ordnern und Buttons",
      items: [
        { title: "Kürzel überall", text: "Globale Tasten spielen einen Sound, auch wenn ein Spiel den Fokus hat." },
        { title: "Ordner", text: "Buttons gruppieren, einklappen und alles per Drag and drop umsortieren." },
        { title: "Durchsichtig und angeheftet", text: "Transparenz einstellen, immer im Vordergrund, Position und Größe sperren." },
        { title: "Vom Handy", text: "QR-Code im lokalen Netz scannen: abspielen, stoppen, Gruppen ansehen." },
        { title: "Sicherung", text: "Einstellungen und Sounds in eine Datei exportieren und auf einem neuen PC einspielen." },
      ],
    },
    start: {
      title: "Zwei Wege, den Bot zu betreiben",
      text: "Die App spricht mit einem Discord-Bot, der dir gehört. Er kann in der App auf deinem PC laufen oder auf einem Server. Such dir einen aus; wechseln kannst du später.",
      common: { title: "Zuerst, in beiden Fällen", text: "Im Discord-Entwicklerportal einen Bot anlegen (New Application → Bot → Reset Token). Privilegierte Intents sind nicht nötig, „Public Bot“ kann aus bleiben. Token und die eigene Benutzer-ID kopieren (Entwicklermodus → Rechtsklick auf dich → Benutzer-ID kopieren)." },
      ways: [
        {
          title: "Lokaler Bot",
          badge: "am einfachsten",
          text: "Die App startet den mitgelieferten Bot selbst. Kein Server, kein Reverse Proxy, nichts zu hosten.",
          pros: ["Außer der App ist nichts zu installieren", "Der Token bleibt im Schlüsselspeicher deines Systems", "Keine Kopplung: App und Bot sind eins"],
          steps: [
            "Bei der Einrichtung in der App den Tab „lokaler Bot“ wählen.",
            "Token und Benutzer-ID eingeben.",
            "Einstellungen → Verbindung → Einladen: den Bot auf deinen Server holen.",
            "In einen Sprachkanal gehen und Start drücken.",
          ],
          note: "Der Bot läuft nur, solange die App läuft. Umbenennen kannst du ihn in den Einstellungen der App.",
        },
        {
          title: "Selbst gehosteter Bot",
          badge: "immer an",
          text: "Der Go-Bot läuft auf einem Server (Docker, hinter einem Reverse Proxy), die App verbindet sich mit ihm. Mehrere Personen können einen Bot teilen.",
          pros: ["Läuft auch, wenn dein PC aus oder die App zu ist", "Mehrere Nutzer, jede mit ihrem gekoppelten Gerät", "Ohne Neukodierung: kaum Last auf dem Server"],
          steps: [
            "Token und Benutzer-ID in die .env eintragen und den Bot mit Docker starten.",
            "Einen Reverse Proxy mit TLS davorsetzen (siehe README).",
            "Dem Bot per Direktnachricht /pair senden.",
            "Adresse und Code in der App eingeben und Start drücken.",
          ],
          code: { title: "Auf dem Server", body: "cp .env.example .env && chmod 600 .env   # ausfüllen\ndocker compose up -d --build\ncurl http://127.0.0.1:8790/health          # ok" },
          note: "In einem Sprachkanal /test ausführen: zwei Töne heißen, Verbindung und Verschlüsselung funktionieren.",
        },
      ],
      pairTitle: "Danach",
      pairText: "In der App eine Quelle wählen (ein Programm, alles außer Discord oder alles), in einen Sprachkanal gehen und Start drücken. Der Bot kommt zu dir und folgt dir, wenn du den Kanal wechselst.",
    },
    support: {
      title: "Unterstützen",
      text: "discord-audio-relay ist kostenlos und entsteht in meiner Freizeit. Wenn es dir nützt, hilft eine kleine Spende, daran weiterzuarbeiten.",
      button: "Auf Ko-fi unterstützen",
      note: "Danke! Die App bleibt in jedem Fall kostenlos.",
    },
    status: {
      title: "Ehrlicher Stand",
      items: [
        "Für den eigenen Gebrauch gebaut, unter Linux getestet (Bot, Kern, Oberfläche). Ziele sind Windows 11 und macOS ab 14.4.",
        "Unter Windows ausprobiert und funktioniert: das durchsichtige Soundboard-Fenster, globale Kürzel, Datei-Drop, Umbenennen des Bots bei Discord und der QR-Code fürs Handy. Der macOS-Code ist geschrieben, aber noch nicht gebaut oder getestet.",
        "Es gibt keine Linux-App: den Ton eines einzelnen Programms abzugreifen braucht WASAPI (Windows) oder Core Audio (macOS). Der Bot läuft überall.",
      ],
    },
    legal: {
      title: "Rechtlicher Hinweis",
      items: [
        "Jeder ist für die Inhalte verantwortlich, die er streamt. App und Bot geben nur den Ton weiter, den du auswählst; ich stelle nichts davon bereit, speichere oder prüfe es.",
        "Ich distanziere mich ausdrücklich davon, discord-audio-relay zum Abspielen urheberrechtlich geschützten Materials ohne Erlaubnis der Rechteinhaber zu benutzen. Bitte nutze es nicht dafür.",
        "Beachte die für dich geltenden Gesetze, die Nutzungsbedingungen der Dienste, deren Ton du abspielst, sowie die Nutzungsbedingungen und Community-Richtlinien von Discord.",
        "Die Software wird ohne Gewähr bereitgestellt, wie sie ist (MIT-Lizenz). Dieser Hinweis ist keine Rechtsberatung.",
      ],
    },
    footer: { description: "Den Ton deines Computers in Discord abspielen, über deinen eigenen Bot.", links: [], license: "MIT-Lizenz" },
    hud: { level: "Pegel", buffer: "Puffer", loss: "Verlust", bitrate: "Bitrate", idle: "bereit", live: "live", start: "Demo starten", stop: "Demo stoppen", demo: "Demo mit simulierten Werten" },
  },
}
