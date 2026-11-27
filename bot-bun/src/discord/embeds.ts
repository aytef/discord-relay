import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { MAX_ALLOWED, type AllowedUser } from "../store/access.ts";
import type { Candidate } from "./lookup.ts";

const ACCENT = 0x6a4fd0; // Lila aus dem Theme der App
// wie die Punkte am Tray-Symbol der App
const GREEN = 0x22c55e, YELLOW = 0xfacc15, RED = 0xef4444;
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

/** Kennungen der Knöpfe. Sie wirken auch an Nachrichten, die vor einem Neustart des Bots verschickt wurden. */
export const BUTTON = { pair: "relay:pair", unpair: "relay:unpair", refresh: "relay:refresh", show: "relay:show" } as const;

export type RelayState = { paired: boolean; connected: boolean; sending: boolean; channel: string | null; buffered: number; dropped: number; underruns: number;
  /** Wer sonst gerade sendet (Benutzer-Kennung) */
  busyBy?: string | null;
  /** zeigt dem Verwalter seine Optionen */
  manager?: boolean;
  /** Stand der Option „Serverfolgen“ (nur für den Verwalter) */
  followServers?: boolean;
  /** läuft in der Companion-App: sie koppelt sich selbst, und andere Geräte erreichen den Bot nicht */
  local?: boolean;
  /** Link, mit dem der Verwalter den Bot auf weitere Server holt (lokal bietet das die App an) */
  invite?: string;
};

/** Antwort auf /relay: Zustand auf einen Blick, darunter Koppeln, Entkoppeln und Aktualisieren. `now` in Millisekunden. */
export function relayPanel(s: RelayState, now: number) {
  const yesNo = (v: boolean) => (v ? "ja" : "nein");
  const field = (name: string, value: string) => ({ name, value, inline: true });
  const embed = new EmbedBuilder()
    .setColor(!s.paired ? RED : s.connected ? GREEN : YELLOW)
    .setTitle("Relay-Status")
    .setFooter({ text: "Bot: Bun-Variante" }) // welche Variante läuft, sieht man sonst nicht (siehe bot-go)
    .setDescription(`${!s.paired ? "Keine App gekoppelt." : s.connected ? "Die App ist verbunden." : "Gekoppelt, aber die App ist gerade nicht verbunden."}\nStand: <t:${Math.floor(now / 1000)}:T>`)
    .addFields(
      field("Betrieb", s.local ? "Lokal in der Companion-App" : "Über einen Server"),
      field("Gekoppelt", yesNo(s.paired)), field("App verbunden", yesNo(s.connected)), field("Sendet", yesNo(s.sending)),
      field("Sprachkanal", s.channel?.slice(0, 100) || "–"),
    );
  if (s.busyBy) embed.addFields(field("Bot belegt von", `<@${s.busyBy}>`));
  if (s.sending) embed.addFields(field("Puffer", `${s.buffered * 20} ms`), field("Aussetzer · verworfen", `${s.underruns} · ${s.dropped}`));
  const button = (id: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...(s.local ? [] : [
      button(BUTTON.pair, s.paired ? "Neu koppeln" : "Koppeln", ButtonStyle.Primary),
      button(BUTTON.unpair, "Entkoppeln", ButtonStyle.Danger).setDisabled(!s.paired),
    ]),
    button(BUTTON.refresh, "Aktualisieren", ButtonStyle.Secondary),
  );
  const rows = [row];
  if (s.manager) {
    const on = s.followServers !== false;
    embed.addFields(field("Serverfolgen", on ? "an" : "aus"));
    // eigene Reihe: so sind die Verwalter-Optionen von den eigenen Knöpfen getrennt
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      ...(s.local ? [] : [button(USERS.open, "Benutzer verwalten", ButtonStyle.Secondary)]),
      button(USERS.follow, on ? "Serverfolgen ausschalten" : "Serverfolgen einschalten", on ? ButtonStyle.Secondary : ButtonStyle.Success),
      // ein Link-Knopf öffnet nur die Adresse: er hat keine Kennung und löst beim Bot nichts aus
      ...(!s.local && s.invite ? [new ButtonBuilder().setLabel("Bot einladen").setStyle(ButtonStyle.Link).setURL(s.invite)] : []),
    ));
  }
  return { embeds: [embed], components: rows };
}

