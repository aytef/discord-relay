import { describe, expect, test } from "bun:test";
import { VoiceConnectionStatus } from "@discordjs/voice";
import { EventEmitter } from "node:events";
import { InteractionContextType } from "discord.js";
import { DM_ONLY, createRegistrar, globalCommands, guildCommands } from "../src/discord/commands.ts";
import { createVoice } from "../src/voice/connection.ts";

/** Nachbau wie in der Bibliothek: je Server eine Verbindung, ein erneuter Beitritt dort liefert dasselbe Objekt. */
function fakeDiscord() {
  const open = new Map<string, any>();
  const joins: string[] = [];
  const connect = ((o: { channelId: string; guildId: string }) => {
    joins.push(o.channelId);
    let c = open.get(o.guildId);
    if (!c) {
      c = Object.assign(new EventEmitter(), {
        state: { status: VoiceConnectionStatus.Ready as string }, joinConfig: { ...o },
        subscribe: () => undefined,
        destroy() { c.state = { status: VoiceConnectionStatus.Destroyed }; open.delete(o.guildId); },
      });
      open.set(o.guildId, c);
    }
    c.joinConfig = { ...o };
    return c;
  }) as any;
  return { open, joins, connect, channels: () => [...open.values()].map((c) => c.joinConfig.channelId) };
}
const channel = (id: string, guild: string, joinable = true) => ({ id, name: id, joinable, guild: { id: guild, name: guild, voiceAdapterCreator: () => ({}) } }) as any;
const setup = () => { const d = fakeDiscord(); return { d, sink: createVoice(() => {}, d.connect) }; };

describe("dem Besitzer folgen", () => {
  test("auch auf einen anderen Server, mit nur einer Verbindung", async () => {
    const { d, sink } = setup();
    await sink.start(channel("a1", "A"));
    await sink.follow(channel("b1", "B"));
    expect(d.channels()).toEqual(["b1"]);
    expect(sink.status().channel).toBe("b1");
    expect(sink.busy()).toBe(true); // die Wiedergabe läuft weiter
    sink.leave();
  });

  test("Wechsel auf demselben Server hängt keine Zuhörer doppelt an", async () => {
    const { d, sink } = setup();
    await sink.join(channel("a1", "A"));
    await sink.follow(channel("a2", "A"));
    await sink.follow(channel("a3", "A"));
    expect(d.channels()).toEqual(["a3"]);
    const connection = d.open.get("A");
    expect(connection.listenerCount(VoiceConnectionStatus.Disconnected)).toBe(1);
    expect(connection.listenerCount("error")).toBe(1);
    sink.leave();
  });

  test("ohne Verbindung (nie beigetreten oder /leave) kommt der Bot nicht von selbst", async () => {
    const { d, sink } = setup();
    await sink.follow(channel("b1", "B"));
    await sink.join(channel("a1", "A"));
    sink.leave();
    await sink.follow(channel("b1", "B"));
    expect(d.joins).toEqual(["a1"]);
  });

  test("bei schnellen Wechseln gewinnt der letzte", async () => {
    const { d, sink } = setup();
    await sink.join(channel("a1", "A"));
    await Promise.all([sink.follow(channel("b1", "B")), sink.follow(channel("c1", "C"))]);
    expect(d.channels()).toEqual(["c1"]);
    expect(d.joins).toEqual(["a1", "c1"]);
    sink.leave();
  });

  test("ohne Rechte im Ziel bleibt er, wo er ist", async () => {
    const { d, sink } = setup();
    await sink.start(channel("a1", "A"));
    await expect(sink.follow(channel("b1", "B", false))).rejects.toThrow("nicht betreten");
    expect(d.channels()).toEqual(["a1"]);
    expect(sink.busy()).toBe(true);
    await sink.follow(channel("c1", "C")); // ein Fehler blockiert spätere Wechsel nicht
    expect(d.channels()).toEqual(["c1"]);
    sink.leave();
  });
});

describe("Befehle eintragen", () => {
  test("nach einem Fehler erneut, aber nicht mehr, wenn der Bot den Server verlassen hat", async () => {
    let fail = 2, there = true;
    const done: string[] = [], errors: string[] = [];
    const register = createRegistrar(async (id) => { if (fail-- > 0) throw new Error("Missing Access"); done.push(id); }, () => there, (id) => errors.push(id), 5);
    await register("A");
    await Bun.sleep(40);
    expect([errors, done]).toEqual([["A", "A"], ["A"]]);
    there = false;
    await register("B");
    expect(done).toEqual(["A"]);
  });
});

describe("Serverfolgen abschaltbar", () => {
  test("aus: Kanalwechsel auf demselben Server ja, anderer Server nein; Umschalten wirkt sofort", async () => {
    const d = fakeDiscord();
    let on = false;
    const voice = createVoice(() => {}, d.connect, () => on);
    await voice.start(channel("a1", "A"));
    await voice.follow(channel("a2", "A"));
    await voice.follow(channel("b1", "B"));
    expect(d.channels()).toEqual(["a2"]);
    expect(voice.busy()).toBe(true);
    on = true;
    await voice.follow(channel("b1", "B"));
    expect(d.channels()).toEqual(["b1"]);
    voice.leave();
  });

  test("aus: ein ausdrücklicher Start oder Beitritt holt den Bot trotzdem auf den anderen Server", async () => {
    const d = fakeDiscord();
    const voice = createVoice(() => {}, d.connect, () => false);
    await voice.join(channel("a1", "A"));
    await voice.start(channel("b1", "B"));
    expect(d.channels()).toEqual(["b1"]);
    voice.leave();
  });
});

describe("Befehlsaufteilung", () => {
  const contexts = (list: typeof globalCommands) => Object.fromEntries(list.map((c) => [c.name, [...(c.contexts ?? [])].sort()]));
  test("koppeln nur per DM, Sprachbefehle nur auf Servern, kein Name doppelt", () => {
    expect(contexts(globalCommands)).toEqual({ relay: [InteractionContextType.BotDM], pair: [InteractionContextType.BotDM], unpair: [InteractionContextType.BotDM], status: [InteractionContextType.Guild, InteractionContextType.BotDM] });
    expect(Object.values(contexts(guildCommands))).toEqual(Array(3).fill([InteractionContextType.Guild]));
    const names = [...globalCommands, ...guildCommands].map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect([...DM_ONLY].every((n) => globalCommands.some((c) => c.name === n))).toBe(true);
  });
});
