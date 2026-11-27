import { ExternalLink } from "lucide-react";
import { Logo } from "@/components/title-bar";
import { Button } from "@/components/ui/button";
import type { About as Info } from "@/lib/relay";

const AUTHOR = "aytef";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b border-border/60 py-2 font-mono text-xs last:border-b-0">
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-2">{children}</dd>
    </div>
  );
}

/** Info-Reiter: wer die App gebaut hat, welche Version läuft und wo der Quellcode liegt. */
export function About({ about, onRepository }: { about?: Info; onRepository: () => void }) {
  const repository = about?.repository ?? "";
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2.5">
        <Logo className="size-6 text-primary" />
        <div>
          <p className="font-mono text-sm">Discord Relay</p>
          <p className="text-xs text-muted-foreground">Dein PC-Ton im Discord-Sprachkanal.</p>
        </div>
      </div>
      <dl>
        <Row label="entwickler"><span id="author" className="select-text">{AUTHOR}</span></Row>
        <Row label="version"><span id="version" className="select-text">{about?.version ?? "–"}</span></Row>
        <Row label="quellcode">
          {repository ? <>
            <span id="repository" className="min-w-0 flex-1 truncate select-text" title={repository}>{repository.replace(/^https:\/\//, "")}</span>
            <Button id="open-repository" variant="outline" size="icon" aria-label="Quellcode im Browser öffnen" title="Im Browser öffnen" onClick={onRepository}><ExternalLink /></Button>
          </> : <span id="repository" className="text-muted-foreground">folgt</span>}
        </Row>
      </dl>
    </div>
  );
}
