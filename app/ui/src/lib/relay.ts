// Brücke zur Rust-Seite. Die Oberfläche fragt den Stand regelmäßig ab (ein Weg für alles, nichts kann auseinanderlaufen).
import { useCallback, useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    __TAURI__: {
      core: { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> };
      /** events and the file dialog: only the soundboard uses them */
      event?: { listen: <T>(name: string, handler: (event: { payload: T }) => void) => Promise<() => void> };
      dialog?: {
        open: (options: Record<string, unknown>) => Promise<string | string[] | null>;
        save: (options: Record<string, unknown>) => Promise<string | null>;
        ask: (message: string, options?: Record<string, unknown>) => Promise<boolean>;
      };
    };
  }
}
export const invoke = <T = void>(command: string, args?: Record<string, unknown>) => window.__TAURI__.core.invoke<T>(command, args);

export type Selection = { kind: "app"; name: string; pid: number } | { kind: "allExceptDiscord" } | { kind: "all" };
export type AudioApp = { name: string; pid: number; playing: boolean };
/** Der mitgelieferte Bot. */
export type LocalBot = { state: "stopped" | "starting" | "running" | "error"; message: string; bot: string; invite: string; servers: number; renaming: boolean };
export type Mode = "remote" | "local";
export type About = { version: string; repository: string };
export type Snapshot = {
  about: About;
  local: LocalBot;
  localAvailable: boolean;
  settings: { mode: Mode; localOwnerId: string; serverUrl: string; selection: Selection | null; volume: number; bitrate: number; muteLocal: boolean; language: string };
  paired: boolean;
  link: { state: "offline" | "connecting" | "online" | "retrying"; message: string; bot: { streaming: boolean; channel: string | null; buffered: number; dropped: number; underruns: number } };
  streaming: boolean;
  level: number;
  captureNote: string;
  /** The note only says the chosen program is not running: a hint, no error. */
  captureWaiting: boolean;
  muteNote: string;
};

export function useRelay() {
  const [state, setState] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const streaming = useRef(false);
  // eine ältere, langsamere Antwort darf eine neuere nicht überschreiben
  const asked = useRef(0), shown = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++asked.current;
    const next = await invoke<Snapshot>("get_state");
    if (mine < shown.current) return;
    shown.current = mine;
    streaming.current = next.streaming;
    setState(next);
  }, []);

  /** Befehl ausführen; `true`, wenn er geklappt hat. Der Fehler bleibt stehen bis zum nächsten Befehl. */
  const call = useCallback(async (command: string, args?: Record<string, unknown>) => {
    // zuerst leeren: so erscheint auch derselbe Fehler ein zweites Mal
    setError("");
    try {
      await invoke(command, args);
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      await refresh().catch(console.error);
    }
  }, [refresh]);

  useEffect(() => {
    let timer = 0, stopped = false;
    const loop = async () => {
      await refresh().catch(console.error);
      if (!stopped) timer = window.setTimeout(loop, streaming.current ? 150 : 700);
    };
    void loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh]);

  return { state, error, setError, call };
}
