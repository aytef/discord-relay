import { generateDependencyReport } from "@discordjs/voice";
import { Client, Events, GatewayIntentBits, MessageFlags, type ButtonInteraction, type ChatInputCommandInteraction, type VoiceBasedChannel } from "discord.js";
import { Access } from "./store/access.ts";
import { createArbiter } from "./voice/arbiter.ts";
import { DM_ONLY, GLOBAL, createRegistrar, globalCommands, guildCommands } from "./discord/commands.ts";
import { loadConfig } from "./config.ts";
import { BUTTON, pairedMessage, pairingEmbed, relayPanel, unpairedEmbed } from "./discord/embeds.ts";
import { createManagement } from "./discord/manage.ts";
import { emit, failure, watchParent } from "./local.ts";
import { createPairingNotice } from "./discord/notice.ts";
import { CODE_TTL_MS, Pairing } from "./store/pairing.ts";
import { createPresence } from "./discord/presence.ts";
import { createRelay } from "./relay/server.ts";
import { Settings } from "./store/settings.ts";
import { testTone } from "./voice/tone.ts";
import { createVoice } from "./voice/connection.ts";

let config: ReturnType<typeof loadConfig>;
try { config = loadConfig(); }
catch (e) {
  if (process.env.RELAY_LOCAL === "1") emit({ event: "error", code: "config", message: (e as Error).message });
  throw e;
}
const access = new Access(config.dataDir, config.ownerId);
const pairing = new Pairing(config.dataDir, config.ownerId);
const settings = new Settings(config.dataDir);
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

/** Auf allen Servern des Bots suchen; ein Konto ist immer nur in einem Sprachkanal. */
async function channelOf(userId: string): Promise<VoiceBasedChannel | null> {
  for (const guild of client.guilds.cache.values()) {
    const channel = guild.voiceStates.cache.get(userId)?.channel;
    if (channel) return channel;
  }
  return null;
}
const arbiter = createArbiter({ voice: createVoice(console.log, undefined, () => settings.followServers), channelOf, isOwner: (id) => access.isOwner(id), onTaken: (id) => relay.taken(id) });
const relay = createRelay({
  pairing, sink: arbiter, host: config.host, port: config.port,
  allowed: (id) => access.has(id),
  // lokal koppelt sich die App bei jedem Start selbst: dafür keine Nachricht an den Benutzer
  onPaired: (id) => { if (!config.local) void noticeFor(id).send(); },
});

const notices = new Map<string, ReturnType<typeof createPairingNotice<ReturnType<typeof privately>>>>();
const privately = (message: ReturnType<typeof pairedMessage>) => ({ ...message, flags: MessageFlags.Ephemeral } as const);
/** Je Benutzer eine eigene Bestätigung: sie darf nie bei einem anderen landen. */
function noticeFor(userId: string) {
  let notice = notices.get(userId);
  if (!notice) {
    notice = createPairingNotice(
      () => {
        const message = pairedMessage(Date.now());
        return { followUp: privately(message), direct: () => client.users.send(userId, message) };
      },
      (e) => console.error(`Bestätigung des Koppelns: ${e.message}`),
    );
    notices.set(userId, notice);
  }
  return notice;
}

const invite = (id: string) => `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot%20applications.commands&permissions=3146752`;

const newPairing = (userId: string) => ({ embeds: [pairingEmbed(pairing.createCode(userId), Date.now() + CODE_TTL_MS, config.publicUrl)], flags: MessageFlags.Ephemeral } as const);
const panel = (userId: string) => relayPanel({
  ...arbiter.status(userId), paired: pairing.paired(userId), connected: relay.connected(userId), sending: arbiter.sending(userId), busyBy: arbiter.busyBy(userId), manager: access.isOwner(userId), followServers: settings.followServers, local: config.local,
  invite: access.isOwner(userId) && client.application ? invite(client.application.id) : undefined,
}, Date.now());
/** Abmelden und sagen, ob es etwas abzumelden gab. */
const unpair = (userId: string) => {
  const was = pairing.paired(userId);
  pairing.revoke(userId);
  relay.disconnect(userId);
  return { embeds: [unpairedEmbed(was)], flags: MessageFlags.Ephemeral } as const;
};
/** Freischaltung entziehen: danach ist nichts mehr übrig, womit der Benutzer senden könnte. */
function removeUser(userId: string): boolean {
  if (!access.remove(userId)) return false;
  unpair(userId);
  arbiter.release(userId);
  notices.delete(userId);
  return true;
}

