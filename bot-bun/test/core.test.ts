import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "bun:test";
import { loadConfig } from "../src/config.ts";
import { JitterBuffer } from "../src/voice/jitter.ts";
import { CODE_TTL_MS, Pairing } from "../src/store/pairing.ts";
import { createLivePlayer } from "../src/voice/player.ts";
import { testTone } from "../src/voice/tone.ts";

const p = (n: number) => Buffer.from([n]);
const sleep = (ms: number) => Bun.sleep(ms);
// als Funktion, sonst engt TypeScript den Zustand nach dem ersten Vergleich ein
const state = (l: ReturnType<typeof createLivePlayer>): string => l.player.state.status;

test("Jitterpuffer: erst sammeln, in Reihenfolge ausgeben, nach Leerlauf neu sammeln", () => {
  const j = new JitterBuffer(3, 8);
  j.push(p(1)); j.push(p(2));
  assert.equal(j.pull(), null);
  j.push(p(3));
  assert.deepEqual([j.pull()![0], j.pull()![0], j.pull()![0]], [1, 2, 3]);
  assert.equal(j.pull(), null);
  assert.equal(j.underruns, 1);
  j.push(p(4));
  assert.equal(j.pull(), null);
  assert.equal(j.underruns, 1);
});

test("Jitterpuffer: bei Stau bleibt die Verzögerung begrenzt", () => {
  const j = new JitterBuffer(3, 8);
  for (let i = 1; i <= 100; i++) j.push(p(i));
  assert.ok(j.size <= 8);
  assert.equal(j.size + j.dropped, 100);
  let last = 0;
  for (let b = j.pull(); b; b = j.pull()) last = b[0]!;
  assert.equal(last, 100); // das Neueste bleibt
});

test("Kopplung: Code nur einmal, läuft ab, verfällt nach Fehlversuchen; gespeichert wird nur der Hash", () => {
  const dir = mkdtempSync(join(tmpdir(), "pair-"));
  let now = 1000;
  const pairing = new Pairing(dir, "chef", () => now);
  const code = pairing.createCode("chef");
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  const { userId, token } = pairing.redeem(code.toLowerCase().replace("-", " "))!;
  assert.equal(userId, "chef");
  assert.ok(token.length >= 40);
  assert.equal(pairing.redeem(code), null);
  assert.ok(pairing.verify(token));
  assert.equal(pairing.verify(token + "x"), null);
  assert.equal(statSync(join(dir, "pairing.json")).mode & 0o777, 0o600);
  assert.equal(new Pairing(dir, "chef").verify(token), "chef"); // übersteht Neustart
  const late = pairing.createCode("chef"); now += CODE_TTL_MS + 1;
  assert.equal(pairing.redeem(late), null);
  const guessed = pairing.createCode("chef");
  for (let i = 0; i < 5; i++) assert.equal(pairing.redeem("AAAA-AAAA"), null);
  assert.equal(pairing.redeem(guessed), null);
  assert.ok(pairing.verify(token)); // Rateversuche melden das Gerät nicht ab
  pairing.revoke("chef");
  assert.equal(pairing.verify(token), null);
});

test("Kopplung: je Benutzer ein Gerät, Abmelden trifft nur den einen", () => {
  const pairing = new Pairing(mkdtempSync(join(tmpdir(), "pair-")), "chef");
  const a = pairing.createCode("chef"), b = pairing.createCode("gast"); // zwei offene Codes zugleich
  const gast = pairing.redeem(b)!, chef = pairing.redeem(a)!;
  assert.deepEqual([gast.userId, chef.userId, pairing.verify(gast.token), pairing.verify(chef.token)], ["gast", "chef", "gast", "chef"]);
  const neu = pairing.redeem(pairing.createCode("gast"))!;
  assert.deepEqual([pairing.verify(gast.token), pairing.verify(neu.token)], [null, "gast"]);
  pairing.revoke("gast");
  assert.deepEqual([pairing.verify(neu.token), pairing.verify(chef.token), pairing.paired("gast"), pairing.paired("chef")], [null, "chef", false, true]);
  const offen = pairing.createCode("gast");
  pairing.revoke("gast"); // auch ein offener Code gilt danach nicht mehr
  assert.equal(pairing.redeem(offen), null);
});

test("Kopplung: das alte Format mit einem Gerät gehört dem Verwalter und bleibt gültig", () => {
  const dir = mkdtempSync(join(tmpdir(), "pair-"));
  writeFileSync(join(dir, "pairing.json"), JSON.stringify({ tokenHash: createHash("sha256").update("alter-schluessel").digest("hex") }));
  const pairing = new Pairing(dir, "chef");
  assert.deepEqual([pairing.verify("alter-schluessel"), pairing.paired("chef")], ["chef", true]);
  pairing.redeem(pairing.createCode("gast"));
  assert.equal(pairing.verify("alter-schluessel"), "chef"); // übersteht das erste Speichern im neuen Format
});

test("Konfiguration: fehlende oder falsche Angaben brechen verständlich ab; Standard ist nur lokal", () => {
  const ok = { ENV_FILE: "/nicht/da", DISCORD_TOKEN: "x", DISCORD_OWNER_ID: "123456789012345679" };
  assert.equal(loadConfig({ ...ok }).host, "127.0.0.1");
  assert.throws(() => loadConfig({ ...ok, DISCORD_TOKEN: "" }), /DISCORD_TOKEN/);
  assert.throws(() => loadConfig({ ...ok, DISCORD_OWNER_ID: "ich" }), /DISCORD_OWNER_ID/);
  assert.throws(() => loadConfig({ ...ok, PORT: "abc" }), /PORT/);
});

test("Player: holt die Pakete selbst im 20-ms-Takt, ohne Umkodieren, und übersteht Aussetzer", async () => {
  const live = createLivePlayer();
  const got: number[] = [];
  const original = live.jitter.pull.bind(live.jitter);
  let pulls = 0;
  live.jitter.pull = () => { pulls++; const b = original(); if (b) got.push(b[0]!); return b; };
  live.begin();
  assert.equal(state(live), "playing");
  for (let i = 1; i <= 10; i++) live.jitter.push(p(i));
  await sleep(500); // 10 Pakete = 200 ms, danach Leerlauf weit über die üblichen 5 verpassten Pakete
  assert.deepEqual(got, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(pulls >= 18 && pulls <= 30, `Abrufe: ${pulls}`);
  assert.equal(state(live), "playing");
  for (let i = 11; i <= 18; i++) live.jitter.push(p(i));
  await sleep(300);
  assert.equal(got.at(-1), 18);
  live.end();
  assert.equal(state(live), "idle");
  live.begin(); // erneut startbar
  assert.equal(state(live), "playing");
  live.end();
});

test("Testton: 3 s gültige Opus-Pakete", () => {
  const frames = testTone();
  assert.equal(frames.length, 150);
  assert.ok(frames.every((f) => f.length > 2 && f.length < 4000));
});
