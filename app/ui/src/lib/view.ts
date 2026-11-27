import { useSyncExternalStore } from "react";

/** Wie die Wiedergabe aussieht: als Player-Karte oder als Orb. */
export type View = "player" | "orb";
export const VIEWS: { id: View; label: string }[] = [{ id: "player", label: "player" }, { id: "orb", label: "orb" }];

const KEY = "relay.view";
const listeners = new Set<() => void>();
const stored = (): View => { try { return localStorage.getItem(KEY) === "orb" ? "orb" : "player"; } catch { return "player"; } };
let view = stored(); // im Speicher, damit die Wahl auch ohne localStorage gilt

export function useView() {
  const value = useSyncExternalStore((cb) => { listeners.add(cb); return () => void listeners.delete(cb); }, () => view);
  const setView = (next: View) => {
    view = next;
    try { localStorage.setItem(KEY, next); } catch { /* privater Modus */ }
    listeners.forEach((l) => l());
  };
  return { view: value, setView };
}
