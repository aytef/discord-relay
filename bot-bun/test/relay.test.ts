import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "bun:test";
import { Pairing } from "../src/store/pairing.ts";
import { CLOSE, MAX_FRAME, createRelay, type RelayOptions } from "../src/relay/server.ts";

const sleep = (ms: number) => Bun.sleep(ms);
const cleanup: (() => void)[] = [];
afterEach(() => { cleanup.splice(0).forEach((f) => f()); });

async function rig(o: Partial<RelayOptions> = {}) {
  const pairing = new Pairing(mkdtempSync(join(tmpdir(), "relay-")), "chef");
  const log: string[] = [], packets: Buffer[] = [];
  let gate: Promise<void> = Promise.resolve(), fail = "";
  const users: string[] = []; // wer was ausgelöst hat
  const note = (what: string, id: string) => { log.push(what); users.push(`${what}:${id}`); };
  const sink = { start: async (id: string) => { await gate; if (fail) throw new Error(fail); note("start", id); }, push: (id: string, b: Buffer) => { packets.push(b); users.push(`push:${id}`); }, stop: (id: string) => note("stop", id), leave: (id: string) => note("leave", id), status: (id: string) => ({ channel: `Kanal-${id}`, buffered: 0, dropped: 0, underruns: 0 }) };
  const relay = createRelay({ pairing, sink, statusEveryMs: 60_000, ...o });
  cleanup.push(() => relay.close());
  const port = relay.port;
  const connect = async (first?: object, headers?: Record<string, string>) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, headers ? ({ headers } as any) : undefined);
    const inbox: any[] = [];
    let closed: number | null = null;
    ws.onmessage = (e) => inbox.push(JSON.parse(String(e.data)));
    await new Promise<void>((res, rej) => { ws.onopen = () => res(); ws.onerror = () => rej(new Error("abgewiesen")); ws.onclose = (e) => { closed = e.code; rej(new Error("abgewiesen")); }; });
    ws.onclose = (e) => { closed = e.code; };
    cleanup.push(() => ws.close());
    if (first) ws.send(JSON.stringify(first));
    await sleep(60);
    return { ws, inbox, closed: () => closed, say: async (m: object) => { ws.send(JSON.stringify(m)); await sleep(60); } };
  };
  const token = (id = "chef") => pairing.redeem(pairing.createCode(id))!.token;
  return { pairing, relay, port, connect, log, packets, users, token, hold: (p: Promise<void>) => { gate = p; }, breaks: (m: string) => { fail = m; } };
}
const hello = (token: string) => ({ type: "hello", version: 1, token });

test("Relay: koppeln, starten, Pakete kommen unverändert an, stoppen", async () => {
  const r = await rig();
  const a = await r.connect({ type: "pair", version: 1, code: r.pairing.createCode("chef") });
  assert.deepEqual(a.inbox.map((m) => m.type), ["paired", "ready"]);
  a.ws.send(Buffer.from([9, 9])); await sleep(40);
  assert.equal(r.packets.length, 0); // vor „start“ wird nichts angenommen
  await a.say({ type: "start" });
  a.ws.send(new Uint8Array([1, 2, 3])); a.ws.send(new Uint8Array([4])); await sleep(60);
  assert.deepEqual(r.packets.map((b) => [...b]), [[1, 2, 3], [4]]);
  assert.equal(a.inbox.at(-1).streaming, true);
  await a.say({ type: "stop" });
  assert.deepEqual(r.log, ["start", "stop"]);
  const again = await r.connect(hello(a.inbox[0].token));
  assert.equal(again.inbox[0].type, "ready");
});

test("Relay: ohne gültigen Schlüssel geht nichts", async () => {
  const r = await rig({ authTimeoutMs: 150 });
  r.token();
  for (const [msg, code] of [[hello("falsch"), CLOSE.unauthorized], [{ type: "pair", version: 1, code: "AAAA-AAAA" }, CLOSE.unauthorized], [{ type: "start", version: 1 }, CLOSE.unauthorized], [{ type: "hello", version: 99, token: "x" }, CLOSE.protocol]] as const) {
    const c = await r.connect(msg);
    assert.equal(c.closed(), code, JSON.stringify(msg));
  }
  const binary = await r.connect();
  binary.ws.send(Buffer.from([1])); await sleep(250);
  assert.equal(binary.closed(), CLOSE.timeout);
  assert.equal(r.packets.length + r.log.length, 0);
});

