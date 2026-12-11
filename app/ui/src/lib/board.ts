// Soundboard: Stand der Rust-Seite, Tastenkürzel und Dateiauswahl.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@/lib/relay";

export type Sound = { id: string; name: string; file: string; shortcut: string; volume: number; seconds: number; /** id of the group; empty: no group */ group: string };
export type Group = { id: string; name: string; collapsed: boolean };
export type Prefs = { opacity: number; volume: number; pinned: boolean; locked: boolean; stopShortcut: string };
export type BoardState = {
  remote: RemoteInfo;
  sounds: Sound[];
  groups: Group[];
  prefs: Prefs;
  playing: { id: string; progress: number }[];
  streaming: boolean;
  /** Kürzel, die sich nicht belegen ließen: Sound-ID (bzw. "stop") → Grund */
  shortcutErrors: Record<string, string>;
};
export type RemoteInfo = { enabled: boolean; port: number; publicUrl: string; running: boolean; error: string; url: string };
export type PrefsPatch = Partial<Prefs>;

export const AUDIO_EXTENSIONS = ["mp3", "wav", "ogg", "flac", "m4a", "aac"];

/** Stand der Rust-Seite; fragt schneller ab, solange etwas spielt (für den Fortschrittsbalken). */
export function useBoard() {
  const [state, setState] = useState<BoardState | null>(null);
  const playing = useRef(false);
  const refresh = useCallback(async () => {
    const next = await invoke<BoardState>("board_state");
    playing.current = next.playing.length > 0;
    setState(next);
  }, []);
  useEffect(() => {
    let timer = 0, stopped = false;
    const loop = async () => {
      await refresh().catch(console.error);
      if (!stopped) timer = window.setTimeout(loop, playing.current ? 80 : 400);
    };
    void loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh]);
  /** Befehl ausführen und danach den Stand holen. Wirft den Fehlertext weiter. */
  const call = useCallback(async <T = void>(command: string, args?: Record<string, unknown>): Promise<T> => {
    try { return await invoke<T>(command, args); } finally { await refresh().catch(console.error); }
  }, [refresh]);
  return { state, call };
}

/** Meldungen der Rust-Seite („erst Start drücken“ nach einem Tastenkürzel bei verstecktem Fenster). */
export function useTauriEvent<T>(name: string, handler: (payload: T) => void) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    let off: (() => void) | undefined, gone = false;
    void window.__TAURI__.event?.listen<T>(name, (e) => latest.current(e.payload)).then((fn) => { if (gone) fn(); else off = fn; });
    return () => { gone = true; off?.(); };
  }, [name]);
}

/** Dateien über das Fenster ziehen. `over` ist wahr, solange etwas über dem Fenster schwebt. */
export function useFileDrop(onDrop: (paths: string[]) => void) {
  const [over, setOver] = useState(false);
  useTauriEvent<unknown>("tauri://drag-enter", () => setOver(true));
  useTauriEvent<unknown>("tauri://drag-leave", () => setOver(false));
  useTauriEvent<{ paths: string[] }>("tauri://drag-drop", (p) => { setOver(false); if (p.paths?.length) onDrop(p.paths); });
  return over;
}

/** Systemdialog zum Wählen von Klangdateien; leer, wenn abgebrochen. */
export async function pickSounds(title: string, filterName: string): Promise<string[]> {
  const picked = await window.__TAURI__.dialog?.open({ multiple: true, title, filters: [{ name: filterName, extensions: AUDIO_EXTENSIONS }] });
  return picked == null ? [] : Array.isArray(picked) ? picked : [picked];
}

// ── Tastenkürzel ──
const MODIFIER_CODES = new Set(["ControlLeft", "ControlRight", "ShiftLeft", "ShiftRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "OSLeft", "OSRight", "AltGraph"]);
const ALONE_OK = /^(F([1-9]|1[0-9]|2[0-4])|Numpad.+|Pause|ScrollLock|PrintScreen|Insert)$/;

/**
 * Das Kürzel aus einem Tastendruck im Format der Rust-Seite („Ctrl+Shift+KeyA“, die Tastennamen sind die der Web-Norm).
 * `null`: nur ein Zusatztaster gedrückt, es geht weiter. Ohne Zusatztaster sind nur Tasten erlaubt, die beim Tippen nicht stören.
 */
export function shortcutFromEvent(e: KeyboardEvent): { shortcut: string } | { needsModifier: true } | null {
  if (MODIFIER_CODES.has(e.code)) return null;
  const parts = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean) as string[];
  if (parts.length === 0 && !ALONE_OK.test(e.code)) return { needsModifier: true };
  return { shortcut: [...parts, e.code].join("+") };
}

const KEY_NAMES: Record<string, string> = { Space: "Space", Escape: "Esc", Enter: "Enter", Backspace: "⌫", Delete: "Del", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", NumpadAdd: "Num +", NumpadSubtract: "Num −", NumpadMultiply: "Num ×", NumpadDivide: "Num ÷", NumpadEnter: "Num ⏎", NumpadDecimal: "Num ." };

/** Lesbar: „Ctrl+Shift+A“. */
export function prettyShortcut(shortcut: string): string {
  return shortcut.split("+").map((part) => {
    if (KEY_NAMES[part]) return KEY_NAMES[part];
    if (/^Key[A-Z]$/.test(part)) return part.slice(3);
    if (/^Digit\d$/.test(part)) return part.slice(5);
    if (/^Numpad\d$/.test(part)) return `Num ${part.slice(6)}`;
    return part === "Super" ? "Win" : part;
  }).join("+");
}
