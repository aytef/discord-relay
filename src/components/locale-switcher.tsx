"use client"

import * as React from "react"
import type { ComponentProps } from "react"
import { TranslateIcon } from "@phosphor-icons/react"

import { cn } from "@/lib/utils"
import { Flag } from "@/components/flag"
import { useLocale, useMessages, type Messages } from "@/lib/locale"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export type LocaleSwitcherLabels = Messages["localeSwitcher"]

export type LocaleOption = {
  /** Sprachcode, z. B. `en`, `de`, `en-US` */
  code: string
  /** Name der Sprache; ohne in ihrer eigenen Sprache (`Deutsch`, `English`) */
  label?: string
  /** Land der Flagge, wenn es vom Sprachcode abweicht (`en` zeigt GB, hier `US`) */
  country?: string
}

type Option = Required<Pick<LocaleOption, "code" | "label">> & { country?: string }

type Common = {
  /** Wählbare Sprachen: Codes oder Optionen mit eigenem Namen und Flagge */
  locales: Array<string | LocaleOption>
  /** Gewählte Sprache; ohne gilt die des `LocaleProvider`. `en-GB` trifft auch `en`. */
  value?: string
  onValueChange?: (code: string) => void
  /** `flag` zeigt die Flagge, `language` ein Sprachsymbol, `none` nichts. In Listen steht das Sprachsymbol nur am Knopf, nicht je Eintrag. */
  icon?: "flag" | "language" | "none"
  /** Sprache als Wort zeigen */
  showLabel?: boolean
  /** `name` schreibt „Deutsch“, `code` schreibt „DE“ */
  labelStyle?: "name" | "code"
  labels?: Partial<LocaleSwitcherLabels>
}

const capitalize = (text: string, locale: string) =>
  text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)

/** Name einer Sprache in ihr selbst; fällt auf den Code zurück, wenn Intl sie nicht kennt */
function nativeName(code: string) {
  try {
    const name = new Intl.DisplayNames([code], { type: "language" }).of(code)
    return name ? capitalize(name, code) : code
  } catch {
    return code
  }
}

function useOptions(locales: Common["locales"], value?: string) {
  const context = useLocale().locale
  const options = React.useMemo<Option[]>(
    () =>
      locales.map((entry) => {
        const option = typeof entry === "string" ? { code: entry } : entry
        return { ...option, label: option.label ?? nativeName(option.code) }
      }),
    [locales],
  )
  const wanted = (value ?? context).toLowerCase()
  const current =
    options.find((option) => option.code.toLowerCase() === wanted) ??
    options.find((option) => option.code.toLowerCase() === wanted.split("-")[0]) ??
    options.find((option) => option.code.toLowerCase().split("-")[0] === wanted.split("-")[0])
  return { options, current }
}

/** Symbol eines Eintrags; `inList` für Zeilen in Menüs, wo ein Sprachsymbol nichts unterscheidet */
function OptionIcon({
  option,
  icon,
  inList,
}: {
  option: Option
  icon: Common["icon"]
  inList?: boolean
}) {
  if (icon === "flag") return <Flag country={option.country} locale={option.code} />
  if (icon === "language" && !inList) return <TranslateIcon aria-hidden />
  return null
}

const textOf = (option: Option, style: "name" | "code") =>
  style === "code" ? option.code.toUpperCase() : option.label

/* -------------------------------------------------------------------------- */
/*                                Toggle-Button                               */
/* -------------------------------------------------------------------------- */

export type LocaleToggleProps = Omit<ComponentProps<typeof Button>, "onClick" | "children"> & Common

/** Ein Knopf: wechselt bei jedem Klick zur nächsten Sprache. */
export function LocaleToggle({
  locales,
  value,
  onValueChange,
  icon = "flag",
  showLabel = false,
  labelStyle = "code",
  labels: labelsProp,
  variant = "outline",
  size,
  ...props
}: LocaleToggleProps) {
  const labels = useMessages("localeSwitcher", labelsProp)
  const { options, current } = useOptions(locales, value)
  if (options.length === 0) return null
  const index = current ? options.indexOf(current) : -1
  const next = options[(index + 1) % options.length]!
  const shown = current ?? options[0]!
  const iconOnly = !showLabel

  return (
    <Button
      variant={variant}
      size={size ?? (iconOnly ? "icon" : "default")}
      aria-label={iconOnly ? `${labels.language}: ${shown.label}` : undefined}
      title={`${labels.language}: ${shown.label} → ${next.label}`}
      onClick={() => onValueChange?.(next.code)}
      {...props}
    >
      <OptionIcon option={shown} icon={icon} />
      {showLabel && textOf(shown, labelStyle)}
    </Button>
  )
}

