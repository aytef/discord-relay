import { expect, test } from "bun:test";
import { BUTTON, pairedMessage, pairingEmbed, relayPanel, unpairedEmbed } from "../src/discord/embeds.ts";

test("Kopplungs-Embed: Code und Adresse kopierbar, Ablauf als Discord-Zeitstempel", () => {
  const embed = pairingEmbed("ABCD-2345", 1_800_000_300_500, "wss://musik.example.org/relay").toJSON();
  expect(embed.fields?.map((f) => f.name)).toEqual(["Server-Adresse", "Code", "Gültig"]);
  expect(embed.fields?.[0]?.value).toBe("```\nwss://musik.example.org/relay\n```");
  expect(embed.fields?.[1]?.value).toBe("```\nABCD-2345\n```");
  expect(embed.fields?.[2]?.value).toContain("<t:1800000300:R>");
});

test("ohne PUBLIC_URL fehlt das Adressfeld (Discord lehnt leere Felder ab)", () => {
  expect(pairingEmbed("ABCD-2345", 0, "").toJSON().fields?.map((f) => f.name)).toEqual(["Code", "Gültig"]);
});

const state = { paired: true, connected: true, sending: false, channel: null, buffered: 6, dropped: 1, underruns: 2 };
const buttons = (p: ReturnType<typeof relayPanel>) => p.components[0]!.toJSON().components.map((c: any) => [c.custom_id, c.label, !!c.disabled]);

test("Panel: Farbe nach Zustand, Messwerte nur beim Senden", () => {
  const color = (s: Partial<typeof state>) => relayPanel({ ...state, ...s }, 0).embeds[0]!.toJSON().color;
  expect([color({}), color({ connected: false }), color({ paired: false, connected: false })]).toEqual([0x22c55e, 0xfacc15, 0xef4444]);
  const names = (s: Partial<typeof state>) => relayPanel({ ...state, ...s }, 0).embeds[0]!.toJSON().fields!.map((f) => f.name);
  expect(names({})).toEqual(["Betrieb", "Gekoppelt", "App verbunden", "Sendet", "Sprachkanal"]);
  expect(names({ sending: true })).toContain("Puffer");
});

test("Panel: Entkoppeln nur, wenn etwas gekoppelt ist", () => {
  expect(buttons(relayPanel(state, 0))).toEqual([[BUTTON.pair, "Neu koppeln", false], [BUTTON.unpair, "Entkoppeln", false], [BUTTON.refresh, "Aktualisieren", false]]);
  expect(buttons(relayPanel({ ...state, paired: false }, 0))[1]).toEqual([BUTTON.unpair, "Entkoppeln", true]);
});

test("Panel lokal: ohne Koppeln, Entkoppeln und Benutzerverwaltung, Betrieb steht dabei", () => {
  const ids = (p: ReturnType<typeof relayPanel>) => p.components.map((r) => r.toJSON().components.map((c: any) => c.custom_id));
  const mode = (p: ReturnType<typeof relayPanel>) => p.embeds[0]!.toJSON().fields!.find((f) => f.name === "Betrieb")?.value;
  const local = relayPanel({ ...state, local: true, manager: true, followServers: true }, 0);
  expect(ids(local)).toEqual([[BUTTON.refresh], ["users:follow"]]);
  expect(mode(local)).toBe("Lokal in der Companion-App");
  expect(ids(relayPanel({ ...state, local: true }, 0))).toEqual([[BUTTON.refresh]]);
  expect(mode(relayPanel(state, 0))).toBe("Über einen Server");
});

test("Panel: „Bot einladen“ nur für den Verwalter im Serverbetrieb, als reiner Link", () => {
  const url = "https://discord.com/oauth2/authorize?client_id=1";
  const links = (s: { manager?: boolean; local?: boolean }) => relayPanel({ ...state, invite: url, ...s }, 0).components.flatMap((r) => r.toJSON().components as any[]).filter((c) => c.url);
  expect(links({ manager: true })).toMatchObject([{ label: "Bot einladen", style: 5, url }]);
  expect(links({ manager: true })[0].custom_id).toBeUndefined();
  expect(links({})).toEqual([]);
  expect(links({ manager: true, local: true })).toEqual([]);
});

test("Entkoppeln und Bestätigung als Embed", () => {
  expect(unpairedEmbed(true).toJSON().title).toBe("App entkoppelt");
  expect(unpairedEmbed(false).toJSON().title).toBe("Keine App gekoppelt");
  const done = pairedMessage(0);
  expect(done.embeds[0]!.toJSON().title).toBe("App erfolgreich gekoppelt");
  expect(done.components[0]!.toJSON().components.map((c: any) => [c.custom_id, c.label])).toEqual([[BUTTON.show, "Relay-Status anzeigen"]]);
});

test("Panel nennt die Variante des Bots", () => {
  expect(relayPanel(state, 0).embeds[0]!.toJSON().footer?.text).toBe("Bot: Bun-Variante");
});
