// Ziehen und Ablegen im Soundboard: aus der Stelle unter dem Zeiger wird ein Ziel für den Speicher. Reine Funktionen ohne DOM, damit sie sich testen lassen.
import type { Group, Sound } from "@/lib/board";

export type DragItem = { kind: "sound" | "group"; id: string };

/** Was unter dem Zeiger liegt. */
export type Hit = {
  x: number;
  y: number;
  /** ein Klang-Knopf */
  card?: { id: string; group: string; left: number; width: number };
  /** eine Gruppe (Kopf oder Inhalt) samt ihrer Lage */
  group?: { id: string; top: number; height: number };
  /** irgendwo im Bereich der Knöpfe */
  root?: boolean;
};

/** Was beim Loslassen geschieht. */
export type Drop =
  | { kind: "sound"; id: string; group: string; before: string | null }
  | { kind: "group"; id: string; before: string | null };

/** Was beim Ziehen zu sehen ist: ein Strich neben einem Knopf oder einer Gruppe, oder eine Gruppe als Ziel ("" = oben ohne Gruppe). */
export type Indicator =
  | { type: "card"; id: string; side: "before" | "after" }
  | { type: "group-line"; id: string; side: "before" | "after" }
  | { type: "into"; id: string };

export type Resolved = { drop: Drop; indicator: Indicator };

/** Der Klang nach `id` in derselben Gruppe, ohne den gezogenen. */
const next = (sounds: Sound[], group: string, id: string, skip: string): string | null => {
  const list = sounds.filter((s) => s.group === group && s.id !== skip);
  const at = list.findIndex((s) => s.id === id);
  return at >= 0 ? (list[at + 1]?.id ?? null) : null;
};

export function resolveDrop(item: DragItem, hit: Hit, sounds: Sound[], groups: Group[]): Resolved | null {
  if (item.kind === "sound") {
    if (hit.card) {
      const { card } = hit;
      if (card.id === item.id) return null;
      const before = hit.x < card.left + card.width / 2;
      return {
        drop: { kind: "sound", id: item.id, group: card.group, before: before ? card.id : next(sounds, card.group, card.id, item.id) },
        indicator: { type: "card", id: card.id, side: before ? "before" : "after" },
      };
    }
    if (hit.group) return { drop: { kind: "sound", id: item.id, group: hit.group.id, before: null }, indicator: { type: "into", id: hit.group.id } };
    if (hit.root) return { drop: { kind: "sound", id: item.id, group: "", before: null }, indicator: { type: "into", id: "" } };
    return null;
  }
  // eine Gruppe: obere Hälfte einer anderen Gruppe = davor, untere = dahinter
  const over = hit.group ?? (hit.card && hit.card.group ? { id: hit.card.group, top: 0, height: 0 } : undefined);
  if (!over || over.id === item.id) return null;
  const upper = over.height > 0 ? hit.y < over.top + over.height / 2 : true;
  const others = groups.filter((g) => g.id !== item.id);
  const at = others.findIndex((g) => g.id === over.id);
  if (at < 0) return null;
  return {
    drop: { kind: "group", id: item.id, before: upper ? over.id : (others[at + 1]?.id ?? null) },
    indicator: { type: "group-line", id: over.id, side: upper ? "before" : "after" },
  };
}
