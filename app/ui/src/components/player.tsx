import { AudioLines, Headphones, HeadphoneOff, Play, RefreshCw, Square, Volume1, Volume2, VolumeX } from "lucide-react";
import { muteInfo, QualityMenu, SourceSelect, useVolume, type PlaybackProps } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { t } from "@/i18n";
import { loudness } from "@/lib/level";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

const SEGMENTS = 32;
// die beiden Knöpfe neben „Start“: Symbol mit kurzer Beschriftung darunter
const side = "mt-1.5 h-[52px] w-24 flex-col gap-1 py-1.5 font-mono text-[11px] font-normal text-muted-foreground";

function Level({ value }: { value: number }) {
  const share = loudness(value);
  const lit = Math.round(share * SEGMENTS);
  return (
    <div id="level" role="meter" aria-label={t("player.level")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="flex h-6 w-full gap-[3px]">
      {Array.from({ length: SEGMENTS }, (_, i) => <span key={i} data-on={i < lit || undefined} className="flex-1 rounded-[1px] bg-muted data-on:bg-primary" />)}
    </div>
  );
}

/** Alles zum Abspielen in einer Karte: Quelle, Pegel, Start/Stopp, „hier stumm“, Qualität und Lautstärke. */
export function Player({ state, apps, onReload, onSelect, onToggle, onMute, onAudio }: PlaybackProps) {
  const { settings, streaming, link, level } = state;
  const bot = link.bot;
  const selected = settings.selection;

  const { single, muted, title } = muteInfo(settings);
  const { percent, slider } = useVolume(state, onAudio);
  const VolumeIcon = percent === 0 ? VolumeX : percent < 60 ? Volume1 : Volume2;

  return (
    <div id="player" className="rounded-md border bg-muted/30 p-3">
      <div className="flex gap-2">
        <SourceSelect selected={selected} apps={apps} onSelect={onSelect} />
        <Tip label={t("source.noApps")}><Button id="refresh" variant="outline" size="icon" aria-label={t("player.reload")} onClick={onReload}><RefreshCw /></Button></Tip>
      </div>

      <div className="mt-3"><Level value={streaming ? level : 0} /></div>
      <div className="mt-3 flex items-start justify-between">
        <Tip label={title}><span>
          <Button id="mute" variant="ghost" className={cn(side, muted && "bg-accent text-accent-foreground")} aria-pressed={muted} disabled={!single} onClick={() => onMute(!settings.muteLocal)}>
            {muted ? <HeadphoneOff /> : <Headphones />}{t("mute.label")}
          </Button>
        </span></Tip>
        <div className="flex flex-col items-center">
          <button type="button" id="toggle" aria-label={streaming ? t("player.stop") : t("player.start")} disabled={!streaming && !selected} onClick={onToggle}
            className={cn("relative flex size-16 cursor-pointer items-center justify-center rounded-full border border-primary transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40",
              streaming ? "text-primary hover:bg-accent" : "bg-primary text-primary-foreground hover:bg-primary/80 disabled:hover:bg-primary")}>
            {streaming && <span aria-hidden="true" className="absolute -inset-1.5 animate-pulse rounded-full border border-primary/40" />}
            {streaming ? <Square className="size-5 fill-current" /> : <Play className="size-6 translate-x-0.5 fill-current" />}
          </button>
          <p id="toggle-text" className="mt-2 font-mono text-[11px] tracking-[0.12em] uppercase">{streaming ? (bot.streaming ? t("player.running") : t("player.starting")) : t("player.start")}</p>
        </div>
        <QualityMenu bitrate={settings.bitrate} onChange={(bitrate) => void onAudio(percent / 100, bitrate)}
          trigger={<Tip label={t("quality.title")}><Button id="quality" variant="ghost" className={side} aria-label={t("quality.aria", { kbps: settings.bitrate })}><AudioLines />{settings.bitrate} kbit/s</Button></Tip>} />
      </div>

      <Tip label={t("volume.inChannel")}><div className="mt-2 flex items-center gap-2.5">
        <VolumeIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Slider {...slider} />
        <output id="volume-out" className="w-11 shrink-0 text-right font-mono text-[11px]">{percent} %</output>
      </div></Tip>
    </div>
  );
}
