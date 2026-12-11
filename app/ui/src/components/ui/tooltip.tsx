import * as React from "react"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { cn } from "@/lib/utils"

function TooltipProvider({ delay = 350, ...props }: TooltipPrimitive.Provider.Props) {
  return <TooltipPrimitive.Provider data-slot="tooltip-provider" delay={delay} {...props} />
}

function Tooltip({ ...props }: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  side = "bottom",
  sideOffset = 6,
  align = "center",
  alignOffset = 0,
  children,
  ...props
}: TooltipPrimitive.Popup.Props &
  Pick<TooltipPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset} className="isolate z-50">
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "z-50 max-w-64 origin-(--transform-origin) rounded-sm bg-foreground px-2 py-1 text-[11px] leading-snug text-balance text-background shadow-md select-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className
          )}
          {...props}
        >
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

/**
 * Hinweistext zu einem einzelnen Element: `<Tip label="…"><button/></Tip>`. Ersetzt das `title`-Attribut des Browsers.
 * Gibt alles weiter, was ihm ein äußerer Auslöser mitgibt (z. B. ein Menü, das `Tip` als sein Element benutzt), damit beide am selben Knopf hängen.
 */
function Tip({ label, children, side, align, ...trigger }: { label: React.ReactNode; children: React.ReactElement; side?: "top" | "bottom" | "left" | "right"; align?: "start" | "center" | "end" } & Omit<TooltipPrimitive.Trigger.Props, "render" | "children">) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} {...trigger} />
      <TooltipContent side={side} align={align}>{label}</TooltipContent>
    </Tooltip>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, Tip }