export function unpairedEmbed(wasPaired: boolean) {
  return new EmbedBuilder()
    .setColor(RED)
    .setTitle(wasPaired ? "App entkoppelt" : "Keine App gekoppelt")
    .setDescription(wasPaired ? "Die App wurde abgemeldet und kann nichts mehr senden. Zum erneuten Koppeln: /pair" : "Es gab nichts abzumelden. Zum Koppeln: /pair");
}

/** Nachricht, sobald die App den Code eingelöst hat. */
export function pairedMessage(now: number) {
  const embed = new EmbedBuilder()
    .setColor(GREEN)
    .setTitle("App erfolgreich gekoppelt")
    .setDescription("Die Companion-App ist verbunden. Tritt einem Sprachkanal bei und drücke in der App auf Start.")
    .setFooter({ text: "Warst du das nicht? Mit /unpair sofort abmelden." })
    .setTimestamp(now);
  const show = new ButtonBuilder().setCustomId(BUTTON.show).setLabel("Relay-Status anzeigen").setStyle(ButtonStyle.Primary);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(show)] };
}

/** Kennungen der Verwalter-Optionen (nur für den Verwalter). */
export const USERS = { open: "users:open", add: "users:add", remove: "users:remove", pick: "users:pick", back: "users:back", follow: "users:follow", modal: "users:modal", input: "users:input" } as const;

type UsersView = {
  /** Ergebnis der letzten Aktion */
  notice?: string;
  /** Treffer, aus denen der Verwalter wählen muss */
  candidates?: Candidate[];
};

/** Die Benutzerverwaltung: wer freigeschaltet ist, Hinzufügen, Entfernen und zurück zum Status. */
export function usersMessage(users: readonly AllowedUser[], view: UsersView = {}) {
  const list = users.length ? users.map((u) => `• <@${u.id}> (${u.name})`).join("\n") : "Außer dir ist niemand freigeschaltet.";
  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle("Benutzer verwalten")
    .setDescription(`${list}\n\nDu als Verwalter darfst immer.${view.notice ? `\n\n**${view.notice}**` : ""}`)
    .setFooter({ text: `${users.length} von ${MAX_ALLOWED}` });
  const menu = (id: string, placeholder: string, options: { id: string; label: string }[]) => new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options.map((o) => ({ label: o.label.slice(0, 100), value: o.id, description: o.id }))));
  const button = (id: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  const rows: ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[] = [];
  if (view.candidates?.length) rows.push(menu(USERS.pick, "Wen freischalten?", view.candidates.map((c) => ({ id: c.id, label: `${c.name} (${c.username})` }))));
  if (users.length) rows.push(menu(USERS.remove, "Benutzer entfernen …", users.map((u) => ({ id: u.id, label: u.name }))));
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button(USERS.add, "Hinzufügen", ButtonStyle.Primary).setDisabled(users.length >= MAX_ALLOWED),
    button(USERS.back, "Zurück zum Status", ButtonStyle.Secondary),
  ));
  return { embeds: [embed], components: rows };
}

/** Eingabefenster hinter „Hinzufügen“. */
export function addUserModal() {
  const input = new TextInputBuilder().setCustomId(USERS.input).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(40).setPlaceholder("z. B. max.muster oder 123456789012345678");
  return new ModalBuilder().setCustomId(USERS.modal).setTitle("Benutzer freischalten")
    .addLabelComponents(new LabelBuilder().setLabel("Benutzername oder Benutzer-ID").setDescription("Die Person muss auf einem Server mit dem Bot sein.").setTextInputComponent(input));
}
