import * as React from "react"

import { de } from "./locales/de"
import { en, type Messages } from "./locales/en"

/**
 * Sprache für alle byteforge-Komponenten.
 *
 * Die Texte liegen zentral in `locales/en.ts` und `locales/de.ts`, nach Komponente gegliedert
 * (`dialog`, `pagination`, `dataTable`, …). Ein Text wird in dieser Reihenfolge gesucht, das
 * Spätere gewinnt, sobald es den Schlüssel enthält:
 *
 * 1. Englisch (`locales/en.ts`), die vollständige Grundlage
 * 2. mitgelieferte Sprache (`de` passt auch zu `de-AT`, danach `de-AT` selbst)
 * 3. `locales` des `LocaleProvider`, etwa aus einem eigenen locales-Ordner (äußere Provider zuerst)
 * 4. die `labels`-Prop an der einzelnen Komponente
 *
 * Ohne Provider gilt Englisch.
 */

export type { Messages }

/** Jeder Schlüssel darf fehlen, auch verschachtelt */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends string ? string : DeepPartial<T[K]>
}

/** Texte einer Sprache: Komponenten-Namespaces und eigene (z. B. `app`) */
export type LocaleMessages = DeepPartial<Messages> & Record<string, unknown>

/** Texte je Sprachcode, z. B. `{ de: {...}, fr: {...} }` */
export type Locales = Record<string, LocaleMessages>

/** Mitgelieferte Sprachen */
export const BUILT_IN_LOCALES: Locales = { en, de }

type LocaleContextValue = {
  /** BCP-47-Code, z. B. `en`, `de`, `de-AT` */
  locale: string
  /** Datums-Locale für Kalender und Date Picker, z. B. `de` aus `react-day-picker/locale` */
  dateLocale?: object
  /** Fertig zusammengeführte Texte der aktuellen Sprache */
  messages: Messages & Record<string, unknown>
  /** Eigene Texte aller umgebenden Provider, äußere zuerst */
  sources: Locales[]
}

const LocaleContext = React.createContext<LocaleContextValue>({
  locale: "en",
  messages: en,
  sources: [],
})

export type LocaleProviderProps = {
  /** Sprache; ohne Angabe die des umgebenden Providers, sonst `en` */
  locale?: string
  dateLocale?: object
  /**
   * Eigene Texte je Sprache. Überschreibt nur die Schlüssel, die darin stehen, und darf neue
   * Sprachen (`fr`) oder eigene Namespaces (`app`) enthalten. Aus einem Ordner mit
   * `localesFromFiles()`.
   */
  locales?: Locales
  children?: React.ReactNode
}

/** Setzt die Sprache für alles darunter; verschachtelte Provider erben, was sie nicht setzen */
export function LocaleProvider({ locale, dateLocale, locales, children }: LocaleProviderProps) {
  const parent = React.useContext(LocaleContext)
  const value = React.useMemo<LocaleContextValue>(() => {
    const next = locale ?? parent.locale
    const sources = locales ? [...parent.sources, locales] : parent.sources
    return {
      locale: next,
      dateLocale: dateLocale ?? parent.dateLocale,
      messages: getMessages(next, ...sources),
      sources,
    }
  }, [locale, dateLocale, locales, parent])
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

/** Aktuelle Sprache, Datums-Locale und alle Texte */
export function useLocale() {
  return React.useContext(LocaleContext)
}

/**
 * Texte eines Namespace in der aktuellen Sprache, mit `overrides` (meist die `labels`-Prop) obenauf.
 * Für eigene Namespaces den Typ angeben: `useMessages<{ title: string }>("app")`.
 */
export function useMessages<K extends keyof Messages>(
  namespace: K,
  overrides?: DeepPartial<Messages[K]>
): Messages[K]
export function useMessages<T extends object = Record<string, string>>(
  namespace: string,
  overrides?: DeepPartial<T>
): T
export function useMessages(namespace: string, overrides?: object) {
  const { messages } = useLocale()
  const base = (messages[namespace] ?? {}) as Record<string, unknown>
  // ohne Overrides dasselbe Objekt, damit Memos stabil bleiben
  return React.useMemo(
    () => (overrides && hasDefined(overrides) ? deepMerge({}, base, overrides) : base),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, JSON.stringify(overrides ?? null)]
  )
}

