import type { ComponentProps } from "react"
import { DesktopIcon, MoonIcon, SunIcon } from "@phosphor-icons/react"

import { cn } from "@/lib/utils"
import { useMessages, type Messages } from "@/lib/locale"
import { useTheme, type Theme } from "@/components/theme-provider"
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

export type ThemeLabels = Messages["themeToggle"]

const THEMES: Theme[] = ["light", "dark", "system"]

/** Wählbare Einstellungen; ohne System nur Hell und Dunkel */
const themesFor = (withSystem: boolean): Theme[] => (withSystem ? THEMES : ["light", "dark"])

type WithSystem = {
  /** "System" als eigene Einstellung anbieten. Ohne gilt das tatsächlich sichtbare Design als gewählt. */
  withSystem?: boolean
}

const ICONS = { light: SunIcon, dark: MoonIcon, system: DesktopIcon } as const

function ThemeIcon({ theme, className }: { theme: Theme; className?: string }) {
  const Icon = ICONS[theme]
  return <Icon className={className} aria-hidden="true" />
}

/* -------------------------------------------------------------------------- */
/*                                Toggle-Button                               */
/* -------------------------------------------------------------------------- */

export type ThemeToggleProps = Omit<ComponentProps<typeof Button>, "onClick" | "children"> & {
  /** Auch "System" durchschalten (Hell → Dunkel → System). Sonst nur Hell ↔ Dunkel. */
  withSystem?: boolean
  /** Neben dem Symbol die Einstellung als Wort zeigen */
  showLabel?: boolean
  labels?: Partial<ThemeLabels>
}

/** Ein Knopf: wechselt bei jedem Klick das Design. */
export function ThemeToggle({
  withSystem = false,
  showLabel = false,
  labels: labelsProp,
  variant = "outline",
  size,
  ...props
}: ThemeToggleProps) {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const labels = useMessages("themeToggle", labelsProp)

  const shown: Theme = withSystem ? theme : resolvedTheme
  const next: Theme = withSystem
    ? THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!
    : resolvedTheme === "dark"
      ? "light"
      : "dark"

  return (
    <Button
      variant={variant}
      size={size ?? (showLabel ? "default" : "icon")}
      aria-label={showLabel ? undefined : `${labels.theme}: ${labels[shown]}`}
      title={`${labels.theme}: ${labels[shown]} → ${labels[next]}`}
      onClick={() => setTheme(next)}
      {...props}
    >
      <ThemeIcon theme={shown} />
      {showLabel && labels[shown]}
    </Button>
  )
}

/* -------------------------------------------------------------------------- */
/*                          Umschalter (drei Knöpfe)                          */
/* -------------------------------------------------------------------------- */

export type ThemeSwitchProps = Omit<ComponentProps<"div">, "children"> &
  WithSystem & {
    showLabels?: boolean
    labels?: Partial<ThemeLabels>
  }

/** Knöpfe nebeneinander (Hell, Dunkel, System), der aktive ist Tinte. */
export function ThemeSwitch({
  withSystem = true,
  showLabels = false,
  labels: labelsProp,
  className,
  ...props
}: ThemeSwitchProps) {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const labels = useMessages("themeToggle", labelsProp)
  const selected = withSystem ? theme : resolvedTheme

  return (
    <div
      role="radiogroup"
      aria-label={labels.theme}
      data-slot="theme-switch"
      className={cn("inline-flex w-fit border border-input", className)}
      {...props}
    >
      {themesFor(withSystem).map((value) => {
        const active = selected === value
        return (
          <Button
            key={value}
            role="radio"
            aria-checked={active}
            aria-label={showLabels ? undefined : labels[value]}
            title={labels[value]}
            variant={active ? "default" : "ghost"}
            size={showLabels ? "sm" : "icon-sm"}
            className="rounded-none border-0"
            onClick={() => setTheme(value)}
          >
            <ThemeIcon theme={value} />
            {showLabels && labels[value]}
          </Button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                   Select                                   */
/* -------------------------------------------------------------------------- */

export type ThemeSelectProps = WithSystem & {
  labels?: Partial<ThemeLabels>
  className?: string
  size?: "sm" | "default"
}

/** Auswahlfeld mit Hell, Dunkel und System. */
export function ThemeSelect({
  withSystem = true,
  labels: labelsProp,
  className,
  size,
}: ThemeSelectProps) {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const labels = useMessages("themeToggle", labelsProp)
  const selected = withSystem ? theme : resolvedTheme
  const items = themesFor(withSystem).map((value) => ({ value, label: labels[value] }))

  return (
    <Select
      items={items}
      value={selected}
      onValueChange={(value) => {
        if (value) setTheme(value as Theme)
      }}
    >
      <SelectTrigger size={size} aria-label={labels.theme} className={cn("min-w-36", className)}>
        <ThemeIcon theme={selected} className="text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            <ThemeIcon theme={item.value} />
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/* -------------------------------------------------------------------------- */
/*                                  Dropdown                                  */
/* -------------------------------------------------------------------------- */

export type ThemeDropdownProps = Omit<ComponentProps<typeof Button>, "children"> &
  WithSystem & {
    labels?: Partial<ThemeLabels>
    align?: "start" | "center" | "end"
  }

/** Symbolknopf mit Menü: zeigt das aktuelle Design, im Menü die Einstellungen. */
export function ThemeDropdown({
  withSystem = true,
  labels: labelsProp,
  align = "end",
  variant = "outline",
  size = "icon",
  ...props
}: ThemeDropdownProps) {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const labels = useMessages("themeToggle", labelsProp)
  const selected = withSystem ? theme : resolvedTheme

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={variant}
            size={size}
            aria-label={`${labels.theme}: ${labels[selected]}`}
            {...props}
          />
        }
      >
        <ThemeIcon theme={resolvedTheme} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-36">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{labels.theme}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={selected}
            onValueChange={(value) => setTheme(value as Theme)}
          >
            {themesFor(withSystem).map((value) => (
              <DropdownMenuRadioItem key={value} value={value}>
                <ThemeIcon theme={value} />
                {labels[value]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