test("Relay: Browser-Seiten, fremde Pfade und zu viele Unangemeldete werden abgewiesen; /health antwortet", async () => {
  const r = await rig();
  await assert.rejects(r.connect(undefined, { origin: "https://evil.example" }), /abgewiesen/);
  assert.equal((await fetch(`http://127.0.0.1:${r.port}/health`)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${r.port}/relay`)).status, 404);
  const waiting = [];
  for (let i = 0; i < 5; i++) waiting.push(await r.connect());
  await assert.rejects(r.connect(), /abgewiesen/);
  waiting[0]!.ws.close(); await sleep(60);
  const next = await r.connect(hello(r.token()));
  assert.equal(next.inbox[0].type, "ready");
});

test("Relay: das neuere Gerät gewinnt; Abbruch stoppt den Ton; /unpair trennt", async () => {
  const r = await rig();
  const token = r.token();
  const first = await r.connect(hello(token));
  await first.say({ type: "start" });
  const second = await r.connect(hello(token));
  assert.equal(first.closed(), CLOSE.replaced);
  assert.deepEqual(r.log, ["start", "stop"]);
  await second.say({ type: "start" });
  (second.ws as any).terminate(); await sleep(150);
  assert.deepEqual(r.log, ["start", "stop", "start", "stop"]);
  const third = await r.connect(hello(token));
  await third.say({ type: "start" });
  r.relay.disconnect("chef"); await sleep(80);
  assert.equal(third.closed(), CLOSE.unauthorized);
  assert.equal(r.log.at(-1), "stop");
});

test("Relay: „stop“ überholt ein laufendes „start“ nicht; Fehler beim Beitreten kommen an", async () => {
  const r = await rig();
  const a = await r.connect(hello(r.token()));
  let open!: () => void;
  r.hold(new Promise<void>((res) => { open = res; }));
  a.ws.send(JSON.stringify({ type: "start" })); a.ws.send(JSON.stringify({ type: "stop" })); await sleep(60);
  open(); await sleep(80);
  assert.deepEqual(r.log, ["start", "stop"]);
  r.breaks("Du bist in keinem Sprachkanal");
  await a.say({ type: "start" });
  assert.deepEqual([a.inbox.at(-1).type, a.inbox.at(-1).message], ["error", "Du bist in keinem Sprachkanal"]);
  assert.equal(a.closed(), null);
});

test("Relay: Flut und übergroße Nachrichten werden begrenzt", async () => {
  const r = await rig();
  const a = await r.connect(hello(r.token()));
  await a.say({ type: "start" });
  for (let i = 0; i < 1000; i++) a.ws.send(Buffer.from([1]));
  await sleep(150);
  assert.ok(r.packets.length <= 300, `angenommen: ${r.packets.length}`);
  a.ws.send(Buffer.alloc(MAX_FRAME + 1)); await sleep(100);
  assert.equal(a.closed(), 1009);
  assert.equal(r.log.at(-1), "stop");
});

test("Relay: meldet das Koppeln genau einmal, nicht beim Wiederverbinden oder falschem Code", async () => {
  const paired: string[] = [];
  const r = await rig({ onPaired: (id) => { paired.push(id); throw new Error("DM gesperrt"); } });
  assert.equal(r.relay.connected("chef"), false);
  await r.connect({ type: "pair", version: 1, code: "FALSCH00" });
  assert.deepEqual([paired, r.relay.connected("chef")], [[], false]);
  const a = await r.connect({ type: "pair", version: 1, code: r.pairing.createCode("chef") });
  assert.deepEqual([paired, r.relay.connected("chef"), a.closed()], [["chef"], true, null]); // ein Fehler dort stört die App nicht
  await r.connect(hello(a.inbox[0].token));
  assert.equal(paired.length, 1);
  r.relay.disconnect("chef");
  assert.equal(r.relay.connected("chef"), false);
});

test("Relay: mehrere Benutzer gleichzeitig, jeder mit eigenem Stand und Ton", async () => {
  const r = await rig();
  const chef = await r.connect(hello(r.token("chef")));
  const gast = await r.connect(hello(r.token("gast")));
  assert.deepEqual([chef.closed(), gast.closed()], [null, null]); // verdrängen sich nicht
  assert.equal(gast.inbox.at(-1).channel, "Kanal-gast");
  await gast.say({ type: "start" });
  chef.ws.send(Buffer.from([1])); gast.ws.send(Buffer.from([2])); await sleep(60);
  assert.deepEqual(r.packets.map((b) => b[0]), [2]); // wer nicht „start“ gesagt hat, wird nicht gehört
  assert.ok(r.users.includes("push:gast") && !r.users.includes("push:chef"));
  r.relay.disconnect("gast"); await sleep(60);
  assert.deepEqual([gast.closed(), chef.closed(), r.users.at(-1)], [CLOSE.unauthorized, null, "stop:gast"]);
});

test("Relay: übernommen heißt erst „spielt nicht mehr“, dann die Meldung", async () => {
  const r = await rig();
  const gast = await r.connect(hello(r.token("gast")));
  r.relay.taken("gast"); await sleep(40);
  assert.equal(gast.inbox.at(-1).type, "ready"); // sendet nicht: nichts zu melden
  await gast.say({ type: "start" });
  r.relay.taken("gast"); await sleep(60);
  assert.deepEqual(gast.inbox.slice(-2).map((m) => [m.type, m.streaming ?? m.code]), [["status", false], ["error", "taken"]]);
  const before = r.packets.length;
  gast.ws.send(Buffer.from([5])); await sleep(40);
  assert.equal(r.packets.length, before);
});

test("Relay: ohne Berechtigung weder mit altem Schlüssel noch mit offenem Code", async () => {
  let erlaubt = true;
  const r = await rig({ allowed: (id) => id === "chef" || erlaubt });
  const token = r.token("gast"), code = r.pairing.createCode("gast");
  assert.equal((await r.connect(hello(token))).closed(), null);
  erlaubt = false;
  assert.equal((await r.connect(hello(token))).closed(), CLOSE.unauthorized);
  assert.equal((await r.connect({ type: "pair", version: 1, code })).closed(), CLOSE.unauthorized);
});
