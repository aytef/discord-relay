import { EmbedBuilder } from "discord.js";

const ACCENT = 0x6a4fd0; // Lila aus dem Theme der App
// als Codeblock: Discord bietet dann einen Knopf zum Kopieren an
const block = (text: string) => `\`\`\`\n${text}\n\`\`\``;

/** Antwort auf /pair. `expiresAt` in Millisekunden; Discord zeigt daraus selbst „in 5 Minuten“ und zählt herunter. */
export function pairingEmbed(code: string, expiresAt: number, publicUrl: string) {
  return new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle("Companion-App koppeln")
    .setDescription("Gib diese Angaben in der App ein.")
    .addFields(
      ...(publicUrl ? [{ name: "Server-Adresse", value: block(publicUrl) }] : []),
      { name: "Code", value: block(code) },
      { name: "Gültig", value: `Läuft <t:${Math.floor(expiresAt / 1000)}:R> ab und gilt nur einmal.` },
    )
    .setFooter({ text: "Eine bisher gekoppelte App wird beim Einlösen abgemeldet." });
}
