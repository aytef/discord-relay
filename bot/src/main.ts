import { generateDependencyReport } from "@discordjs/voice";
import { ApplicationIntegrationType, Client, Events, GatewayIntentBits, InteractionContextType, MessageFlags, SlashCommandBuilder, type VoiceBasedChannel } from "discord.js";
import { loadConfig } from "./config.ts";
import { CODE_TTL_MS, Pairing } from "./pairing.ts";
import { createRelay } from "./relay.ts";
import { testTone } from "./tone.ts";
import { createDiscordSink } from "./voice.ts";

const config = loadConfig();
const pairing = new Pairing(config.dataDir);
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

async function ownerChannel(): Promise<VoiceBasedChannel | null> {
  const guild = await client.guilds.fetch(config.guildId);
  const state = guild.voiceStates.cache.get(config.ownerId);
  return state?.channelId ? ((await guild.channels.fetch(state.channelId)) as VoiceBasedChannel | null) : null;
}
const sink = createDiscordSink(ownerChannel);
const relay = createRelay({ pairing, sink, host: config.host, port: config.port });

const commands = [
  ["join", "Kommt in deinen Sprachkanal"], ["leave", "Verlässt den Sprachkanal"], ["test", "Spielt einen kurzen Testton"],
  ["pair", "Einmalcode, um die Companion-App zu koppeln"], ["unpair", "Gekoppelte App abmelden"], ["status", "Zustand anzeigen"],
].map(([name, description]) => new SlashCommandBuilder().setName(name!).setDescription(description!)
  .setContexts(InteractionContextType.Guild).setIntegrationTypes(ApplicationIntegrationType.GuildInstall).toJSON());

client.once(Events.ClientReady, (c) => {
  console.log(`Angemeldet als ${c.user.tag}.`);
  // Scheitert das Eintragen, läuft der Bot weiter und versucht es erneut: ein Absturz brächte nur eine Anmeldeschleife
  const register = async () => {
    try {
      await c.application.commands.set(commands, config.guildId);
      console.log("Slash-Befehle für den Server eingetragen.");
    } catch (e) {
      console.error(`Slash-Befehle nicht eingetragen: ${(e as Error).message}\nBot mit diesem Link (neu) einladen, DISCORD_GUILD_ID prüfen:\n` +
        `https://discord.com/oauth2/authorize?client_id=${c.application.id}&scope=bot%20applications.commands&permissions=3146752\nNächster Versuch in 60 s.`);
      setTimeout(register, 60_000);
    }
  };
  void register();
});
client.on(Events.Error, (e) => console.error(`Discord: ${e.message}`));

client.on(Events.InteractionCreate, async (i) => {
  if (!i.isChatInputCommand() || i.guildId !== config.guildId) return;
  const reply = (content: string) => i.deferred ? i.editReply(content) : i.reply({ content, flags: MessageFlags.Ephemeral });
  // nur der Besitzer: wer koppeln darf, darf in dessen Namen Ton senden
  if (i.user.id !== config.ownerId) return void reply("Dieser Bot gehört jemand anderem.");
  try {
    if (i.commandName === "pair") {
      const code = pairing.createCode();
      return void reply(`Code: **${code}** (gültig ${CODE_TTL_MS / 60_000} Minuten, nur einmal)${config.publicUrl ? `\nServer-Adresse in der App: \`${config.publicUrl}\`` : ""}\nEine bisher gekoppelte App wird beim Einlösen abgemeldet.`);
    }
    if (i.commandName === "unpair") { pairing.revoke(); relay.disconnect(); return void reply("Abgemeldet. Zum erneuten Koppeln: /pair"); }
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
