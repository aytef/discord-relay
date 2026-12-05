// Texts of the interface in several languages. A language is one JSON file in ./locales: the file name is the language code
// (de.json), "_name" is its name as the language itself writes it. Adding a language means adding that file; en.json is the
// reference every other file is checked against (bun scripts/check-locales.ts, part of the build).
//
// The Rust side (tray menu, error messages) has its own texts in app/core/locales and follows this choice (command set_language).
import { createElement, Fragment, useSyncExternalStore, type ReactNode } from "react";
import en from "./locales/en.json";

export type Key = Exclude<keyof typeof en, "_name">;
type Messages = Record<string, string>;

const files = import.meta.glob<Messages>("./locales/*.json", { eager: true, import: "default" });
export const LANGUAGES = Object.entries(files)
  .map(([path, messages]) => ({ code: /\/([^/]+)\.json$/.exec(path)![1]!, name: messages._name ?? path, messages }))
  .sort((a, b) => a.code.localeCompare(b.code));
export const FALLBACK = "en";
const catalog = (code: string) => LANGUAGES.find((l) => l.code === code)?.messages;

/** "automatic" or a language code. */
export type Setting = "auto" | string;
const KEY = "relay.language";
const listeners = new Set<() => void>();

/** The language code for a setting; "automatic" takes the first language of the system that is available. */
export function resolveLanguage(setting: Setting): string {
  if (setting !== "auto" && catalog(setting)) return setting;
  for (const wanted of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const code = wanted.toLowerCase().replace("_", "-");
    const found = LANGUAGES.find((l) => l.code === code) ?? LANGUAGES.find((l) => l.code === code.split("-")[0]);
    if (found) return found.code;
  }
  return FALLBACK;
}

const stored = (): Setting => { try { return localStorage.getItem(KEY) || "auto"; } catch { return "auto"; } };
let setting: Setting = stored(); // in memory too, so the choice holds without localStorage
let current = resolveLanguage(setting);

/** The text for a key in the current language; a missing text comes from English. `{name}` is replaced from `params`. */
export function t(key: Key, params?: Record<string, string | number>): string {
  let text = catalog(current)?.[key] ?? catalog(FALLBACK)?.[key] ?? key;
  if (params) for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value));
  return text;
}

/** Like `t`, with the form for the count `n` (key.one, key.other, …, by the plural rules of the language); `{n}` is filled in. */
export function tn(key: string, n: number, params?: Record<string, string | number>): string {
  const category = new Intl.PluralRules(current).select(n);
  const messages = catalog(current), fallback = catalog(FALLBACK);
  const found = [`${key}.${category}`, `${key}.other`, `${key}.one`].find((k) => messages?.[k] !== undefined || fallback?.[k] !== undefined);
  return t((found ?? key) as Key, { n, ...params });
}

/** Text with parts that are not text: `{name}` is replaced by the node of the same name in `parts`. */
export function rich(key: Key, parts: Record<string, ReactNode>): ReactNode {
  const pieces = t(key).split(/(\{[a-zA-Z]+\})/);
  return createElement(Fragment, null, ...pieces.map((piece, i) => {
    const name = /^\{([a-zA-Z]+)\}$/.exec(piece)?.[1];
    return createElement(Fragment, { key: i }, name !== undefined && name in parts ? parts[name] : piece);
  }));
}

/** Chosen language and the setter. Every component using it renders again on a change. */
export function useLanguage() {
  const value = useSyncExternalStore((cb) => { listeners.add(cb); return () => void listeners.delete(cb); }, () => current);
  const choose = (next: Setting) => {
    setting = next;
    current = resolveLanguage(next);
    try { localStorage.setItem(KEY, next); } catch { /* private mode */ }
    document.documentElement.lang = current;
    listeners.forEach((l) => l());
  };
  return { setting, language: value, choose };
}

document.documentElement.lang = current;
