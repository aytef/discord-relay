import { expect, test } from "bun:test";
import { pairingEmbed } from "../src/embeds.ts";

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
