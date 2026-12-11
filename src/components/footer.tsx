import * as React from "react"

import { cn } from "@/lib/utils"

export type FooterLink = { label: string; href: string }

export type FooterColumn = { title: string; links: FooterLink[] }

export type FooterProps = Omit<React.ComponentProps<"footer">, "children"> & {
  /** Logo oder Name */
  brand?: React.ReactNode
  /** Kurzer Satz unter dem Logo */
  description?: React.ReactNode
  /** Linkspalten; ohne Spalten eine schlanke Zeile */
  columns?: FooterColumn[]
  /** Links in der Fußzeile, etwa Impressum und Datenschutz */
  legal?: FooterLink[]
  /** Unten links, etwa "© 2026 Firma" */
  copyright?: React.ReactNode
  /** Zusatz rechts oben (Newsletter, Sprachwahl, Social Links …) */
  aside?: React.ReactNode
}

const linkClass =
  "text-sm text-muted-foreground outline-none transition-colors duration-(--motion-fade) hover:text-foreground focus-visible:text-foreground focus-visible:underline"

/**
 * Fuß einer Seite. Mit `columns` ein Raster aus Logo und Linkspalten,
 * ohne eine einzelne Zeile mit Logo, Links und Copyright.
 */
export function Footer({
  brand,
  description,
  columns,
  legal,
  copyright,
  aside,
  className,
  ...props
}: FooterProps) {
  if (!columns?.length) {
    return (
      <footer data-slot="footer" className={cn("w-full border-t", className)} {...props}>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6 sm:flex-row sm:items-center sm:px-6">
          {brand && <div className="font-semibold tracking-tight">{brand}</div>}
          {legal && legal.length > 0 && (
            <nav className="flex flex-wrap gap-x-5 gap-y-2 sm:mx-auto">
              {legal.map((link) => (
                <a key={link.href} href={link.href} className={linkClass}>
                  {link.label}
                </a>
              ))}
            </nav>
          )}
          {copyright && (
            <p className="font-mono text-xs text-muted-foreground sm:ml-auto">{copyright}</p>
          )}
        </div>
      </footer>
    )
  }

  return (
    <footer data-slot="footer" className={cn("w-full border-t", className)} {...props}>
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,18rem)_1fr]">
        <div className="flex flex-col gap-3">
          {brand && <div className="font-semibold tracking-tight">{brand}</div>}
          {description && <p className="max-w-xs text-sm text-muted-foreground">{description}</p>}
          {aside}
        </div>
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:grid-cols-4">
          {columns.map((column) => (
            <nav key={column.title} aria-label={column.title} className="flex flex-col gap-3">
              <span className="font-mono text-[0.6875rem] tracking-label text-foreground uppercase">
                {column.title}
              </span>
              <ul className="flex flex-col gap-2">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <a href={link.href} className={linkClass}>
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
      {(copyright || legal?.length) && (
        <div className="border-t">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            {copyright && <p className="font-mono text-xs text-muted-foreground">{copyright}</p>}
            {legal && legal.length > 0 && (
              <nav className="flex flex-wrap gap-x-5 gap-y-2">
                {legal.map((link) => (
                  <a key={link.href} href={link.href} className={cn(linkClass, "text-xs")}>
                    {link.label}
                  </a>
                ))}
              </nav>
            )}
          </div>
        </div>
      )}
    </footer>
  )
}
