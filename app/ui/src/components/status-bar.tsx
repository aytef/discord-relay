import { ChevronUp } from "lucide-react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { t } from "@/i18n";
import type { Snapshot } from "@/lib/relay";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

const Dot = ({ state }: { state: Snapshot["link"]["state"] }) => (
  <span className={cn("size-1.5 shrink-0 rounded-full", state === "online" ? "bg-emerald-400" : state === "offline" ? "bg-muted-foreground/50" : "animate-pulse bg-amber-400")} />
);

/** Feste Fußzeile: Verbindung zum Bot und sein Sprachkanal. Ein Klick auf die Verbindung zeigt die Messwerte. */
export function StatusBar({ link, localBot }: { link?: Snapshot["link"]; localBot?: Snapshot["local"] | null }) {
  const state = link?.state ?? "offline";
  const badge = t(`link.${state}`);
  const bot = link?.bot;
  // ein Kanalname von vor einem Abbruch zählt nicht
  const channel = state === "online" ? bot?.channel : null;
  // eigener Bot: sagen, worauf man gerade wartet oder was noch fehlt
  const own = !localBot ? "" : localBot.state === "starting" ? t("status.ownStarting") : localBot.state === "running" && localBot.servers === 0 ? t("status.inviteHint") : "";
  const text = channel ? t(bot!.streaming ? "status.playsIn" : "status.botIsIn", { channel }) : own;
  // Messwerte gibt es nur, während wirklich gespielt wird
  const value = (n: number | undefined, unit = "") => (state === "online" && bot?.streaming && n !== undefined ? `${n}${unit}` : "–");
  const rows = [
    [t("status.connection"), badge],
    [t("status.bot"), localBot ? t("status.botOwn") : t("status.botServer")],
    [t("status.voiceChannel"), channel ?? "–"],
    [t("status.buffer"), value(bot && bot.buffered * 20, " ms")],
    [t("status.dropouts"), value(bot?.underruns)],
    [t("status.dropped"), value(bot?.dropped)],
  ];
  return (
    <footer className="flex h-8 shrink-0 items-center gap-3 border-t pr-4 pl-2 font-mono text-[11px] text-muted-foreground">
      <Popover>
        <Tip label={t("status.show")}><PopoverTrigger id="badge" data-state={state} className="flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted aria-expanded:text-foreground">
          <Dot state={state} />{badge}<ChevronUp aria-hidden="true" className="size-3 opacity-60" />
        </PopoverTrigger></Tip>
        <PopoverContent side="top" align="start" sideOffset={8} className="w-60 gap-2 rounded-md p-3 font-mono text-xs">
          <PopoverTitle className="text-xs font-normal text-primary">{t("status.title")}</PopoverTitle>
          <dl id="stats" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            {rows.map(([key, shown]) => (
              <div key={key} className="contents">
                <dt className="text-muted-foreground">{key}</dt>
                <Tip label={shown}><dd className="truncate text-right">{shown}</dd></Tip>
              </div>
            ))}
          </dl>
        </PopoverContent>
      </Popover>
      <Tip label={text}><span id="channel" className="ml-auto min-w-0 truncate">{text}</span></Tip>
    </footer>
  );
}
