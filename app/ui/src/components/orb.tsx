// Der Orb aus dem Voice-Modus von harnessey (ui/src/components/agent-orb.tsx), hier mit den Zuständen des Relays und einem
// Pegelring aus Strichen. Er zeigt nur, was wirklich gemessen wird: den Spitzenpegel.
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type OrbState = "offline" | "idle" | "starting" | "waiting" | "live";

const TONE: Record<OrbState, string> = {
  offline: "text-muted-foreground", idle: "text-primary", starting: "text-primary", waiting: "text-amber-400", live: "text-primary",
};
// Tempo, Grundverformung und Drehung je Zustand
const MOTION: Record<OrbState, { speed: number; wobble: number; spin: number }> = {
  offline: { speed: 0, wobble: 0.01, spin: 0 }, idle: { speed: 0.5, wobble: 0.025, spin: 0.08 }, starting: { speed: 2.2, wobble: 0.06, spin: 1.4 },
  waiting: { speed: 0.9, wobble: 0.03, spin: 0.05 }, live: { speed: 1.8, wobble: 0.045, spin: 0.25 },
};
const TICKS = 60;
// die App läuft oft lange nebenher: 30 Bilder je Sekunde reichen und schonen den Rechner
const FRAME = 1000 / 30;

/** Farbe kommt per CSS (currentColor), `level` (0…1) lässt ihn ausschlagen und füllt den Ring. */
export function Orb({ state, level }: { state: OrbState; level: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ state, level });
  live.current = { state, level };

  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext("2d")!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0, last = performance.now(), phase = 0, turn = 0, amp = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < FRAME - 1) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = live.current.state, m = MOTION[s];
      phase += dt * m.speed * (calm ? 0.2 : 1);
      turn += dt * m.spin * (calm ? 0.2 : 1);
      amp += (live.current.level - amp) * Math.min(1, dt * 14);
      const dpr = devicePixelRatio || 1, size = canvas.clientWidth;
      if (canvas.width !== Math.round(size * dpr)) canvas.width = canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const color = getComputedStyle(canvas).color, c = size / 2;
      // lauter Ton drückt die Kugel höchstens bis kurz vor den Pegelring
      const base = size * 0.3 * (1 + 0.025 * Math.sin(phase * 2) + amp * 0.1);

      const glow = ctx.createRadialGradient(c, c, 0, c, c, base * 1.15);
      glow.addColorStop(0, color); glow.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.14 + amp * 0.2; ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(c, c, base * 1.15, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = color; ctx.lineWidth = 1.1;
      for (let ring = 0; ring < 5; ring++) {
        ctx.globalAlpha = 0.9 - ring * 0.15;
        ctx.beginPath();
        for (let i = 0; i <= 120; i++) {
          const a = (i / 120) * Math.PI * 2;
          const d = (m.wobble + amp * 0.08) * (Math.sin(a * 3 + phase * 2 + ring * 1.3) * 0.6 + Math.sin(a * 5 - phase * 1.6 + ring * 2.1) * 0.4);
          const r = base * (1 - ring * 0.07) * (1 + d), x = c + r * Math.cos(a + turn * (ring % 2 ? -1 : 1)), y = c + r * Math.sin(a + turn * (ring % 2 ? -1 : 1));
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      }

      // Pegelring: füllt sich von unten nach beiden Seiten
      const lit = Math.round((amp * TICKS) / 2);
      ctx.lineWidth = 1.5;
      for (let i = 0; i < TICKS; i++) {
        const fromBottom = Math.min(i, TICKS - 1 - i), on = fromBottom < lit;
        const a = Math.PI / 2 + ((i + 0.5) / TICKS) * Math.PI * 2;
        const outer = size * 0.49, inner = outer - size * (on ? 0.05 : 0.025);
        ctx.globalAlpha = on ? 0.95 : 0.22;
        ctx.beginPath(); ctx.moveTo(c + inner * Math.cos(a), c + inner * Math.sin(a)); ctx.lineTo(c + outer * Math.cos(a), c + outer * Math.sin(a)); ctx.stroke();
      }
      // zwei gegenläufige Bögen; beim Starten und Warten läuft ein heller Bogen um
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.35;
      for (const [from, length] of [[turn * 0.8, 1.1], [Math.PI - turn * 0.8, 0.7]] as const) {
        ctx.beginPath(); ctx.arc(c, c, size * 0.41, from, from + length); ctx.stroke();
      }
      if (s === "starting" || s === "waiting") {
        ctx.globalAlpha = 0.85; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(c, c, size * 0.41, phase * 1.7, phase * 1.7 + 0.9); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={ref} aria-hidden className={cn("aspect-square w-full transition-colors duration-500", TONE[state])} />;
}
