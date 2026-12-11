import { ArrowLeft, Check, ChevronRight, Copy, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import type { RemoteInfo } from "@/lib/board";
import { invoke } from "@/lib/relay";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

/** Soundboard am Handy bedienen: Webserver im lokalen Netz ein- und ausschalten, QR-Code zum Öffnen. */
export function RemotePanel({ remote, onSet, onNewCode, onBack }: {
  remote: RemoteInfo; onSet: (enabled: boolean, port: number, publicUrl: string) => Promise<void>; onNewCode: () => Promise<void>; onBack: () => void;
}) {
  const [port, setPort] = useState(String(remote.port));
  const [publicUrl, setPublicUrl] = useState(remote.publicUrl);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState("");
  const portNumber = Number(port);
  const dirty = port !== String(remote.port) || publicUrl.trim() !== remote.publicUrl;
  const valid = Number.isInteger(portNumber) && portNumber >= 1024 && portNumber <= 65535;

  // der QR-Code folgt der Adresse (sie ändert sich mit dem Code, dem Port und der öffentlichen Adresse)
  useEffect(() => {
    let gone = false;
    if (!remote.url) { setQr(""); return; }
    void invoke<string>("board_remote_qr").then((svg) => { if (!gone) setQr(svg); }, () => { if (!gone) setQr(""); });
    return () => { gone = true; };
  }, [remote.url]);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(timer); }, [copied]);

  const apply = (enabled: boolean) => { setProblem(""); onSet(enabled, valid ? portNumber : remote.port, publicUrl).catch((e) => setProblem(String(e))); };
  const label = "font-mono text-xs text-primary";
  return (
    <div className="page-enter space-y-3 p-3">
      <div className="flex items-center gap-2">
        <Tip label={t("board.back")}><Button type="button" variant="ghost" size="icon-sm" aria-label={t("board.back")} onClick={onBack}><ArrowLeft /></Button></Tip>
        <h2 className="font-mono text-xs font-semibold">{t("board.remote")}</h2>
      </div>

      <button type="button" role="switch" aria-checked={remote.enabled} onClick={() => apply(!remote.enabled)}
        className="flex w-full cursor-pointer items-center gap-3 rounded-sm border px-3 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        <span aria-hidden className={cn("relative h-4 w-7 shrink-0 rounded-full transition-colors", remote.enabled ? "bg-primary" : "bg-muted-foreground/40")}>
          <span className={cn("absolute top-0.5 size-3 rounded-full bg-background transition-all", remote.enabled ? "left-3.5" : "left-0.5")} />
        </span>
        <span className="min-w-0 flex-1 text-xs">{t("board.remoteEnable")}</span>
      </button>
      {problem && <p className="text-[11px] text-destructive">{problem}</p>}

      {remote.enabled && (
        <>
          {remote.error ? (
            <p className="flex items-start gap-1.5 text-[11px] text-destructive"><TriangleAlert className="mt-px size-3.5 shrink-0" /><span>{t("board.remoteFailed", { error: remote.error })}</span></p>
          ) : (
            <p className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground"><span className={cn("size-1.5 rounded-full", remote.running ? "bg-green-500" : "bg-muted-foreground/60")} aria-hidden />{remote.running ? t("board.remoteRunning", { port: remote.port }) : t("board.remoteStopped")}</p>
          )}
          {qr && (
            <div className="space-y-2">
              <img alt={t("board.remoteQr")} className="mx-auto size-44 rounded-sm bg-white" src={`data:image/svg+xml;utf8,${encodeURIComponent(qr)}`} />
              <p className="text-center text-[11px] text-muted-foreground">{t("board.remoteScan")}</p>
              <div className="flex gap-2">
                <p className="min-w-0 flex-1 truncate rounded-sm border px-2 py-1.5 font-mono text-[11px] select-text">{remote.url.replace(/#.*$/, "#…")}</p>
                <Tip label={copied ? t("local.copied") : t("board.remoteCopy")}><Button type="button" variant="outline" size="icon" aria-label={copied ? t("local.copied") : t("board.remoteCopy")} onClick={() => { void navigator.clipboard.writeText(remote.url).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? <Check /> : <Copy />}</Button></Tip>
              </div>
            </div>
          )}
          <Button type="button" variant={confirm ? "destructive" : "outline"} size="sm" className="w-full font-mono text-xs" onBlur={() => setConfirm(false)}
            onClick={() => { if (!confirm) return setConfirm(true); setConfirm(false); void onNewCode().catch((e) => setProblem(String(e))); }}><RefreshCw />{confirm ? t("board.remoteCodeConfirm") : t("board.remoteCode")}</Button>
        </>
      )}

      <details className="group/adv rounded-sm border" open={!!remote.publicUrl || !!remote.error}>
        <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1.5 font-mono text-xs text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3 transition-transform group-open/adv:rotate-90" />[{t("board.remoteAdvanced")}]
        </summary>
      <form className="space-y-2 border-t p-2" onSubmit={(e) => { e.preventDefault(); if (valid && dirty) apply(remote.enabled); }}>
        <div className="space-y-1">
          <label htmlFor="remote-port" className={label}>[{t("board.remotePort")}]</label>
          <Input id="remote-port" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, "").slice(0, 5))} aria-invalid={!valid} className="font-mono text-xs" />
        </div>
        <div className="space-y-1">
          <label htmlFor="remote-url" className={label}>[{t("board.remoteAddress")}]</label>
          <Input id="remote-url" value={publicUrl} placeholder="https://soundboard.example.org" onChange={(e) => setPublicUrl(e.target.value)} className="font-mono text-xs" />
          <p className="text-[11px] text-muted-foreground">{t("board.remoteAddressHint")}</p>
        </div>
        <Button type="submit" size="sm" className="font-mono text-xs" disabled={!valid || !dirty}>{t("board.save")}</Button>
      </form>
      </details>
      <p className="text-[11px] text-muted-foreground">{t("board.remoteNote")}</p>
    </div>
  );
}
