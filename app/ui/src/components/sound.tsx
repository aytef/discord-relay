import { useRef, useState } from "react";
import { Section } from "@/components/section";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";

const QUALITY = [
  { value: "64", label: "64 kbit/s · sparsam" },
  { value: "96", label: "96 kbit/s" },
  { value: "128", label: "128 kbit/s · standard" },
  { value: "192", label: "192 kbit/s" },
];

export function Sound({ volume, bitrate, onChange }: { volume: number; bitrate: number; onChange: (volume: number, bitrate: number) => Promise<unknown> }) {
  // während des Ziehens gilt der Wert des Reglers, nicht der (hinterherlaufende) gespeicherte
  const [dragged, setDragged] = useState<number | null>(null);
  const latest = useRef<number | null>(null);
  const percent = dragged ?? Math.round(volume * 100);
  return (
    <Section label="klang">
      <div className="flex justify-between font-mono text-[11px] text-muted-foreground"><span>lautstärke im kanal</span><output id="volume-out" className="text-foreground">{percent} %</output></div>
      <Slider label="Lautstärke im Kanal" className="mt-1" min={0} max={150} value={percent}
        onValueChange={(v) => { latest.current = v; setDragged(v); void onChange(v / 100, bitrate); }}
        onValueCommitted={(v) => { void onChange(v / 100, bitrate).then(() => { if (latest.current === v) setDragged(null); }); }} />
      <div className="mt-1.5 flex items-center gap-3">
        <span className="font-mono text-[11px] text-muted-foreground">qualität</span>
        <Select items={QUALITY} value={String(bitrate)} onValueChange={(v) => v && void onChange(percent / 100, Number(v))}>
          <SelectTrigger id="bitrate" aria-label="Qualität" className="min-w-0 flex-1 font-mono text-xs"><SelectValue /></SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            {QUALITY.map((q) => <SelectItem key={q.value} value={q.value} className="font-mono text-xs">{q.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">Was ankommt, begrenzt auch die Bitrate des Discord-Sprachkanals.</p>
    </Section>
  );
}