/* -------------------------------------------------------------------------- */
/*                          Umschalter (Knöpfe in Reihe)                       */
/* -------------------------------------------------------------------------- */

export type LocaleSwitchProps = Omit<ComponentProps<"div">, "children" | "onChange"> & Common

/** Knöpfe nebeneinander, einer je Sprache; der aktive ist Tinte. */
export function LocaleSwitch({
  locales,
  value,
  onValueChange,
  icon = "flag",
  showLabel: showLabelProp = true,
  labelStyle = "code",
  labels: labelsProp,
  className,
  ...props
}: LocaleSwitchProps) {
  const labels = useMessages("localeSwitcher", labelsProp)
  const { options, current } = useOptions(locales, value)
  // Ein Sprachsymbol wäre bei jedem Knopf gleich, also braucht jeder ein Wort
  const showLabel = showLabelProp || icon === "language"

  return (
    <div
      role="radiogroup"
      aria-label={labels.language}
      data-slot="locale-switch"
      className={cn("inline-flex w-fit border border-input", className)}
      {...props}
    >
      {options.map((option) => {
        const active = option === current
        return (
          <Button
            key={option.code}
            role="radio"
            aria-checked={active}
            aria-label={showLabel && labelStyle === "name" ? undefined : option.label}
            lang={option.code}
            title={option.label}
            variant={active ? "default" : "ghost"}
            size={showLabel ? "sm" : "icon-sm"}
            className="rounded-none border-0"
            onClick={() => onValueChange?.(option.code)}
          >
            <OptionIcon option={option} icon={icon} inList />
            {showLabel && textOf(option, labelStyle)}
          </Button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                   Select                                   */
/* -------------------------------------------------------------------------- */

export type LocaleSelectProps = Common & {
  className?: string
  size?: "sm" | "default"
}

/** Auswahlfeld; die Liste nennt immer Flagge und Namen, das Feld zeigt, was gewählt ist. */
export function LocaleSelect({
  locales,
  value,
  onValueChange,
  icon = "flag",
  showLabel = true,
  labelStyle = "name",
  labels: labelsProp,
  className,
  size,
}: LocaleSelectProps) {
  const labels = useMessages("localeSwitcher", labelsProp)
  const { options, current } = useOptions(locales, value)
  const items = options.map((option) => ({ value: option.code, label: textOf(option, labelStyle) }))

  return (
    <Select
      items={items}
      value={current?.code ?? null}
      onValueChange={(code) => {
        if (code) onValueChange?.(code)
      }}
    >
      <SelectTrigger
        size={size}
        aria-label={labels.language}
        className={cn(showLabel ? "min-w-36" : "min-w-0", className)}
      >
        {current && <OptionIcon option={current} icon={icon} />}
        <SelectValue className={cn(!showLabel && "sr-only")} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.code} value={option.code} lang={option.code}>
            <OptionIcon option={option} icon={icon} inList />
            {textOf(option, labelStyle)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/* -------------------------------------------------------------------------- */
/*                                  Dropdown                                  */
/* -------------------------------------------------------------------------- */

export type LocaleDropdownProps = Omit<ComponentProps<typeof Button>, "children"> &
  Common & {
    align?: "start" | "center" | "end"
  }

/** Knopf mit Menü: zeigt die aktuelle Sprache, im Menü stehen alle mit Flagge und Namen. */
export function LocaleDropdown({
  locales,
  value,
  onValueChange,
  icon = "flag",
  showLabel = false,
  labelStyle = "code",
  labels: labelsProp,
  align = "end",
  variant = "outline",
  size,
  ...props
}: LocaleDropdownProps) {
  const labels = useMessages("localeSwitcher", labelsProp)
  const { options, current } = useOptions(locales, value)
  const shown = current ?? options[0]
  if (!shown) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={variant}
            size={size ?? (showLabel ? "default" : "icon")}
            aria-label={`${labels.language}: ${shown.label}`}
            {...props}
          />
        }
      >
        <OptionIcon option={shown} icon={icon} />
        {showLabel && textOf(shown, labelStyle)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-40">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{labels.language}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={current?.code}
            onValueChange={(code) => onValueChange?.(code)}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem key={option.code} value={option.code} lang={option.code}>
                <OptionIcon option={option} icon={icon} inList />
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
