import { useState } from "react";
import { Section } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const label = "mb-1 block font-mono text-[11px] text-muted-foreground";

export function Pairing({ serverUrl, onPair }: { serverUrl: string; onPair: (url: string, code: string) => Promise<boolean> }) {
  const [url, setUrl] = useState(serverUrl);
  const [code, setCode] = useState("");
  return (
    <Section label="koppeln">
      <p className="text-xs text-muted-foreground">In Discord <code className="rounded-sm border px-1 font-mono text-foreground">/pair</code> ausführen und den Code hier eingeben.</p>
      <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); void onPair(url, code).then((ok) => ok && setCode("")); }}>
        <div>
          <label htmlFor="url" className={label}>server-adresse</label>
          <Input id="url" className="font-mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="wss://musik.example.org/relay" autoComplete="off" spellCheck={false} required />
        </div>
        <div>
          <label htmlFor="code" className={label}>code</label>
          <Input id="code" className="font-mono tracking-[0.2em] uppercase" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH" autoComplete="off" spellCheck={false} maxLength={20} required />
        </div>
        <Button type="submit" size="lg" className="w-full font-mono text-xs">koppeln</Button>
      </form>
    </Section>
  );
}
