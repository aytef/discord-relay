import { useEffect, useSyncExternalStore } from "react";
import { accentSheet, isHex } from "@/lib/accent";

export type Theme = "system" | "light" | "dark";
export const THEMES: { id: Theme; label: string }[] = [{ id: "system", label: "system" }, { id: "light", label: "hell" }, { id: "dark", label: "dunkel" }];
const KEY = "relay.theme";
const listeners = new Set<() => void>();
const read = (): Theme => { try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "system"; } catch { return "system"; } };
const subscribe = (cb: () => void) => { listeners.add(cb); return () => void listeners.delete(cb); };

/** Gewähltes Design (system = folgt dem Betriebssystem); überall synchron, gespeichert im Browser. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read);
  const setTheme = (t: Theme) => { try { localStorage.setItem(KEY, t); } catch { /* privater Modus */ } listeners.forEach((l) => l()); };
  return { theme, setTheme };
}

/** Setzt die Klasse `dark` am Dokument passend zur Wahl. Einmal in der App aufrufen. */
export function useApplyTheme() {
  const { theme } = useTheme();
  useEffect(() => {
    const m = matchMedia("(prefers-color-scheme: dark)");
    const on = () => document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && m.matches));
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [theme]);
}

// ── Akzentfarbe ──
const ACCENT_KEY = "relay.accent";
const readAccent = (): string | null => { try { const v = localStorage.getItem(ACCENT_KEY); return isHex(v) ? v : null; } catch { return null; } };
let accent = readAccent(); // im Speicher, damit die Wahl auch ohne localStorage (privater Modus) gilt

/** Eigene Akzentfarbe anwenden; null = Standard (Lila aus index.css). Beim Start aufgerufen, damit nichts umspringt. */
export function applyAccent(hex: string | null = accent) {
  let tag = document.getElementById("accent-sheet");
  if (!hex) return void tag?.remove();
  if (!tag) { tag = Object.assign(document.createElement("style"), { id: "accent-sheet" }); document.head.append(tag); }
  tag.textContent = accentSheet(hex);
}

export function useAccent() {
  const value = useSyncExternalStore(subscribe, () => accent);
  const setAccent = (hex: string | null) => {
    accent = hex && isHex(hex) ? hex.toLowerCase() : null;
    try { accent ? localStorage.setItem(ACCENT_KEY, accent) : localStorage.removeItem(ACCENT_KEY); } catch { /* privater Modus */ }
    applyAccent();
    listeners.forEach((l) => l());
  };
  return { accent: value, setAccent };
}
