import { VoiceConnectionStatus, entersState, joinVoiceChannel, type VoiceConnection } from "@discordjs/voice";
import type { VoiceBasedChannel } from "discord.js";
import { createLivePlayer } from "./player.ts";
import type { VoiceSink } from "./sink.ts";

const IDLE_LEAVE_MS = 5 * 60_000;

/** Die Sprachverbindung des Bots. `ownerChannel` liefert den Kanal, in dem der Besitzer gerade ist. */
export function createDiscordSink(ownerChannel: () => Promise<VoiceBasedChannel | null>, log: (m: string) => void = console.log) {
  const live = createLivePlayer();
  let connection: VoiceConnection | null = null, channelName: string | null = null, playing = false;
  let idle: NodeJS.Timeout | undefined;
  live.player.on("error", (e) => log(`Wiedergabe: ${e.message}`));

  const leave = () => {
    clearTimeout(idle);
    playing = false;
    live.end();
    if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    connection = null; channelName = null;
  };
  const armIdle = () => { clearTimeout(idle); idle = setTimeout(() => { if (!playing && connection) { log("Längere Zeit nichts abgespielt: ich verlasse den Kanal."); leave(); } }, IDLE_LEAVE_MS); idle.unref(); };

  async function join(channel: VoiceBasedChannel) {
    if (connection && connection.joinConfig.channelId === channel.id && connection.state.status === VoiceConnectionStatus.Ready) return;
    if (!channel.joinable) throw new Error(`Ich darf „${channel.name}“ nicht betreten (Rechte: Verbinden)`);
    const next = joinVoiceChannel({ channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: true, selfMute: false });
    connection = next;
    channelName = channel.name;
    next.on("error", (e) => log(`Sprachverbindung: ${e.message}`));
    next.on(VoiceConnectionStatus.Disconnected, () => {
      // Kanalwechsel oder kurzer Abbruch erholen sich selbst; ein Rauswurf nicht
      void Promise.race([entersState(next, VoiceConnectionStatus.Signalling, 5000), entersState(next, VoiceConnectionStatus.Connecting, 5000)])
        .catch(() => { if (connection === next) { log("Vom Kanal getrennt."); leave(); } });
    });
    try { await entersState(next, VoiceConnectionStatus.Ready, 20_000); }
    catch { if (connection === next) leave(); throw new Error("Sprachverbindung kam nicht zustande (UDP gesperrt oder Verschlüsselung gescheitert?)"); }
    next.subscribe(live.player);
    armIdle();
  }

  const sink: VoiceSink = {
    async start() {
      if (!connection) {
        const channel = await ownerChannel();
        if (!channel) throw new Error("Du bist in keinem Sprachkanal: tritt einem bei und starte dann erneut");
        await join(channel);
      }
      clearTimeout(idle);
      live.begin();
      playing = true;
    },
    push(packet) { if (playing) live.jitter.push(packet); },
    stop() { if (!playing) return; playing = false; live.end(); if (connection) armIdle(); },
    leave,
    status: () => ({ channel: channelName, buffered: live.jitter.size, dropped: live.jitter.dropped, underruns: live.jitter.underruns }),
  };
  return { ...sink, join, busy: () => playing };
}
