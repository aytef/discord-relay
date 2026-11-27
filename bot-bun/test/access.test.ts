import { describe, expect, test } from "bun:test";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Access, MAX_ALLOWED } from "../src/store/access.ts";
import { BUSY, createArbiter, type Voice } from "../src/voice/arbiter.ts";
import { USERS, addUserModal, relayPanel, usersMessage } from "../src/discord/embeds.ts";
import { Settings } from "../src/store/settings.ts";
import { findUsers, type Candidate, type Directory } from "../src/discord/lookup.ts";
import { createPresence, presenceFor } from "../src/discord/presence.ts";

describe("Freischaltungen", () => {
  test("Verwalter immer, andere nur freigeschaltet; übersteht den Neustart", () => {
    const dir = mkdtempSync(join(tmpdir(), "access-"));
    const a = new Access(dir, "chef");
    expect([a.has("chef"), a.has("gast")]).toEqual([true, false]);
    expect([a.add("gast", "Gast"), a.add("gast", "Gast"), a.add("chef", "Chef")]).toEqual(["added", "exists", "exists"]);
    expect(statSync(join(dir, "allowed.json")).mode & 0o777).toBe(0o600);
    const again = new Access(dir, "chef");
    expect([again.has("gast"), again.isOwner("gast")]).toEqual([true, false]);
    expect([again.remove("gast"), again.remove("gast"), again.remove("chef"), again.has("chef"), again.has("gast")]).toEqual([true, false, false, true, false]);
  });
  test("höchstens so viele, wie ins Auswahlmenü passen", () => {
    const a = new Access(mkdtempSync(join(tmpdir(), "access-")), "chef");
    for (let i = 0; i < MAX_ALLOWED; i++) a.add(`u${i}`, `U${i}`);
    expect(a.add("zuviel", "Z")).toBe("full");
    const ids = (m: ReturnType<typeof usersMessage>) => m.components.map((row) => row.toJSON().components.map((c: any) => `${c.custom_id}${c.disabled ? " (aus)" : ""}`));
    const full = usersMessage(a.list());
    expect((full.components[0]!.toJSON().components[0] as any).options.length).toBe(MAX_ALLOWED);
    expect(ids(full)).toEqual([[USERS.remove], [`${USERS.add} (aus)`, USERS.back]]);
    expect(ids(usersMessage([]))).toEqual([[USERS.add, USERS.back]]);
    const pick = usersMessage([], { notice: "Bitte wählen", candidates: [{ id: "1", username: "max", name: "Max", bot: false }] });
    expect(ids(pick)[0]).toEqual([USERS.pick]);
    expect(pick.embeds[0]!.toJSON().description).toContain("**Bitte wählen**");
  });
});

function rig() {
  const log: string[] = [], taken: string[] = [];
  const channels = new Map<string, any>([["chef", { id: "c-chef" }], ["anna", { id: "c-anna" }], ["ben", { id: "c-ben" }]]);
  let playing = false, gate: Promise<void> = Promise.resolve();
  const voice: Voice = {
    join: async (c) => void log.push(`join ${c.id}`),
    start: async (c) => { await gate; playing = true; log.push(`start ${c.id}`); },
    follow: async (c) => void log.push(`follow ${c.id}`),
    push: (p) => void log.push(`push ${p[0]}`),
    stop: () => { playing = false; log.push("stop"); },
    leave: () => { playing = false; log.push("leave"); },
    busy: () => playing,
    status: () => ({ channel: "Lounge", buffered: 1, dropped: 0, underruns: 0 }),
  };
  const arbiter = createArbiter({ voice, channelOf: async (id) => channels.get(id) ?? null, isOwner: (id) => id === "chef", onTaken: (id) => taken.push(id) });
  return { arbiter, log, taken, channels, hold: () => { let open!: () => void; gate = new Promise((r) => { open = r; }); return open; } };
}

