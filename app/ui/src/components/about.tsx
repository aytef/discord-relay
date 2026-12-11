import { ExternalLink } from "lucide-react";
import { Logo } from "@/components/title-bar";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import type { About as Info } from "@/lib/relay";
import { Tip } from "@/components/ui/tooltip";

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
          <p className="text-xs text-muted-foreground">{t("about.tagline")}</p>
        </div>
      </div>
      <dl>
        <Row label={t("about.developer")}><span id="author" className="select-text">{AUTHOR}</span></Row>
        <Row label={t("about.version")}><span id="version" className="select-text">{about?.version ?? "–"}</span></Row>
        <Row label={t("about.source")}>
          {repository ? <>
            <Tip label={repository}><span id="repository" className="min-w-0 flex-1 truncate select-text">{repository.replace(/^https:\/\//, "")}</span></Tip>
            <Tip label={t("about.openTitle")}><Button id="open-repository" variant="outline" size="icon" aria-label={t("about.open")} onClick={onRepository}><ExternalLink /></Button></Tip>
          </> : <span id="repository" className="text-muted-foreground">{t("about.soon")}</span>}
        </Row>
      </dl>
    </div>
  );
}
