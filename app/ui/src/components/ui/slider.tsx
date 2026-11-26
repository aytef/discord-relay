import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { cn } from "@/lib/utils"

/** Ein Regler mit genau einem Griff. */
function Slider({ className, label, ...props }: SliderPrimitive.Root.Props<number> & { label: string }) {
  return (
    <SliderPrimitive.Root data-slot="slider" thumbAlignment="edge" className={cn("w-full", className)} {...props}>
      <SliderPrimitive.Control className="flex h-5 w-full cursor-pointer touch-none items-center">
        <SliderPrimitive.Track className="relative h-1 w-full rounded-full bg-muted">
          <SliderPrimitive.Indicator className="rounded-full bg-primary" />
          <SliderPrimitive.Thumb getAriaLabel={() => label} className="size-3.5 rounded-full border border-primary bg-background has-focus-visible:ring-3 has-focus-visible:ring-ring/50" />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