describe("wem der Bot gehört", () => {
  test("während jemand sendet, werden andere abgewiesen und können nichts stören", async () => {
    const r = rig();
    await r.arbiter.start("anna");
    await expect(r.arbiter.start("ben")).rejects.toThrow(BUSY);
    await expect(r.arbiter.join("ben")).rejects.toThrow(BUSY);
    expect(() => r.arbiter.leave("ben")).toThrow(BUSY);
    r.arbiter.push("ben", Buffer.from([2])); r.arbiter.stop("ben"); r.arbiter.release("ben");
    await r.arbiter.follow("ben", { id: "woanders" } as any);
    r.arbiter.push("anna", Buffer.from([1]));
    expect(r.log).toEqual(["start c-anna", "push 1"]);
    expect([r.arbiter.sending("anna"), r.arbiter.busyBy("ben"), r.arbiter.status("ben").channel, r.arbiter.status("anna").channel]).toEqual([true, "anna", null, "Lounge"]);
  });

  test("der Verwalter übernimmt, und der Verdrängte erfährt es", async () => {
    const r = rig();
    await r.arbiter.start("anna");
    await r.arbiter.start("chef");
    expect(r.log).toEqual(["start c-anna", "stop", "start c-chef"]);
    expect(r.taken).toEqual(["anna"]);
  });

  test("ohne eigenen Sprachkanal verdrängt auch der Verwalter niemanden", async () => {
    const r = rig();
    await r.arbiter.start("anna");
    r.channels.delete("chef");
    await expect(r.arbiter.start("chef")).rejects.toThrow("keinem Sprachkanal");
    expect([r.arbiter.sending("anna"), r.taken]).toEqual([true, []]);
  });

  test("sendet niemand, bekommt ihn der Nächste, und der Bot folgt dann diesem", async () => {
    const r = rig();
    await r.arbiter.start("anna");
    r.arbiter.stop("anna");
    await r.arbiter.start("ben");
    await r.arbiter.follow("anna", { id: "a2" } as any);
    await r.arbiter.follow("ben", { id: "b2" } as any);
    expect(r.log.slice(-2)).toEqual(["start c-ben", "follow b2"]);
    expect(r.taken).toEqual([]); // niemand hat gerade gesendet
  });

  test("schon während des Beitretens ist er belegt", async () => {
    const r = rig();
    const open = r.hold();
    const first = r.arbiter.start("anna");
    await Bun.sleep(5);
    expect(r.arbiter.busyBy("ben")).toBe("anna");
    const second = r.arbiter.start("ben");
    open();
    await first;
    await expect(second).rejects.toThrow(BUSY);
  });

  test("Entzug während des Beitretens: danach läuft nichts ohne Besitzer weiter", async () => {
    const r = rig();
    const open = r.hold();
    const first = r.arbiter.start("anna");
    await Bun.sleep(5);
    r.arbiter.release("anna");
    open();
    await expect(first).rejects.toThrow(BUSY);
    expect(r.log.slice(-2)).toEqual(["start c-anna", "leave"]);
  });

  test("Entzug und /leave des Verwalters beenden die Wiedergabe", async () => {
    const r = rig();
    await r.arbiter.start("anna");
    r.arbiter.release("anna");
    expect([r.log.at(-1), r.arbiter.busyBy("chef")]).toEqual(["leave", null]);
    await r.arbiter.start("ben");
    r.arbiter.leave("chef");
    expect([r.log.at(-1), r.taken]).toEqual(["leave", ["ben"]]);
  });
});

