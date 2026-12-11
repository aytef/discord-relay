# discord-audio-relay: Landing Page

Zweig `pages` des Repositories: die Landing Page, gebaut mit der [byteforge/ui](https://bytefor.ge/ui/)-Registry
(Vite, React, Tailwind, Base UI). Sie hat nichts mit der App auf `main` zu tun und teilt keinen Verlauf mit ihr.

Ein Push auf diesen Zweig baut die Seite (`.forgejo/workflows/pages.yml`) und veröffentlicht sie unter
<https://pages.bytefor.ge/aytef/discord-audio-relay/>.

```bash
bun install
bun run dev        # Vorschau
bun run build      # Typen prüfen und nach dist/ bauen
```

- Texte (Englisch und Deutsch): `src/content.ts`. Eine Sprache mehr heißt ein Block mehr dort und ein Eintrag in `LANGS` in `src/app.tsx`.
- Komponenten kommen aus der Registry: `bunx --bun shadcn@latest add @byteforge/<name>` (siehe `components.json`).
- Bilder in `public/img/` sind Aufnahmen der App-Oberfläche mit Beispieldaten.
