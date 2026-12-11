// Die Orb-Ansicht der App als Demo: derselbe Orb, dieselben Messwerte-Felder. Die Werte sind simuliert.
import { PlayIcon, StopIcon } from "@phosphor-icons/react"
import { useEffect, useState } from "react"

import { Orb } from "@/components/orb"
import { cn } from "@/lib/utils"

export type HudLabels = {
  level: string
  buffer: string
  loss: string
  bitrate: string
  idle: string
  live: string
  start: string
  stop: string
  demo: string
}

/** Pegel 0…1 aus ein paar Sinuswellen und etwas Rauschen: wirkt wie Musik, ist aber reine Rechnung */
function simulatedLevel(t: number) {
  const beat = Math.pow(Math.max(0, Math.sin(t * 7.3)), 2) * 0.25
  const swell = 0.5 + 0.18 * Math.sin(t * 0.9) + 0.1 * Math.sin(t * 2.1)
  return Math.max(0, Math.min(1, swell + beat + (Math.random() - 0.5) * 0.12))
}

function Readout({ label, value, right }: { label: string; value: string; right?: boolean }) {
  return (
    <div className={cn("space-y-0.5", right && "text-right")}>
      <p className="text-[9px] tracking-[0.2em] text-muted-foreground uppercase">{label}</p>
      <p className="text-xs whitespace-nowrap tabular-nums sm:text-sm">{value}</p>
    </div>
  )
}

const Corners = () => (
  <div aria-hidden className="pointer-events-none absolute inset-0">
    {[
      "top-0 left-0 border-t border-l",
      "top-0 right-0 border-t border-r",
      "bottom-0 left-0 border-b border-l",
      "right-0 bottom-0 border-r border-b",
    ].map((c) => (
      <span key={c} className={cn("absolute size-3 border-primary/70", c)} />
    ))}
  </div>
)

export function HeroHud({ labels }: { labels: HudLabels }) {
  const [running, setRunning] = useState(false)
  const [level, setLevel] = useState(0)

  // Nach einem Moment startet die Demo von selbst, damit der Orb gleich lebt
  useEffect(() => {
    const timer = setTimeout(() => setRunning(true), 1400)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!running) return setLevel(0)
    const start = performance.now()
    const timer = setInterval(() => setLevel(simulatedLevel((performance.now() - start) / 1000)), 90)
    return () => clearInterval(timer)
  }, [running])

  const db = running ? Math.round(-48 + level * 48) : null
  return (
    <figure className="hud mx-auto w-full max-w-xl font-mono">
      <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-2 border border-primary/20 bg-card/40 px-4 py-10 sm:px-8 sm:py-14">
        <Corners />
        <div className="space-y-6 sm:space-y-8">
          <Readout label={labels.level} value={db === null ? "–" : `${db} dB`} />
          <Readout label={labels.buffer} value={running ? "120 ms" : "–"} />
        </div>
        <button
          type="button"
          aria-pressed={running}
          aria-label={running ? labels.stop : labels.start}
          title={running ? labels.stop : labels.start}
          onClick={() => setRunning((r) => !r)}
          className="group relative size-[150px] cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-[220px]"
        >
          <Orb state={running ? "live" : "idle"} level={level} />
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            <span
              className={cn(
                "flex size-9 items-center justify-center rounded-full border border-primary/60 bg-background/70 text-foreground transition-opacity",
                running && "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
              )}
            >
              {running ? <StopIcon weight="fill" className="size-3.5" /> : <PlayIcon weight="fill" className="size-4" />}
            </span>
            <span className="text-[10px] tracking-[0.25em] text-foreground uppercase [text-shadow:0_0_6px_var(--background),0_0_3px_var(--background)]">
              {running ? labels.live : labels.idle}
            </span>
          </span>
        </button>
        <div className="space-y-6 sm:space-y-8">
          <Readout label={labels.loss} value={running ? "0 · 0" : "–"} right />
          <Readout label={labels.bitrate} value="192k" right />
        </div>
      </div>
      <figcaption className="mt-2 text-right text-[10px] tracking-[0.15em] text-muted-foreground uppercase">{labels.demo}</figcaption>
    </figure>
  )
}
