import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import * as React from "react"

import { cn } from "@/lib/utils"

/* -------------------------------------------------------------------------- */
/*                                    Card                                    */
/* -------------------------------------------------------------------------- */

const cardVariants = cva(
  "group/card relative flex flex-col gap-(--card-gap) overflow-hidden rounded-none py-(--card-gap) text-sm text-card-foreground [--card-gap:--spacing(6)] [--card-px:--spacing(6)] has-[>[data-slot=card-media]:first-child]:pt-0",
  {
    variants: {
      variant: {
        /** Fläche mit Rahmen, der Standard */
        default: "border bg-card",
        /** Nur Rahmen, Hintergrund der Seite */
        outline: "border bg-background",
        /** Fläche ohne Rahmen */
        muted: "bg-muted",
        /** Gestrichelter Rahmen, für Platzhalter und leere Zustände */
        dashed: "border border-dashed bg-transparent",
        /** Rahmen mit Akzentkante oben */
        accent: "border border-t-2 border-t-primary bg-card",
        /** Ohne Fläche und Rahmen, nur Abstände */
        ghost: "bg-transparent",
      },
      size: {
        sm: "[--card-gap:--spacing(4)] [--card-px:--spacing(4)]",
        default: "",
      },
      interactive: {
        /** Hover- und Fokuszustand, etwa wenn die ganze Karte ein Link ist */
        true: "cursor-pointer transition-colors duration-(--motion-fade) outline-none hover:border-foreground/30 hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50",
        false: "",
      },
    },
    defaultVariants: { variant: "default", size: "default", interactive: false },
  },
)

export type CardProps = useRender.ComponentProps<"div"> &
  VariantProps<typeof cardVariants> & {
    /** Zwei Ebenen unter der Karte andeuten, etwa für Stapel oder Sammlungen */
    stacked?: boolean
  }

/**
 * Fläche für zusammengehörige Inhalte. Teile: Header (mit Title, Description, Action),
 * Media, Content, Footer. `render={<a href="…" />}` macht die ganze Karte zum Link.
 */
function Card({
  className,
  variant = "default",
  size = "default",
  interactive = false,
  stacked = false,
  render,
  ...props
}: CardProps) {
  const card = useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(cardVariants({ variant, size, interactive }), stacked && "z-10", className),
      },
      props,
    ),
    render,
    state: { slot: "card", variant, size },
  })
  if (!stacked) return card
  return (
    <div data-slot="card-stack" className="relative isolate pb-3">
      {card}
      <div aria-hidden className="absolute inset-x-2 bottom-1.5 h-3 border border-t-0 bg-card" />
      <div
        aria-hidden
        className="absolute inset-x-4 bottom-0 -z-10 h-3 border border-t-0 bg-muted"
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*                                    Teile                                   */
/* -------------------------------------------------------------------------- */

function CardHeader({
  className,
  bordered = false,
  ...props
}: React.ComponentProps<"div"> & {
  /** Linie unter dem Kopf; bei Karten mit Abschnitten */
  bordered?: boolean
}) {
  return (
    <div
      data-slot="card-header"
      data-bordered={bordered || undefined}
      className={cn(
        "grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-(--card-px) has-data-[slot=card-action]:grid-cols-[1fr_auto]",
        "data-bordered:border-b data-bordered:pb-(--card-gap)",
        className,
      )}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("leading-snug font-semibold tracking-tight", className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

/** Rechts im Kopf: Menü, Badge oder Knopf */
function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn("col-start-2 row-span-2 row-start-1 self-start justify-self-end", className)}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("px-(--card-px)", className)} {...props} />
}

function CardFooter({
  className,
  bordered = false,
  ...props
}: React.ComponentProps<"div"> & {
  /** Linie über dem Fuß, mit eigener Fläche */
  bordered?: boolean
}) {
  return (
    <div
      data-slot="card-footer"
      data-bordered={bordered || undefined}
      className={cn(
        "flex items-center gap-2 px-(--card-px)",
        "data-bordered:-mb-(--card-gap) data-bordered:border-t data-bordered:bg-muted/50 data-bordered:py-(--card-gap)",
        className,
      )}
      {...props}
    />
  )
}

const cardMediaVariants = cva("relative overflow-hidden", {
  variants: {
    variant: {
      /** Randlos über die ganze Breite; als erstes Kind oben bündig */
      full: "",
      /** Mit Innenabstand der Karte */
      inset: "mx-(--card-px) border",
    },
    fade: {
      /** Verlauf zur Kartenfläche, damit Text auf dem Bild lesbar bleibt */
      none: "",
      bottom:
        "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-1/2 after:bg-linear-to-t after:from-card after:to-transparent",
      both: "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-10 before:h-1/3 before:bg-linear-to-b before:from-card before:to-transparent after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-1/2 after:bg-linear-to-t after:from-card after:to-transparent",
    },
    zoom: {
      /** Bild vergrößert sich, wenn die Karte überfahren wird */
      true: "[&_img]:transition-transform [&_img]:duration-(--motion-slide) [&_img]:ease-(--motion-ease) group-hover/card:[&_img]:scale-105",
      false: "",
    },
  },
  defaultVariants: { variant: "full", fade: "none", zoom: false },
})

/** Bild oder Video der Karte; Kinder füllen die Fläche (img, video, picture) */
function CardMedia({
  className,
  variant,
  fade,
  zoom,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof cardMediaVariants>) {
  return (
    <div
      data-slot="card-media"
      className={cn(
        cardMediaVariants({ variant, fade, zoom }),
        "[&>img]:size-full [&>img]:object-cover [&>video]:size-full [&>video]:object-cover",
        className,
      )}
      {...props}
    />
  )
}

export {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMedia,
  CardTitle,
  cardMediaVariants,
  cardVariants,
}
