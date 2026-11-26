// Slash-Befehle. Alles rund um die App geht global ein, weil nur globale Befehle in der DM mit dem Bot erscheinen. Alles rund um
// den Sprachkanal geht je Server ein: so ist es sofort da, auch auf einem gerade erst hinzugefügten Server.
import { ApplicationIntegrationType, InteractionContextType, SlashCommandBuilder } from "discord.js";

const build = (name: string, description: string, ...contexts: InteractionContextType[]) =>
  new SlashCommandBuilder().setName(name).setDescription(description).setContexts(...contexts).setIntegrationTypes(ApplicationIntegrationType.GuildInstall).toJSON();
const { Guild, BotDM } = InteractionContextType;

/** Koppeln nur per DM: der Code taucht so nie auf einem Server auf. */
export const globalCommands = [
  build("relay", "Status der App mit Knöpfen zum Koppeln und Entkoppeln", BotDM),
  build("pair", "Einmalcode, um die Companion-App zu koppeln", BotDM),
  build("unpair", "Gekoppelte App abmelden", BotDM),
  build("status", "Zustand anzeigen", BotDM, Guild),
];
export const guildCommands = [
  build("join", "Kommt in deinen Sprachkanal", Guild),
  build("leave", "Verlässt den Sprachkanal", Guild),
  build("test", "Spielt einen kurzen Testton", Guild),
];
export const DM_ONLY: ReadonlySet<string> = new Set(["relay", "pair", "unpair"]);
/** Kennung für die globalen Befehle beim Eintragen (Server-Kennungen sind reine Zahlen). */
export const GLOBAL = "global";

const RETRY_MS = 60_000;

/**
 * Liefert eine Funktion „trag die Befehle auf diesem Server ein“. Scheitert das, läuft der Bot weiter und versucht es erneut
 * (ein Absturz brächte nur eine Anmeldeschleife). `present` verhindert Versuche auf Servern, die der Bot verlassen hat.
 */
export function createRegistrar(set: (guildId: string) => Promise<unknown>, present: (guildId: string) => boolean, onError: (guildId: string, e: Error) => void, retryMs = RETRY_MS) {
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const register = async (guildId: string): Promise<void> => {
    clearTimeout(waiting.get(guildId));
    waiting.delete(guildId);
    if (!present(guildId)) return;
    try { await set(guildId); }
    catch (e) {
      onError(guildId, e as Error);
      clearTimeout(waiting.get(guildId));
      const timer = setTimeout(() => void register(guildId), retryMs);
      timer.unref?.();
      waiting.set(guildId, timer);
    }
  };
  return register;
}