/**
 * Alle Texte einer Sprache, auch außerhalb von React (Server, Tests, E-Mails).
 * `sources` wie die `locales`-Prop, spätere gewinnen.
 */
export function getMessages(locale: string, ...sources: Locales[]): Messages & Record<string, unknown> {
  const code = locale.toLowerCase()
  const language = code.split("-")[0]!
  const out = deepMerge({}, en) as Messages & Record<string, unknown>
  for (const source of [BUILT_IN_LOCALES, ...sources]) {
    const byCode = lowerKeys(source)
    deepMerge(out, byCode[language], code !== language ? byCode[code] : undefined)
  }
  return out
}

/** Ersetzt `{name}` in einem Text, z. B. `format("Seite {page}", { page: 2 })` */
export function format(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match
  )
}

/* -------------------------------------------------------------------------- */
/*                              locales-Ordner                                */
/* -------------------------------------------------------------------------- */

const LANGUAGE_CODE = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i

/**
 * Macht aus den Dateien eines locales-Ordners die `locales` für den Provider.
 * Zwei Formen, auch gemischt:
 *
 * - eine Datei je Sprache: `locales/de.json` → `{ de: <Inhalt> }`
 * - ein Ordner je Sprache, eine Datei je Namespace: `locales/de/dialog.json` → `{ de: { dialog: <Inhalt> } }`
 *
 * Akzeptiert JSON und Module mit default export. Mit Vite:
 * `localesFromFiles(import.meta.glob("./locales/**\/*.json", { eager: true, import: "default" }))`
 */
export function localesFromFiles(files: Record<string, unknown>): Locales {
  const out: Locales = {}
  for (const [path, file] of Object.entries(files)) {
    const data = unwrap(file)
    if (!isPlainObject(data)) continue
    const parts = path.replace(/\\/g, "/").replace(/\.(json|[cm]?[jt]sx?)$/, "").split("/")
    const name = parts.at(-1)!
    const folder = parts.at(-2) ?? ""
    if (LANGUAGE_CODE.test(folder)) {
      // locales/de/dialog.json; locales/de/index.json zählt als ganze Sprache
      const lang = folder.toLowerCase()
      out[lang] ??= {}
      deepMerge(out[lang]!, name === "index" ? data : { [name]: data })
    } else if (LANGUAGE_CODE.test(name)) {
      const lang = name.toLowerCase()
      out[lang] ??= {}
      deepMerge(out[lang]!, data)
    }
  }
  return out
}

/* -------------------------------------------------------------------------- */

function unwrap(file: unknown) {
  return isPlainObject(file) && "default" in file && Object.keys(file).length === 1
    ? file.default
    : file
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function hasDefined(value: object) {
  return Object.values(value).some((v) => v !== undefined)
}

function lowerKeys(source: Locales): Locales {
  return Object.fromEntries(Object.entries(source).map(([k, v]) => [k.toLowerCase(), v]))
}

/** Führt Objekte tief zusammen; `undefined` überschreibt nichts, Arrays werden ersetzt */
function deepMerge(target: Record<string, unknown>, ...sources: (object | undefined)[]) {
  for (const source of sources) {
    if (!source) continue
    for (const [key, value] of Object.entries(source)) {
      if (value === undefined) continue
      if (isPlainObject(value)) {
        const current = target[key]
        target[key] = deepMerge(isPlainObject(current) ? { ...current } : {}, value)
      } else {
        target[key] = value
      }
    }
  }
  return target
}
