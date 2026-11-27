// Statusanzeige des Bots in Discord: grün „Frei“, rot „Besetzt: Name“. Sie ist für alle auf den Servern des Bots sichtbar.
import { ActivityType, type PresenceData } from "discord.js";

/** Discord verwirft nach einer neuen Anmeldung den Status: deshalb gelegentlich auch ohne Änderung neu setzen. */
const REFRESH_MS = 10 * 60_000;

/** `name`: wer den Bot belegt, `null` = frei. */
export function presenceFor(name: string | null): PresenceData {
  const text = name === null ? "Frei" : `Besetzt: ${name}`;
  return { status: name === null ? "online" : "dnd", activities: [{ type: ActivityType.Custom, name: "Status", state: text.slice(0, 128) }] };
}

type Options = {
  occupant: () => string | null;
  nameOf: (userId: string) => Promise<string>;
  apply: (presence: PresenceData) => void;
  now?: () => number;
};

/** `update()` regelmäßig aufrufen; gesendet wird nur bei einem Wechsel (Discord begrenzt, wie oft das geht). */
export function createPresence({ occupant, nameOf, apply, now = Date.now }: Options) {
  let shown: { user: string | null; at: number } | null = null;
  let running = false;
  return {
    /** Nach neuer Anmeldung: beim nächsten Aufruf auf jeden Fall setzen. */
    reset() { shown = null; },
    async update() {
      if (running) return;
      const user = occupant();
      if (shown && shown.user === user && now() - shown.at < REFRESH_MS) return;
      running = true;
      try {
        const name = user === null ? null : await nameOf(user).catch(() => "jemand");
        if (occupant() !== user) return; // während der Namensabfrage gewechselt: der nächste Aufruf nimmt den neuen
        apply(presenceFor(name));
        shown = { user, at: now() };
      } finally { running = false; }
    },
  };
}
