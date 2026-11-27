import { describe, expect, test } from "bun:test";
import OpusScript from "opusscript";
import { PassThrough } from "node:stream";
import { loadConfig } from "../src/config.ts";
import { PREFIX, emit, failure, watchParent } from "../src/local.ts";
import { testTone } from "../src/voice/tone.ts";

const base = { ENV_FILE: "/nicht/da", DISCORD_TOKEN: "x", DISCORD_OWNER_ID: "123456789012345679" };

describe("lokaler Modus", () => {
  test("nur auf diesem Rechner, freier Port, Datenordner Pflicht, keine öffentliche Adresse", () => {
    const c = loadConfig({ ...base, RELAY_LOCAL: "1", DATA_DIR: "/tmp/d", HOST: "0.0.0.0", PORT: "80", PUBLIC_URL: "wss://x.example/relay" });
    expect([c.local, c.host, c.port, c.dataDir, c.publicUrl]).toEqual([true, "127.0.0.1", 0, "/tmp/d", ""]);
    expect(() => loadConfig({ ...base, RELAY_LOCAL: "1" })).toThrow("DATA_DIR");
  });

  test("ohne den Schalter bleibt alles wie bisher", () => {
    const c = loadConfig({ ...base, HOST: "0.0.0.0" });
    expect([c.local, c.host, c.port]).toEqual([false, "0.0.0.0", 8790]);
  });

  test("Meldungen sind einzelne Zeilen mit Kennung, auch bei Zeilenumbruch im Text", () => {
    const lines: string[] = [];
    emit({ event: "error", code: "unknown", message: "a\nb" }, (l) => lines.push(l));
    expect(lines[0]!.startsWith(PREFIX)).toBe(true);
    expect(lines[0]!.indexOf("\n")).toBe(lines[0]!.length - 1);
    expect(JSON.parse(lines[0]!.slice(PREFIX.length)).message).toBe("a\nb");
  });

  test("Startfehler werden eingeordnet", () => {
    expect([failure({ code: "TokenInvalid" }).code, failure({ code: "EAI_AGAIN" }).code, failure(new Error("x".repeat(900))).code]).toEqual(["token", "network", "unknown"]);
    expect(failure(new Error("x".repeat(900))).message.length).toBe(300);
  });

  test("endet die Eingabe, wird genau einmal aufgeräumt; Daten allein reichen nicht", async () => {
    const input = new PassThrough();
    let calls = 0;
    watchParent(input, () => calls++);
    input.write("irgendwas");
    await Bun.sleep(10);
    expect(calls).toBe(0);
    input.end();
    await Bun.sleep(10);
    input.destroy();
    await Bun.sleep(10);
    expect(calls).toBe(1);
  });
});

test("eingebetteter Testton: 3 s Opus-Pakete, die sich zu hörbarem Ton dekodieren lassen", () => {
  const decoder = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
  const frames = testTone();
  let peak = 0;
  for (const f of frames) {
    const pcm = decoder.decode(f);
    expect(pcm.length).toBe(960 * 4);
    for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
  }
  decoder.delete();
  expect(frames.length).toBe(150);
  expect(peak).toBeGreaterThan(3000);
});