describe("Verwaltung über Embeds", () => {
  test("die Verwalter-Knöpfe sieht nur der Verwalter, höchstens 5 je Reihe", () => {
    const state = { paired: true, connected: true, sending: false, channel: null, buffered: 0, dropped: 0, underruns: 0 };
    const rows = (manager: boolean) => relayPanel({ ...state, manager }, 0).components.map((r) => r.toJSON().components.map((c: any) => c.custom_id));
    expect(rows(true)[1]).toEqual([USERS.open, USERS.follow]);
    expect(rows(false).flat().filter((id) => id.startsWith("users:"))).toEqual([]);
    expect(rows(true).every((r) => r.length <= 5)).toBe(true);
  });

  test("Serverfolgen: Beschriftung und Anzeige folgen dem Stand, andere sehen nichts davon", () => {
    const state = { paired: true, connected: true, sending: false, channel: null, buffered: 0, dropped: 0, underruns: 0 };
    const look = (followServers: boolean, manager = true) => {
      const p = relayPanel({ ...state, manager, followServers }, 0);
      return [p.embeds[0]!.toJSON().fields!.find((f) => f.name === "Serverfolgen")?.value, (p.components[1]?.toJSON().components[1] as any)?.label];
    };
    expect(look(true)).toEqual(["an", "Serverfolgen ausschalten"]);
    expect(look(false)).toEqual(["aus", "Serverfolgen einschalten"]);
    expect(look(false, false)).toEqual([undefined, undefined]);
  });

  test("Serverfolgen ist anfangs an und übersteht den Neustart", () => {
    const dir = mkdtempSync(join(tmpdir(), "settings-"));
    const settings = new Settings(dir);
    expect(settings.followServers).toBe(true);
    settings.setFollowServers(false);
    expect(new Settings(dir).followServers).toBe(false);
    settings.setFollowServers(true);
    expect(new Settings(dir).followServers).toBe(true);
  });

  test("Eingabefenster lässt sich so an Discord schicken", () => {
    const modal = addUserModal().toJSON() as any;
    expect([modal.custom_id, modal.components[0].component.custom_id]).toEqual([USERS.modal, USERS.input]);
  });

  const person = (id: string, username: string, name = username, bot = false): Candidate => ({ id, username, name, bot });
  const server = (...members: Candidate[]): Directory => ({
    get: async (id) => members.find((m) => m.id === id) ?? null,
    search: async (q) => members.filter((m) => [m.username, m.name].some((n) => n.toLowerCase().startsWith(q.toLowerCase()))),
  });
  const max = person("111111111111111111", "max", "Maxi"), fake = person("222222222222222222", "maximilian", "max"), other = person("333333333333333333", "moritz");

  test("ID oder genauer Benutzername sind eindeutig, auch über mehrere Server", async () => {
    const servers = [server(other), server(max, fake)];
    for (const input of ["111111111111111111", "<@111111111111111111>", "max", " @MAX "]) expect((await findUsers(input, servers)).exact?.id).toBe(max.id);
  });

  test("ein passender Spitzname allein schaltet niemanden frei", async () => {
    const found = await findUsers("max", [server(fake)]); // nur jemand, der sich „max“ NENNT
    expect([found.exact, found.candidates.map((c) => c.id)]).toEqual([null, [fake.id]]);
  });

  test("nichts oder Unbekanntes liefert keine Treffer, Bots werden nicht vorgeschlagen", async () => {
    const servers = [server(person("444444444444444444", "musikbot", "Musik", true))];
    for (const input of ["", "  ", "999999999999999999", "niemand", "musik"]) expect(await findUsers(input, servers)).toEqual({ exact: null, candidates: [] });
  });
});

describe("Statusanzeige", () => {
  const shown = (p: ReturnType<typeof presenceFor>) => `${p.status} ${p.activities![0]!.state}`;
  test("frei und besetzt, lange Namen werden gekürzt", () => {
    expect([shown(presenceFor(null)), shown(presenceFor("Anna"))]).toEqual(["online Frei", "dnd Besetzt: Anna"]);
    expect(presenceFor("x".repeat(300)).activities![0]!.state!.length).toBe(128);
  });

  test("gesendet wird nur bei Wechsel, nach neuer Anmeldung und gelegentlich zur Auffrischung", async () => {
    let user: string | null = null, time = 0;
    const sent: string[] = [];
    const presence = createPresence({ occupant: () => user, nameOf: async (id) => { if (id === "x") throw new Error("weg"); return id.toUpperCase(); }, apply: (p) => sent.push(shown(p)), now: () => time });
    await presence.update(); await presence.update();
    user = "anna"; await presence.update(); await presence.update();
    user = "x"; await presence.update();
    user = null; await presence.update();
    presence.reset(); await presence.update();
    time += 11 * 60_000; await presence.update();
    expect(sent).toEqual(["online Frei", "dnd Besetzt: ANNA", "dnd Besetzt: jemand", "online Frei", "online Frei", "online Frei"]);
  });

  test("belegt ist der Bot nur beim Senden", async () => {
    const r = rig();
    expect(r.arbiter.occupant()).toBeNull();
    await r.arbiter.start("anna");
    expect(r.arbiter.occupant()).toBe("anna");
    r.arbiter.stop("anna");
    expect(r.arbiter.occupant()).toBeNull();
  });
});
