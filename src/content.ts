// Alle Texte der Seite, englisch und deutsch. Neue Sprache = neuer Block mit denselben Schlüsseln.
export const REPO = "https://git.bytefor.ge/aytef/discord-audio-relay"

export type Copy = {
  nav: { features: string; soundboard: string; start: string; status: string }
  hero: { eyebrow: string; title: string; text: string; download: string; source: string; note: string }
  features: { title: string; items: { title: string; text: string }[] }
  board: { title: string; text: string; items: { title: string; text: string }[]; alt: string }
  start: { title: string; text: string; steps: { title: string; text: string }[]; bot: string; botTitle: string; botNote: string }
  status: { title: string; items: string[] }
  footer: { description: string; links: { label: string; href: string }[]; license: string }
  appAlt: string
}

export const COPY: Record<"en" | "de", Copy> = {
  en: {
    nav: { features: "Features", soundboard: "Soundboard", start: "Get started", status: "Status" },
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
      title: "Get started",
      text: "Three steps. The full guide is in the README.",
      steps: [
        { title: "Create the bot", text: "In the Discord developer portal: a new application, a bot, a token. No privileged intents needed." },
        { title: "Run it", text: "On a server with Docker, or choose \"local bot\" in the app and skip the server." },
        { title: "Pair and play", text: "Send /pair to the bot in a direct message, enter the code in the app, pick a source, press start." },
      ],
      botTitle: "Bot on a server",
      bot: "cp .env.example .env && chmod 600 .env   # fill in\ndocker compose up -d --build\ncurl http://127.0.0.1:8790/health          # ok",
      botNote: "Then join a voice channel and run /test: two tones mean the connection works.",
    },
    status: {
      title: "Honest status",
      items: [
        "Built for personal use, tested on Linux (bot, core, interface). Windows 11 and macOS 14.4 or later are the targets.",
        "Not yet verified on a real run: the see-through window, global shortcuts over a game, file drops, changing the bot's name at Discord, the QR code through a firewall.",
        "There is no Linux app: capturing one program's audio needs WASAPI (Windows) or Core Audio (macOS). The bot runs anywhere.",
      ],
    },
    footer: { description: "Play your computer's audio in Discord, through your own bot.", links: [], license: "MIT license" },
    appAlt: "The companion app playing a program into a voice channel",
  },
  de: {
    nav: { features: "Funktionen", soundboard: "Soundboard", start: "Loslegen", status: "Stand" },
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
      title: "Loslegen",
      text: "Drei Schritte. Die ganze Anleitung steht in der README.",
      steps: [
        { title: "Bot anlegen", text: "Im Discord-Entwicklerportal: neue Anwendung, ein Bot, ein Token. Privilegierte Intents sind nicht nötig." },
        { title: "Starten", text: "Auf einem Server mit Docker, oder in der App „lokaler Bot“ wählen und den Server weglassen." },
        { title: "Koppeln und spielen", text: "Dem Bot per Direktnachricht /pair senden, den Code in der App eingeben, Quelle wählen, Start drücken." },
      ],
      botTitle: "Bot auf einem Server",
      bot: "cp .env.example .env && chmod 600 .env   # ausfüllen\ndocker compose up -d --build\ncurl http://127.0.0.1:8790/health          # ok",
      botNote: "Danach in einen Sprachkanal gehen und /test ausführen: zwei Töne heißen, die Verbindung steht.",
    },
    status: {
      title: "Ehrlicher Stand",
      items: [
        "Für den eigenen Gebrauch gebaut, unter Linux getestet (Bot, Kern, Oberfläche). Ziele sind Windows 11 und macOS ab 14.4.",
        "Noch nicht auf echtem Lauf geprüft: das durchsichtige Fenster, globale Kürzel über einem Spiel, Datei-Drop, Umbenennen des Bots bei Discord, der QR-Code durch eine Firewall.",
        "Es gibt keine Linux-App: den Ton eines einzelnen Programms abzugreifen braucht WASAPI (Windows) oder Core Audio (macOS). Der Bot läuft überall.",
      ],
    },
    footer: { description: "Den Ton deines Computers in Discord abspielen, über deinen eigenen Bot.", links: [], license: "MIT-Lizenz" },
    appAlt: "Die Begleit-App spielt ein Programm in einen Sprachkanal",
  },
}
