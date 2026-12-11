import { Headphones, HeadphoneOff, LogOut, Play, RefreshCw, Square } from "lucide-react";
import { muteInfo, QualityMenu, SourceSelect, useVolume, type PlaybackProps } from "@/components/controls";
import { Orb, type OrbState } from "@/components/orb";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { t } from "@/i18n";
import { decibel, loudness } from "@/lib/level";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

const tool = "shrink-0 rounded-sm border-primary/30 bg-background/60 text-muted-foreground hover:text-foreground";

function orbState({ streaming, link, captureNote }: PlaybackProps["state"]): OrbState {
  if (link.state === "offline" && !streaming) return "offline";
  if (!streaming) return "idle";
  if (captureNote) return "waiting"; // z. B. das gewählte Programm läuft gerade nicht
  return link.state === "online" && link.bot.streaming ? "live" : "starting";
}

/** Ein Messwert wie in einer Anzeigetafel: kleine Beschriftung, darunter der Wert. */
function Readout({ id, label, value, right }: { id: string; label: string; value: string; right?: boolean }) {
  return (
    <div id={id} className={cn("space-y-0.5", right && "text-right")}>
      <p className="text-[9px] tracking-[0.2em] text-muted-foreground uppercase">{label}</p>
      <p className="text-xs whitespace-nowrap text-foreground tabular-nums">{value}</p>
    </div>
  );
}

/** Ecken wie in einem Fadenkreuz. */
const Corners = () => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0">
    {["top-0 left-0 border-t border-l", "top-0 right-0 border-t border-r", "bottom-0 left-0 border-b border-l", "right-0 bottom-0 border-r border-b"].map((c) => <span key={c} className={cn("absolute size-3 border-primary/70", c)} />)}
  </div>
);

type Props = PlaybackProps & { onLeave: () => void };

/** Zweite Ansicht: der Orb ist der Start-Knopf, darum Messwerte, darunter eine schmale Bedienleiste. */
export function OrbView({ state, apps, onReload, onSelect, onToggle, onMute, onAudio, onLeave }: Props) {
  const { settings, streaming, link, level } = state;
  const bot = link.bot;
  const { single, muted, title } = muteInfo(settings);
  const { percent, slider } = useVolume(state, onAudio);

  const orb = orbState(state);
  const label = t(`orb.${orb}`);
  const playing = streaming && link.state === "online" && bot.streaming;
  // Messwerte nur, solange wirklich gespielt wird
  const measured = (text: string) => (playing ? text : "–");
  const db = streaming ? decibel(level) : null;

  return (
    <div id="orb-view" className="hud flex h-full flex-col gap-2 p-3 font-mono">
      <div className="flex gap-2">
        <SourceSelect selected={settings.selection} apps={apps} onSelect={onSelect} className="rounded-sm border-primary/30 bg-background/60" />
        <Tip label={t("source.noApps")}><Button id="refresh" variant="outline" size="icon" className={tool} aria-label={t("player.reload")} onClick={onReload}><RefreshCw /></Button></Tip>
      </div>

      <div className="relative grid min-h-0 flex-1 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3">
        <Corners />
        <div className="space-y-5">
          <Readout id="read-level" label={t("orb.level")} value={db === null ? "–" : `${db.toFixed(0)} dB`} />
          <Readout id="read-buffer" label={t("orb.buffer")} value={measured(`${bot.buffered * 20} ms`)} />
        </div>

        <Tip label={streaming ? t("orb.stopTitle") : t("orb.startTitle")}><button type="button" id="toggle" aria-label={streaming ? t("player.stop") : t("player.start")} disabled={!streaming && !settings.selection} onClick={onToggle}
     className="group relative size-[168px] cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed">
          <Orb state={orb} level={streaming ? loudness(level) : 0} />
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            {/* das Symbol sagt, was ein Klick tut; beim Senden erst beim Darüberfahren, damit der Orb frei bleibt */}
            <span className={cn("flex size-9 items-center justify-center rounded-full border border-primary/60 bg-background/70 text-foreground transition-opacity", streaming && "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100", !streaming && !settings.selection && "opacity-40")}>
              {streaming ? <Square className="size-3.5 fill-current" /> : <Play className="size-4 translate-x-px fill-current" />}
            </span>
            <span id="toggle-text" className="text-[10px] tracking-[0.25em] text-foreground uppercase [text-shadow:0_0_6px_var(--background),0_0_3px_var(--background)]">{label}</span>
          </span>
        </button></Tip>

        <div className="space-y-5">
          <Readout id="read-loss" label={t("orb.loss")} value={measured(`${bot.underruns} · ${bot.dropped}`)} right />
          <QualityMenu bitrate={settings.bitrate} onChange={(bitrate) => void onAudio(percent / 100, bitrate)}
            trigger={<Tip label={t("quality.change")}><button type="button" id="quality" aria-label={t("quality.aria", { kbps: settings.bitrate })} className="ml-auto block cursor-pointer rounded-sm text-right outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">
              <span className="block text-[9px] tracking-[0.2em] text-muted-foreground uppercase">{t("orb.bitrate")}</span>
              <span className="block text-xs whitespace-nowrap tabular-nums">{settings.bitrate}k</span>
            </button></Tip>} />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Tip label={title}><span>
          <Button id="mute" variant="outline" size="icon" className={cn(tool, muted && "border-primary bg-accent text-primary dark:border-primary dark:bg-accent dark:hover:bg-accent")} aria-label={t("mute.label")} aria-pressed={muted} disabled={!single} onClick={() => onMute(!settings.muteLocal)}>
            {muted ? <HeadphoneOff /> : <Headphones />}
          </Button>
        </span></Tip>
        <Tip label={t("volume.inChannel")}><div className="flex min-w-0 flex-1 items-center gap-2 rounded-sm border border-primary/30 bg-background/60 px-2.5 py-1.5">
          <span className="text-[9px] tracking-[0.2em] text-muted-foreground uppercase">{t("volume.short")}</span>
          <Slider {...slider} />
          <output id="volume-out" className="w-10 shrink-0 text-right text-[11px] tabular-nums">{percent} %</output>
        </div></Tip>
        <Tip label={t("orb.leave")}><Button id="leave" variant="outline" size="icon" className={tool} aria-label={t("orb.leave")} disabled={!bot.channel} onClick={onLeave}><LogOut /></Button></Tip>
      </div>
    </div>
  );
}
