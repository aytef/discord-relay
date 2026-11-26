// Benutzer für die Freischaltung finden. Discords Benutzerauswahl bietet in einer DM nur die DM-Teilnehmer an, deshalb tippt
// der Verwalter Benutzername oder ID ein; gesucht wird unter den Mitgliedern der Server, auf denen der Bot ist.
export type Candidate = { id: string; username: string; name: string; bot: boolean };
export type Directory = {
  /** Mitglied mit dieser ID auf diesem Server, sonst `null` */
  get(id: string): Promise<Candidate | null>;
  /** Mitglieder, deren Benutzer- oder Spitzname so beginnt */
  search(query: string): Promise<Candidate[]>;
};
export const MAX_CANDIDATES = 25;

/**
 * `exact`: eindeutig (ID oder genauer Benutzername, der in Discord nur einmal vergeben ist). Alles andere ist nur ein Vorschlag:
 * ein Spitzname kann jedem gehören, deshalb muss der Verwalter dann auswählen.
 */
export async function findUsers(input: string, servers: Directory[]): Promise<{ exact: Candidate | null; candidates: Candidate[] }> {
  const text = input.trim().replace(/^<@!?(\d+)>$/, "$1").replace(/^@/, "");
  if (!text) return { exact: null, candidates: [] };
  if (/^\d{15,22}$/.test(text)) {
    for (const server of servers) {
      const found = await server.get(text);
      if (found) return { exact: found, candidates: [found] };
    }
    return { exact: null, candidates: [] };
  }
  const found = new Map<string, Candidate>();
  for (const server of servers) for (const c of await server.search(text)) found.set(c.id, c);
  const exact = [...found.values()].find((c) => c.username.toLowerCase() === text.toLowerCase()) ?? null;
  return { exact, candidates: exact ? [exact] : [...found.values()].filter((c) => !c.bot).slice(0, MAX_CANDIDATES) };
}
