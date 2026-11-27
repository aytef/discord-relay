// Verwalter-Optionen komplett über Embeds: Knöpfe unter /relay (Benutzer verwalten, Serverfolgen), nur für den Verwalter in der DM.
import { MessageFlags, type ButtonInteraction, type Client, type Guild, type GuildMember, type ModalSubmitInteraction, type StringSelectMenuInteraction } from "discord.js";
import { MAX_ALLOWED, type Access } from "../store/access.ts";
import { USERS, addUserModal, usersMessage, type relayPanel } from "./embeds.ts";
import { findUsers, type Candidate, type Directory } from "./lookup.ts";
import type { Settings } from "../store/settings.ts";

const candidate = (m: GuildMember): Candidate => ({ id: m.id, username: m.user.username, name: m.displayName, bot: m.user.bot });
/** Beides geht ohne die privilegierte Berechtigung „Server Members“. */
const directory = (guild: Guild): Directory => ({
  get: (id) => guild.members.fetch({ user: id, force: true }).then(candidate, () => null),
  search: async (query) => [...(await guild.members.search({ query, limit: 10 })).values()].map(candidate),
});

type Options = {
  client: Client;
  access: Access;
  settings: Settings;
  /** Freischaltung entziehen samt Abmelden; `false`, wenn es keine gab */
  remove: (userId: string) => boolean;
  /** Antwort für „Zurück zum Status“ */
  panel: (userId: string) => ReturnType<typeof relayPanel>;
  /** in der Companion-App gibt es keine weiteren Benutzer, nur „Serverfolgen“ */
  local?: boolean;
};

export type ManageInteraction = ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;

export function createManagement({ client, access, settings, remove, panel, local }: Options) {
  const directories = () => [...client.guilds.cache.values()].map(directory);
  const view = (v: Parameters<typeof usersMessage>[1] = {}) => ({ ...usersMessage(access.list(), v), allowedMentions: { parse: [] as never[] } });

  function allow(c: Candidate): string {
    if (c.bot) return "Bots lassen sich nicht freischalten.";
    const result = access.add(c.id, c.username);
    return result === "added" ? `${c.name} ist freigeschaltet. Zum Koppeln schickt die Person dem Bot per DM /relay.`
      : result === "exists" ? `${c.name} ist schon freigeschaltet.` : `Es sind höchstens ${MAX_ALLOWED} Benutzer möglich.`;
  }

  /** Berechtigung wird bei JEDER Aktion geprüft: die Nachrichten bleiben in Discord stehen. */
  return async function handle(i: ManageInteraction) {
    const refuse = (content: string) => i.reply({ content, flags: MessageFlags.Ephemeral });
    if (!access.isOwner(i.user.id)) return void (await refuse("Das darf nur der Verwalter des Bots."));
    if (i.inGuild()) return void (await refuse("Das geht nur in der Direktnachricht an mich."));
    // alte Nachrichten aus dem Serverbetrieb behalten ihre Knöpfe
    if (local && i.customId !== USERS.follow) return void (await refuse("Dieser Bot läuft lokal in der Companion-App. Dort gibt es keine weiteren Benutzer."));

    if (i.isButton()) {
      if (i.customId === USERS.open) await i.update(view());
      else if (i.customId === USERS.back) await i.update(panel(i.user.id));
      else if (i.customId === USERS.add) await i.showModal(addUserModal());
      else if (i.customId === USERS.follow) {
        settings.setFollowServers(!settings.followServers);
        await i.update(panel(i.user.id));
      }
    } else if (i.isStringSelectMenu()) {
      const id = i.values[0]!;
      if (i.customId === USERS.remove) {
        const name = access.list().find((u) => u.id === id)?.name ?? id;
        await i.update(view({ notice: remove(id) ? `${name} ist entfernt und abgemeldet.` : "War schon entfernt." }));
      } else if (i.customId === USERS.pick) {
        await i.deferUpdate();
        // neu nachschlagen statt der Anzeige zu glauben: die Auswahl kann alt sein
        const { exact } = await findUsers(id, directories());
        await i.editReply(view({ notice: exact ? allow(exact) : "Diese Person ist auf keinem Server mit dem Bot." }));
      }
    } else if (i.isModalSubmit() && i.customId === USERS.modal && i.isFromMessage()) {
      await i.deferUpdate(); // die Suche kann länger als 3 s dauern
      try {
        const { exact, candidates } = await findUsers(i.fields.getTextInputValue(USERS.input), directories());
        await i.editReply(view(exact ? { notice: allow(exact) } : candidates.length
          ? { notice: "Kein genauer Benutzername. Bitte wähle aus.", candidates }
          : { notice: "Niemand gefunden. Gesucht wird unter den Mitgliedern der Server mit dem Bot; mit der Benutzer-ID klappt es sicher." }));
      } catch (e) {
        console.error(`Benutzersuche: ${(e as Error).message}`);
        await i.editReply(view({ notice: "Die Suche ist fehlgeschlagen. Versuch es mit der Benutzer-ID." }));
      }
    }
  };
}
