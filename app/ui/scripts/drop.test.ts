// bun scripts/drop.test.ts: prüft die Ziele beim Ziehen im Soundboard (läuft auch im Build)
import { resolveDrop, type Hit } from "../src/lib/drop";
import type { Group, Sound } from "../src/lib/board";

const sound = (id: string, group = ""): Sound => ({ id, name: id, file: `${id}.wav`, shortcut: "", volume: 1, seconds: 1, group });
const group = (id: string): Group => ({ id, name: id, collapsed: false });
const sounds = [sound("a"), sound("b"), sound("c"), sound("d", "G"), sound("e", "G")];
const groups = [group("G"), group("H"), group("I")];
const card = (id: string, g: string, x: number): Hit => ({ x, y: 10, card: { id, group: g, left: 100, width: 80 } });

let failed = 0;
const is = (name: string, actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) { console.error(`✗ ${name}\n  was  ${JSON.stringify(actual)}\n  want ${JSON.stringify(expected)}`); failed++; }
};
const drop = (item: Parameters<typeof resolveDrop>[0], hit: Hit) => resolveDrop(item, hit, sounds, groups)?.drop ?? null;
const mark = (item: Parameters<typeof resolveDrop>[0], hit: Hit) => resolveDrop(item, hit, sounds, groups)?.indicator ?? null;

// Klang über einem Knopf: linke Hälfte = davor, rechte = vor dem nächsten derselben Gruppe
is("vor dem Knopf", drop({ kind: "sound", id: "c" }, card("a", "", 110)), { kind: "sound", id: "c", group: "", before: "a" });
is("Strich davor", mark({ kind: "sound", id: "c" }, card("a", "", 110)), { type: "card", id: "a", side: "before" });
is("hinter dem Knopf = vor dem nächsten", drop({ kind: "sound", id: "c" }, card("a", "", 170)), { kind: "sound", id: "c", group: "", before: "b" });
is("hinter dem letzten = ans Ende", drop({ kind: "sound", id: "a" }, card("c", "", 170)), { kind: "sound", id: "a", group: "", before: null });
is("der gezogene wird übersprungen", drop({ kind: "sound", id: "b" }, card("a", "", 170)), { kind: "sound", id: "b", group: "", before: "c" });
is("in eine Gruppe, hinter dem ersten", drop({ kind: "sound", id: "a" }, card("d", "G", 170)), { kind: "sound", id: "a", group: "G", before: "e" });
is("über sich selbst: nichts", drop({ kind: "sound", id: "a" }, card("a", "", 110)), null);
// über einer Gruppe, über dem Bereich, über nichts
is("in die Gruppe", drop({ kind: "sound", id: "a" }, { x: 0, y: 0, group: { id: "H", top: 0, height: 30 } }), { kind: "sound", id: "a", group: "H", before: null });
is("Gruppe als Ziel", mark({ kind: "sound", id: "a" }, { x: 0, y: 0, group: { id: "H", top: 0, height: 30 } }), { type: "into", id: "H" });
is("nach oben, ohne Gruppe", drop({ kind: "sound", id: "d" }, { x: 0, y: 0, root: true }), { kind: "sound", id: "d", group: "", before: null });
is("ins Leere", drop({ kind: "sound", id: "d" }, { x: 0, y: 0 }), null);
// Gruppen
is("Gruppe davor (obere Hälfte)", drop({ kind: "group", id: "I" }, { x: 0, y: 5, group: { id: "H", top: 0, height: 40 } }), { kind: "group", id: "I", before: "H" });
is("Gruppe dahinter (untere Hälfte)", drop({ kind: "group", id: "G" }, { x: 0, y: 30, group: { id: "H", top: 0, height: 40 } }), { kind: "group", id: "G", before: "I" });
is("hinter der letzten = ans Ende", drop({ kind: "group", id: "G" }, { x: 0, y: 30, group: { id: "I", top: 0, height: 40 } }), { kind: "group", id: "G", before: null });
is("Strich der Gruppe", mark({ kind: "group", id: "G" }, { x: 0, y: 30, group: { id: "H", top: 0, height: 40 } }), { type: "group-line", id: "H", side: "after" });
is("über sich selbst: nichts", drop({ kind: "group", id: "G" }, { x: 0, y: 5, group: { id: "G", top: 0, height: 40 } }), null);
is("über einem Knopf in einer Gruppe = über der Gruppe", drop({ kind: "group", id: "I" }, card("d", "G", 110)), { kind: "group", id: "I", before: "G" });
is("über einem losen Knopf: nichts", drop({ kind: "group", id: "I" }, card("a", "", 110)), null);

if (failed) process.exit(1);
console.log("drop ok");
