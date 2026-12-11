import { CaretDownIcon, ListIcon } from "@phosphor-icons/react"
import * as React from "react"

import { cn } from "@/lib/utils"
import { useMessages, type Messages } from "@/lib/locale"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"

export type NavbarLabels = Messages["navbar"]

export type NavbarLink = {
  label: string
  href: string
  /** Aktuelle Seite; setzt aria-current */
  active?: boolean
  /** Zweite Zeile im Untermenü */
  description?: string
}

export type NavbarGroup = {
  label: string
  items: NavbarLink[]
}

export type NavbarItem = NavbarLink | NavbarGroup

const isGroup = (item: NavbarItem): item is NavbarGroup => "items" in item

export type NavbarProps = Omit<React.ComponentProps<"header">, "children"> & {
  /** Logo oder Name, links */
  brand: React.ReactNode
  brandHref?: string
  /** Links und Gruppen (Gruppen werden zum Untermenü) */
  items: NavbarItem[]
  /** Rechts: Knöpfe, Theme-Umschalter, Konto … (auf Mobil im Menü unten) */
  actions?: React.ReactNode
  /** Links mittig statt neben dem Logo */
  centered?: boolean
  /** Am oberen Rand kleben */
  sticky?: boolean
  /**
   * Ohne Hintergrund, solange oben; sobald gescrollt wird, kommen Hintergrund, Unschärfe und
   * Linie dazu. Der Inhalt beginnt dann hinter der Leiste, etwa unter einem Hero.
   */
  transparent?: boolean
  /** Menü auf kleinen Bildschirmen: `sheet` als Seitenfläche, `full` über die volle Breite */
  menu?: "sheet" | "full"
  /** Logo statt des Wortes „Menü“ im Kopf des Menüs zeigen */
  menuBrand?: boolean
  labels?: Partial<NavbarLabels>
}

const linkClass =
  "inline-flex h-8 items-center gap-1 px-2.5 text-sm text-muted-foreground outline-none transition-colors duration-(--motion-fade) hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-[current=page]:text-foreground aria-[current=page]:underline aria-[current=page]:decoration-primary aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-[0.6rem]"

/**
 * Kopfzeile einer Seite: Logo, Navigation, Aktionen. Ab `md` nebeneinander,
 * darunter ein Menüknopf mit Sheet.
 */
export function Navbar({
  brand,
  brandHref = "/",
  items,
  actions,
  centered = false,
  sticky = false,
  transparent = false,
  menu = "sheet",
  menuBrand = false,
  labels,
  className,
  ...props
}: NavbarProps) {
  const t = useMessages("navbar", labels)
  const [scrolled, setScrolled] = React.useState(false)
  const sentinel = React.useRef<HTMLSpanElement>(null)

  // Gescrollt, sobald der 1-px-Marker über der Leiste den Rand des scrollenden Elements
  // (Fenster oder Kasten) nach oben verlassen hat
  React.useEffect(() => {
    const node = sentinel.current
    if (!transparent || !node) return
    let parent: HTMLElement | null = node.parentElement
    while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) {
      parent = parent.parentElement
    }
    const target: HTMLElement | Window = parent ?? window
    const update = () => {
      const top = parent ? parent.getBoundingClientRect().top : 0
      setScrolled(node.getBoundingClientRect().top < top - 0.5)
    }
    update()
    target.addEventListener("scroll", update, { passive: true })
    return () => target.removeEventListener("scroll", update)
  }, [transparent])

  const solid = !transparent || scrolled
  return (
    <>
      {transparent && <span ref={sentinel} aria-hidden className="block h-px w-full" />}
      <header
        data-slot="navbar"
        data-scrolled={transparent ? scrolled : undefined}
        className={cn(
          "z-40 w-full border-b transition-[background-color,border-color,backdrop-filter] duration-(--motion-fade)",
          solid
            ? "bg-background/90 supports-backdrop-filter:backdrop-blur-sm"
            : "border-transparent bg-transparent",
          (sticky || transparent) && "sticky top-0",
          transparent && "-mt-px -mb-14",
          className,
        )}
        {...props}
      >
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
          <a
            href={brandHref}
            className="flex shrink-0 items-center gap-2 font-semibold tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {brand}
          </a>

          <nav
            aria-label={t.navigation}
            className={cn("hidden items-center gap-0.5 md:flex", centered && "mx-auto")}
          >
            {items.map((item) =>
              isGroup(item) ? (
                <DropdownMenu key={item.label}>
                  <DropdownMenuTrigger
                    className={cn(
                      linkClass,
                      "aria-expanded:bg-muted aria-expanded:text-foreground",
                    )}
                  >
                    {item.label}
                    <CaretDownIcon className="size-3.5" aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-56">
                    {item.items.map((link) => (
                      <DropdownMenuItem
                        key={link.href}
                        render={
                          <a href={link.href} aria-current={link.active ? "page" : undefined} />
                        }
                        className="flex-col items-start gap-0.5"
                      >
                        <span>{link.label}</span>
                        {link.description && (
                          <span className="text-xs text-muted-foreground">{link.description}</span>
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <a
                  key={item.href}
                  href={item.href}
                  aria-current={item.active ? "page" : undefined}
                  className={linkClass}
                >
                  {item.label}
                </a>
              ),
            )}
          </nav>

          <div className={cn("ml-auto hidden items-center gap-2 md:flex", centered && "ml-0")}>
            {actions}
          </div>

          <Sheet>
            <SheetTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto md:hidden"
                  aria-label={t.openMenu}
                />
              }
            >
              <ListIcon />
            </SheetTrigger>
            <SheetContent
              side="right"
              className={cn(
                "gap-0",
                menu === "full" &&
                  "data-[side=right]:w-full data-[side=right]:max-w-none data-[side=right]:border-l-0 data-[side=right]:sm:max-w-none",
              )}
            >
              <SheetHeader className="h-14 justify-center border-b py-0">
                {menuBrand ? (
                  <>
                    <SheetTitle className="sr-only">{t.menu}</SheetTitle>
                    <a
                      href={brandHref}
                      className="flex w-fit items-center gap-2 font-semibold tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      {brand}
                    </a>
                  </>
                ) : (
                  <SheetTitle>{t.menu}</SheetTitle>
                )}
              </SheetHeader>
              <nav aria-label={t.navigation} className="flex flex-1 flex-col overflow-y-auto py-2">
                {items.map((item) =>
                  isGroup(item) ? (
                    <div key={item.label} className="flex flex-col py-2">
                      <span className="px-4 pb-1 font-mono text-[0.6875rem] tracking-label text-muted-foreground uppercase">
                        {item.label}
                      </span>
                      {item.items.map((link) => (
                        <MobileLink key={link.href} link={link} />
                      ))}
                    </div>
                  ) : (
                    <MobileLink key={item.href} link={item} />
                  ),
                )}
              </nav>
              {actions && (
                <div className="flex flex-wrap items-center gap-2 border-t p-4">{actions}</div>
              )}
            </SheetContent>
          </Sheet>
        </div>
      </header>
    </>
  )
}

function MobileLink({ link }: { link: NavbarLink }) {
  return (
    <SheetClose
      render={
        <a
          href={link.href}
          aria-current={link.active ? "page" : undefined}
          className="flex h-10 items-center border-l-2 border-transparent px-4 text-sm outline-none hover:bg-muted focus-visible:bg-muted aria-[current=page]:border-primary aria-[current=page]:font-medium"
        />
      }
    >
      {link.label}
    </SheetClose>
  )
}