const manage = createManagement({ client, access, settings, remove: removeUser, panel, local: config.local });
const presence = createPresence({
  occupant: () => arbiter.occupant(),
  nameOf: async (id) => (await client.users.fetch(id)).displayName,
  apply: (p) => void client.user?.setPresence(p),
});
const showPresence = () => { if (client.isReady()) presence.update().catch((e) => console.error(`Statusanzeige: ${(e as Error).message}`)); };

const register = createRegistrar(
  (id) => id === GLOBAL ? client.application!.commands.set(globalCommands) : client.application!.commands.set(guildCommands, id),
  (id) => id === GLOBAL || client.guilds.cache.has(id),
  (id, e) => console.error(`Slash-Befehle (${id === GLOBAL ? "global" : `Server ${id}`}) nicht eingetragen: ${e.message}\nBot mit diesem Link (neu) einladen:\n${invite(client.application!.id)}\nNächster Versuch in 60 s.`),
);
client.once(Events.ClientReady, (c) => {
  console.log(`Angemeldet als ${c.user.tag}, auf ${c.guilds.cache.size} Server(n). Weitere hinzufügen:\n${invite(c.application.id)}`);
  for (const id of [GLOBAL, ...c.guilds.cache.keys()]) void register(id);
  showPresence();
  setInterval(showPresence, 3000);
});
client.on(Events.ShardReady, () => presence.reset());
client.on(Events.ShardResume, () => presence.reset());
client.on(Events.GuildCreate, (guild) => void register(guild.id));
// wem der Bot gerade gehört, dem folgt er, auch auf einen anderen Server
client.on(Events.VoiceStateUpdate, (before, after) => {
  if (!after.channel || after.channelId === before.channelId) return;
  arbiter.follow(after.id, after.channel).catch((e) => console.error(`Nachfolgen nicht möglich: ${(e as Error).message}`));
});
client.on(Events.Error, (e) => console.error(`Discord: ${e.message}`));

const NOT_ALLOWED = "Du darfst diesen Bot nicht benutzen.";
const DM_NEEDED = "Das geht nur in der Direktnachricht an mich.";
// ein Code oder Entkoppeln von hier würde die App abhängen, die den Bot gestartet hat; andere Geräte erreichen ihn nicht
const LOCAL_PAIRING = "Dieser Bot läuft lokal in der Companion-App. Sie koppelt sich selbst.";
const refuse = (i: ButtonInteraction, content: string) => i.reply({ content, flags: MessageFlags.Ephemeral });

/** Die Knöpfe unter /relay und in der Kopplungsbestätigung. Berechtigung wird bei JEDEM Klick geprüft: Nachrichten bleiben stehen. */
async function onButton(i: ButtonInteraction) {
  const userId = i.user.id;
  if (!access.has(userId)) return void (await refuse(i, NOT_ALLOWED));
  if (i.inGuild()) return void (await refuse(i, DM_NEEDED));
  if (config.local && (i.customId === BUTTON.pair || i.customId === BUTTON.unpair)) return void (await refuse(i, LOCAL_PAIRING));
  if (i.customId === BUTTON.pair) { noticeFor(userId).remember(i); await i.reply(newPairing(userId)); }
  // als eigene Nachricht, damit die Bestätigung stehen bleibt
  else if (i.customId === BUTTON.show) await i.reply({ ...panel(userId), flags: MessageFlags.Ephemeral });
  else if (i.customId === BUTTON.refresh) await i.update(panel(userId));
  else if (i.customId === BUTTON.unpair) {
    const result = unpair(userId);
    await i.update(panel(userId)); // das Panel zeigt gleich den neuen Stand
    await i.followUp(result);
  }
}

