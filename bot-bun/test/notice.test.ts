import { expect, test } from "bun:test";
import { createPairingNotice } from "../src/discord/notice.ts";

function rig() {
  const sent: string[] = [], errors: string[] = [];
  const notice = createPairingNotice<string>(() => ({ followUp: "privat", direct: async () => void sent.push("dm") }), (e) => errors.push(e.message));
  const origin = (name: string, fails = false) => ({ followUp: async (m: string) => { if (fails) throw new Error("abgelaufen"); sent.push(`${name}:${m}`); } });
  return { notice, origin, sent, errors };
}

test("Bestätigung als Folgeantwort auf die neueste Aktion, genau einmal verwendet", async () => {
  const r = rig();
  r.notice.remember(r.origin("alt"));
  r.notice.remember(r.origin("neu"));
  await r.notice.send();
  await r.notice.send();
  expect(r.sent).toEqual(["neu:privat", "dm"]);
});

test("geht die Folgeantwort nicht, kommt eine gewöhnliche DM", async () => {
  const r = rig();
  r.notice.remember(r.origin("x", true));
  await r.notice.send();
  expect([r.sent, r.errors]).toEqual([["dm"], ["abgelaufen"]]);
});

test("auch eine gesperrte DM wirft nicht weiter", async () => {
  const errors: string[] = [];
  const notice = createPairingNotice<string>(() => ({ followUp: "x", direct: async () => { throw new Error("DMs zu"); } }), (e) => errors.push(e.message));
  await notice.send();
  expect(errors).toEqual(["DMs zu"]);
});
