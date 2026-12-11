import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"

import { accentStylesheet } from "@/lib/accent"
import {
  ACCENT_STORAGE_KEY,
  ACCENT_STYLE_ID,
  THEME_STORAGE_KEY,
} from "@/lib/theme-script"

export type Theme = "light" | "dark" | "system"
export type ResolvedTheme = "light" | "dark"

type ThemeContextValue = {
  /** Gewählte Einstellung */
  theme: Theme
  /** Tatsächlich angezeigtes Design (bei "system" nach dem Betriebssystem) */
  resolvedTheme: ResolvedTheme
  setTheme: (theme: Theme) => void
  /** Eigene Akzentfarbe (Hex oder oklch), `null` = Standard der Tokens */
  accent: string | null
  setAccent: (accent: string | null) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

const DARK_QUERY = "(prefers-color-scheme: dark)"

function subscribeSystem(callback: () => void) {
  const query = window.matchMedia(DARK_QUERY)
  query.addEventListener("change", callback)
  return () => query.removeEventListener("change", callback)
}

const getSystemDark = () => window.matchMedia(DARK_QUERY).matches

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* localStorage gesperrt */
  }
}

const isTheme = (value: unknown): value is Theme =>
  value === "light" || value === "dark" || value === "system"

export type ThemeProviderProps = {
  children: ReactNode
  defaultTheme?: Theme
  defaultAccent?: string | null
  storageKey?: string
  accentStorageKey?: string
}

/**
 * Hält Design (Hell/Dunkel/System) und Akzentfarbe, speichert beides in localStorage und
 * setzt `.light`/`.dark` auf `<html>` (die Tailwind-Variante `dark:` braucht die Klasse).
 * Gegen Aufblitzen beim Laden zusätzlich `getThemeScript()` in den `<head>` setzen.
 */
export function ThemeProvider({
  children,
  defaultTheme = "system",
  defaultAccent = null,
  storageKey = THEME_STORAGE_KEY,
  accentStorageKey = ACCENT_STORAGE_KEY,
}: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>(() => {
    const stored = read(storageKey)
    return isTheme(stored) ? stored : defaultTheme
  })
  const [accent, setAccentState] = useState<string | null>(
    () => read(accentStorageKey) ?? defaultAccent
  )

  const systemDark = useSyncExternalStore(subscribeSystem, getSystemDark, () => false)
  const resolvedTheme: ResolvedTheme =
    theme === "system" ? (systemDark ? "dark" : "light") : theme

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle("dark", resolvedTheme === "dark")
    root.classList.toggle("light", resolvedTheme === "light")
    root.style.colorScheme = resolvedTheme
  }, [resolvedTheme])

  useLayoutEffect(() => {
    const css = accentStylesheet(accent)
    let style = document.getElementById(ACCENT_STYLE_ID)
    if (!css) {
      style?.remove()
      return
    }
    if (!style) {
      style = document.createElement("style")
      style.id = ACCENT_STYLE_ID
      document.head.appendChild(style)
    }
    style.textContent = css
  }, [accent])

  // Andere Tabs gleichziehen
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey && isTheme(event.newValue)) setThemeState(event.newValue)
      if (event.key === accentStorageKey) setAccentState(event.newValue)
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [storageKey, accentStorageKey])

  const setTheme = useCallback(
    (next: Theme) => {
      setThemeState(next)
      write(storageKey, next)
    },
    [storageKey]
  )

  const setAccent = useCallback(
    (next: string | null) => {
      setAccentState(next)
      write(accentStorageKey, next)
      // Fertiges CSS für das Init-Skript, das accent.ts nicht kennt
      write(`${accentStorageKey}-css`, next ? accentStylesheet(next) || null : null)
    },
    [accentStorageKey]
  )

  const value = useMemo(
    () => ({ theme, resolvedTheme, setTheme, accent, setAccent }),
    [theme, resolvedTheme, setTheme, accent, setAccent]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error("useTheme muss innerhalb von <ThemeProvider> stehen.")
  return context
}
