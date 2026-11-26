import type { Snapshot } from "@/lib/relay";
import { cn } from "@/lib/utils";

const BADGE = { offline: "getrennt", connecting: "verbinde …", retrying: "neuer versuch …", online: "verbunden" };

/** Feste Fußzeile: Verbindung zum Bot und der Sprachkanal, in dem er ist. */
export function StatusBar({ link }: { link?: Snapshot["link"] }) {
  const state = link?.state ?? "offline";
  // ein Kanalname von vor einem Abbruch zählt nicht
  const channel = state === "online" ? link?.bot.channel : null;
  const text = channel ? `${link!.bot.streaming ? "spielt in" : "bot ist in"} „${channel}“` : "";
  return (
    <footer className="flex h-8 shrink-0 items-center gap-3 border-t px-4 font-mono text-[11px] text-muted-foreground">
      <span id="badge" data-state={state} className="flex shrink-0 items-center gap-1.5">
        <span className={cn("size-1.5 rounded-full", state === "online" ? "bg-emerald-400" : state === "offline" ? "bg-muted-foreground/50" : "animate-pulse bg-amber-400")} />
        {BADGE[state]}
      </span>
      <span id="channel" className="ml-auto min-w-0 truncate" title={text}>{text}</span>
    </footer>
  );
}