async function onCommand(i: ChatInputCommandInteraction) {
  const userId = i.user.id, name = i.commandName;
  // Nennungen lösen keine Benachrichtigung aus
  const reply = (content: string) => i.deferred ? i.editReply({ content, allowedMentions: { parse: [] } }) : i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  // wer koppeln darf, darf über den Bot Ton senden
  if (!access.has(userId)) return void (await reply(NOT_ALLOWED));
  // zusätzlich zur Beschränkung beim Eintragen: Discord zeigt alte Befehle noch eine Weile an
  if (DM_ONLY.has(name) && i.inGuild()) return void (await reply(DM_NEEDED));
  if (config.local && (name === "pair" || name === "unpair")) return void (await reply(LOCAL_PAIRING));
  try {
    if (name === "relay") return void (await i.reply({ ...panel(userId), flags: MessageFlags.Ephemeral }));
    if (name === "pair") { noticeFor(userId).remember(i); return void (await i.reply(newPairing(userId))); }
    if (name === "unpair") return void (await i.reply(unpair(userId)));
    if (name === "status") {
      const s = arbiter.status(userId), other = arbiter.busyBy(userId);
      return void (await reply(`Kanal: ${s.channel ?? "keiner"} · App gekoppelt: ${pairing.paired(userId) ? "ja" : "nein"} · sendet: ${arbiter.sending(userId) ? "ja" : "nein"} · Puffer: ${s.buffered} · verworfen: ${s.dropped} · Aussetzer: ${s.underruns}${other ? ` · belegt von <@${other}>` : ""}`));
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral }); // Beitreten kann länger als 3 s dauern
    if (name === "leave") { await arbiter.leave(userId); return void (await reply("Bin raus.")); }
    if (name === "join") return void (await reply(`Bin in „${(await arbiter.join(userId)).name}“.`));
    if (arbiter.sending(userId)) return void (await reply("Gerade sendet deine App. Stoppe sie für den Testton."));
    await arbiter.start(userId);
    const frames = testTone();
    let n = 0;
    // im Takt zuliefern wie die App, damit auch der Puffer mitgeprüft wird
    const began = Date.now();
    const feed = setInterval(() => {
      while (n < frames.length && n * 20 <= Date.now() - began + 100) arbiter.push(userId, frames[n++]!);
      if (n >= frames.length) { clearInterval(feed); setTimeout(() => arbiter.stop(userId), 600); }
    }, 20);
    await reply("Testton läuft (tief, dann hoch).");
  } catch (e) {
    console.error(e);
    await reply(`Fehler: ${(e as Error).message}`).catch(() => {});
  }
}

client.on(Events.InteractionCreate, async (i) => {
  const failed = (what: string) => (e: unknown) => console.error(`${what}: ${(e as Error).message}`);
  if ((i.isButton() || i.isStringSelectMenu() || i.isModalSubmit()) && i.customId.startsWith("users:")) await manage(i).catch(failed(`Verwaltung ${i.customId}`));
  else if (i.isButton()) await onButton(i).catch(failed(`Knopf ${i.customId}`));
  else if (i.isChatInputCommand()) await onCommand(i).catch(failed(`Befehl ${i.commandName}`));
});

const bye = async () => { relay.close(); await arbiter.leave(config.ownerId); await client.destroy(); process.exit(0); };
process.on("SIGINT", bye);
process.on("SIGTERM", bye);
if (config.local) {
  // endet die App, endet der Bot; hängt das Aufräumen, spätestens nach drei Sekunden
  watchParent(process.stdin, () => { setTimeout(() => process.exit(0), 3000).unref(); void bye(); });
  client.once(Events.ClientReady, (c) => emit({ event: "ready", port: relay.port, code: pairing.createCode(config.ownerId), bot: c.user.tag, invite: invite(c.application.id), servers: c.guilds.cache.size }));
  const servers = () => { if (client.isReady()) emit({ event: "servers", servers: client.guilds.cache.size }); };
  client.on(Events.GuildCreate, servers);
  client.on(Events.GuildDelete, servers);
}

console.log(`Relay hört auf ${config.host}:${relay.port} (WebSocket unter /relay)`);
console.log(generateDependencyReport());
try { await client.login(config.token); }
catch (e) {
  if (!config.local) throw e;
  emit(failure(e));
  process.exit(1);
}
