import * as React from "react"
import { GlobeIcon } from "@phosphor-icons/react"
import ReactCountryFlag from "react-country-flag"

import { cn } from "@/lib/utils"

/**
 * Wo die Flaggen-SVG liegen (flag-icons, 4:3, eine Datei je Land in Kleinbuchstaben).
 * Standard ist das CDN von react-country-flag; für Offline-Betrieb oder ohne Fremdanfrage
 * die Dateien selbst ausliefern und `cdnUrl` auf den eigenen Ordner setzen.
 */
export const DEFAULT_FLAG_URL = "https://cdn.jsdelivr.net/gh/lipis/flag-icons/flags/4x3/"

/** Standardland je Sprache, wenn der Code keine Region nennt: `en` → GB, `de` → DE */
const LANGUAGE_COUNTRY: Record<string, string> = {
  ar: "SA",
  bg: "BG",
  cs: "CZ",
  da: "DK",
  de: "DE",
  el: "GR",
  en: "GB",
  es: "ES",
  et: "EE",
  fi: "FI",
  fr: "FR",
  he: "IL",
  hi: "IN",
  hr: "HR",
  hu: "HU",
  id: "ID",
  it: "IT",
  ja: "JP",
  ko: "KR",
  lt: "LT",
  lv: "LV",
  nb: "NO",
  nl: "NL",
  no: "NO",
  pl: "PL",
  pt: "PT",
  ro: "RO",
  ru: "RU",
  sk: "SK",
  sl: "SI",
  sr: "RS",
  sv: "SE",
  th: "TH",
  tr: "TR",
  uk: "UA",
  vi: "VN",
  zh: "CN",
}

/**
 * Land eines Sprachcodes: die Region, wenn der Code eine nennt (`en-US` → US, `de-AT` → AT),
 * sonst das Standardland der Sprache (`de` → DE). Ohne Treffer `undefined`.
 */
export function localeToCountry(locale: string): string | undefined {
  const [language = "", ...rest] = locale.split(/[-_]/)
  const region = rest.find((part) => /^[a-z]{2}$/i.test(part))
  return region?.toUpperCase() ?? LANGUAGE_COUNTRY[language.toLowerCase()]
}

export type FlagProps = Omit<React.ComponentProps<"span">, "children"> & {
  /** Ländercode nach ISO 3166 (`DE`, `GB`, `US` …) */
  country?: string
  /** Sprachcode statt Land: `de`, `en-US`; die Flagge wird daraus abgeleitet */
  locale?: string
  /** Alternativtext; ohne ist die Flagge reine Dekoration neben einem Text */
  title?: string
  /** Ordner der Flaggen-SVG, siehe `DEFAULT_FLAG_URL` */
  cdnUrl?: string
}

/**
 * Flagge als kleine Fläche mit Haarlinie, 4:3 und eckig, über react-country-flag. Ohne
 * Land oder wenn die Datei nicht lädt, erscheint ein Globus. Die Größe folgt der Schrift
 * (`h-4`), per `className` änderbar.
 */
export function Flag({
  country,
  locale,
  title,
  cdnUrl = DEFAULT_FLAG_URL,
  className,
  ...props
}: FlagProps) {
  const code = country ?? (locale ? localeToCountry(locale) : undefined)
  const [failed, setFailed] = React.useState(false)
  React.useEffect(() => setFailed(false), [code, cdnUrl])
  const known = !!code && /^[a-z]{2}$/i.test(code) && !failed

  return (
    <span
      data-slot="flag"
      data-country={known ? code.toUpperCase() : undefined}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={cn(
        "relative inline-flex aspect-[4/3] h-4 shrink-0 items-center justify-center overflow-hidden align-middle",
        known &&
          "after:absolute after:inset-0 after:ring-1 after:ring-foreground/15 after:ring-inset",
        className,
      )}
      {...props}
    >
      {known ? (
        <ReactCountryFlag
          svg
          countryCode={code}
          cdnUrl={cdnUrl}
          alt=""
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
          style={{ width: "100%", height: "100%" }}
        />
      ) : (
        <GlobeIcon className="size-full text-muted-foreground" />
      )}
    </span>
  )
}
