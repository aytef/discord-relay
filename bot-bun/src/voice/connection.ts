import { VoiceConnectionStatus, entersState, joinVoiceChannel, type VoiceConnection } from "@discordjs/voice";
import type { VoiceBasedChannel } from "discord.js";
import { createLivePlayer } from "./player.ts";

const IDLE_LEAVE_MS = 5 * 60_000;

/**
 * Die Sprachverbindung des Bots; es gibt immer höchstens eine, auf welchem Server auch immer. Wem sie gerade gehört,
 * entscheidet arbiter.ts. `connect` ist nur für Tests austauschbar.
 */
export function createVoice(log: (m: string) => void = console.log, connect: typeof joinVoiceChannel = joinVoiceChannel, followServers: () => boolean = () => true) {
  const live = createLivePlayer();
  let connection: VoiceConnection | null = null, channelName: string | null = null, playing = false;
  let idle: NodeJS.Timeout | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let followTarget: string | null = null;
  live.player.on("error", (e) => log(`Wiedergabe: ${e.message}`));

  const leave = () => {
    clearTimeout(idle);
    playing = false;
    live.end();
    if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    connection = null; channelName = null;
  };
  const armIdle = () => { clearTimeout(idle); idle = setTimeout(() => { if (!playing && connection) { log("Längere Zeit nichts abgespielt: ich verlasse den Kanal."); leave(); } }, IDLE_LEAVE_MS); idle.unref(); };

  /** Beitritte nacheinander: Befehl, App-Start und Nachfolgen dürfen sich nicht ins Gehege kommen. */
  const inTurn = (task: () => Promise<void>) => {
    const done = queue.then(task);
    queue = done.catch(() => {});
    return done;
  };

  async function enter(channel: VoiceBasedChannel) {
    if (connection && connection.joinConfig.channelId === channel.id && connection.state.status === VoiceConnectionStatus.Ready) return;
    if (!channel.joinable) throw new Error(`Ich darf „${channel.name}“ nicht betreten (Rechte: Verbinden)`);
    const previous = connection;
    // je Server hat Discord nur eine Verbindung; auf einem ANDEREN Server bliebe die alte sonst bestehen
    if (previous && previous.joinConfig.guildId !== channel.guild.id) {
      connection = null;
      if (previous.state.status !== VoiceConnectionStatus.Destroyed) previous.destroy();
    }
    const next = connect({ channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: true, selfMute: false });
    connection = next;
    channelName = channel.name;
    // beim Wechsel auf demselben Server kommt dasselbe Objekt zurück: nicht doppelt zuhören
    if (next !== previous) {
      next.on("error", (e) => log(`Sprachverbindung: ${e.message}`));
      next.on(VoiceConnectionStatus.Disconnected, () => {
        // Kanalwechsel oder kurzer Abbruch erholen sich selbst; ein Rauswurf nicht
        void Promise.race([entersState(next, VoiceConnectionStatus.Signalling, 5000), entersState(next, VoiceConnectionStatus.Connecting, 5000)])
          .catch(() => { if (connection === next) { log("Vom Kanal getrennt."); leave(); } });
      });
    }
    try { await entersState(next, VoiceConnectionStatus.Ready, 20_000); }
    catch { if (connection === next) leave(); throw new Error("Sprachverbindung kam nicht zustande (UDP gesperrt oder Verschlüsselung gescheitert?)"); }
    next.subscribe(live.player);
    if (!playing) armIdle();
  }
  const join = (channel: VoiceBasedChannel) => inTurn(() => enter(channel));

  /** Der Besitzer ist in einen anderen Kanal gegangen: mitkommen, aber nur, wenn der Bot gerade in einem Kanal ist. */
  const follow = (channel: VoiceBasedChannel) => {
    followTarget = channel.id;
    return inTurn(async () => {
      // inzwischen weitergezogen (der letzte Wechsel gewinnt) oder /leave
      if (followTarget !== channel.id || !connection || connection.joinConfig.channelId === channel.id) return;
      // abschaltbar ist nur das Folgen von selbst: ein neuer Start oder /join holt den Bot weiterhin auf jeden Server
      if (connection.joinConfig.guildId !== channel.guild.id && !followServers()) return;
      await enter(channel);
      log(`Ich folge nach „${channel.name}“ (${channel.guild.name}).`);
    });
  };

  async function start(channel: VoiceBasedChannel) {
    await join(channel);
    clearTimeout(idle);
    live.begin();
    playing = true;
  }
  const push = (packet: Buffer) => { if (playing) live.jitter.push(packet); };
  const stop = () => { if (!playing) return; playing = false; live.end(); if (connection) armIdle(); };
  const status = () => ({ channel: channelName, buffered: live.jitter.size, dropped: live.jitter.dropped, underruns: live.jitter.underruns });

  return { start, push, stop, leave, status, join, follow, busy: () => playing };
}
