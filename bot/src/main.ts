import { generateDependencyReport } from "@discordjs/voice";
import { Client, Events, GatewayIntentBits, MessageFlags, type ButtonInteraction, type VoiceBasedChannel } from "discord.js";
import { DM_ONLY, GLOBAL, createRegistrar, globalCommands, guildCommands } from "./commands.ts";
import { loadConfig } from "./config.ts";
import { createPairingNotice } from "./notice.ts";
import { BUTTON, pairedMessage, pairingEmbed, relayPanel, unpairedEmbed } from "./embeds.ts";
import { CODE_TTL_MS, Pairing } from "./pairing.ts";
import { createRelay } from "./relay.ts";
import { testTone } from "./tone.ts";
import { createDiscordSink } from "./voice.ts";

const config = loadConfig();
const pairing = new Pairing(config.dataDir);
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

/** Auf allen Servern des Bots suchen; ein Konto ist immer nur in einem Sprachkanal. */
async function ownerChannel(): Promise<VoiceBasedChannel | null> {
  for (const guild of client.guilds.cache.values()) {
    const channel = guild.voiceStates.cache.get(config.ownerId)?.channel;
    if (channel) return channel;
  }
  return null;
}
const sink = createDiscordSink(ownerChannel);
const relay = createRelay({
  pairing, sink, host: config.host, port: config.port,
  onPaired: () => void notice.send(),
});
const notice = createPairingNotice(
  () => {
    const message = pairedMessage(Date.now());
    return { followUp: { ...message, flags: MessageFlags.Ephemeral } as const, direct: () => client.users.send(config.ownerId, message) };
  },
  (e) => console.error(`Bestätigung des Koppelns: ${e.message}`),
);

const newPairing = () => ({ embeds: [pairingEmbed(pairing.createCode(), Date.now() + CODE_TTL_MS, config.publicUrl)], flags: MessageFlags.Ephemeral } as const);
const panel = () => relayPanel({ ...sink.status(), paired: pairing.paired, connected: relay.connected(), sending: sink.busy() }, Date.now());
/** Abmelden und sagen, ob es etwas abzumelden gab. */
const unpair = () => {
  const was = pairing.paired;
  pairing.revoke();
  relay.disconnect();
  return { embeds: [unpairedEmbed(was)], flags: MessageFlags.Ephemeral } as const;
};

const invite = (id: string) => `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot%20applications.commands&permissions=3146752`;
const register = createRegistrar(
  (id) => id === GLOBAL ? client.application!.commands.set(globalCommands) : client.application!.commands.set(guildCommands, id),
  (id) => id === GLOBAL || client.guilds.cache.has(id),
  (id, e) => console.error(`Slash-Befehle (${id === GLOBAL ? "global" : `Server ${id}`}) nicht eingetragen: ${e.message}\nBot mit diesem Link (neu) einladen:\n${invite(client.application!.id)}\nNächster Versuch in 60 s.`),
);
client.once(Events.ClientReady, (c) => {
  console.log(`Angemeldet als ${c.user.tag}, auf ${c.guilds.cache.size} Server(n). Weitere hinzufügen:\n${invite(c.application.id)}`);
  for (const id of [GLOBAL, ...c.guilds.cache.keys()]) void register(id);
});
client.on(Events.GuildCreate, (guild) => void register(guild.id));
// dem Besitzer folgen, auch auf einen anderen Server
client.on(Events.VoiceStateUpdate, (before, after) => {
  if (after.id !== config.ownerId || !after.channel || after.channelId === before.channelId) return;
  sink.follow(after.channel).catch((e) => console.error(`Nachfolgen nicht möglich: ${(e as Error).message}`));
});
client.on(Events.Error, (e) => console.error(`Discord: ${e.message}`));

/** Die Knöpfe unter /relay. */
async function onButton(i: ButtonInteraction) {
  if (i.user.id !== config.ownerId) return void (await i.reply({ content: "Dieser Bot gehört jemand anderem.", flags: MessageFlags.Ephemeral }));
  if (i.inGuild()) return void (await i.reply({ content: "Das geht nur in der Direktnachricht an mich.", flags: MessageFlags.Ephemeral }));
  if (i.customId === BUTTON.pair) { notice.remember(i); await i.reply(newPairing()); }
  // als eigene Nachricht, damit die Bestätigung stehen bleibt
  else if (i.customId === BUTTON.show) await i.reply({ ...panel(), flags: MessageFlags.Ephemeral });
  else if (i.customId === BUTTON.refresh) await i.update(panel());
  else if (i.customId === BUTTON.unpair) {
    const result = unpair();
    await i.update(panel()); // das Panel zeigt gleich den neuen Stand
    await i.followUp(result);
  }
}

client.on(Events.InteractionCreate, async (i) => {
  if (i.isButton()) return void onButton(i).catch((e) => console.error(`Knopf ${i.customId}: ${(e as Error).message}`));
  if (!i.isChatInputCommand()) return;
  const reply = (content: string) => i.deferred ? i.editReply(content) : i.reply({ content, flags: MessageFlags.Ephemeral });
  // nur der Besitzer: wer koppeln darf, darf in dessen Namen Ton senden
  if (i.user.id !== config.ownerId) return void reply("Dieser Bot gehört jemand anderem.");
  // zusätzlich zur Beschränkung beim Eintragen: Discord zeigt alte Befehle noch eine Weile an
  if (DM_ONLY.has(i.commandName) && i.inGuild()) return void reply("Das geht nur in der Direktnachricht an mich.");
  try {
    if (i.commandName === "relay") return void (await i.reply({ ...panel(), flags: MessageFlags.Ephemeral }));
    if (i.commandName === "pair") { notice.remember(i); return void (await i.reply(newPairing())); }
    if (i.commandName === "unpair") return void (await i.reply(unpair()));
    if (i.commandName === "leave") { sink.leave(); return void reply("Bin raus."); }
    if (i.commandName === "status") {
      const s = sink.status();
      return void reply(`Kanal: ${s.channel ?? "keiner"} · App gekoppelt: ${pairing.paired ? "ja" : "nein"} · sendet: ${sink.busy() ? "ja" : "nein"} · Puffer: ${s.buffered} · verworfen: ${s.dropped} · Aussetzer: ${s.underruns}`);
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral }); // Beitreten kann länger als 3 s dauern
    const channel = await ownerChannel();
    if (!channel) return void reply("Du bist in keinem Sprachkanal.");
    if (i.commandName === "test" && sink.busy()) return void reply("Gerade sendet die App. Stoppe sie für den Testton.");
    await sink.join(channel);
    if (i.commandName === "join") return void reply(`Bin in „${channel.name}“.`);
    await sink.start();
    const frames = testTone();
    let n = 0;
    // im Takt zuliefern wie die App, damit auch der Puffer mitgeprüft wird
    const began = Date.now();
    const feed = setInterval(() => {
      while (n < frames.length && n * 20 <= Date.now() - began + 100) sink.push(frames[n++]!);
      if (n >= frames.length) { clearInterval(feed); setTimeout(() => sink.stop(), 600); }
    }, 20);
    await reply("Testton läuft (tief, dann hoch).");
  } catch (e) {
    console.error(e);
    await reply(`Fehler: ${(e as Error).message}`).catch(() => {});
  }
});

console.log(`Relay hört auf ${config.host}:${relay.port} (WebSocket unter /relay)`);
console.log(generateDependencyReport());
await client.login(config.token);

const bye = async () => { sink.leave(); relay.close(); await client.destroy(); process.exit(0); };
process.on("SIGINT", bye);
process.on("SIGTERM", bye);
