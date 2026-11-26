import { useState } from "react";
import { Section } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";

const label = "mb-1 block font-mono text-[11px] text-muted-foreground";
// Länge wie der Code des Bots (XXXX-XXXX); den Bindestrich zeigt das Feld selbst
const LENGTH = 8;
const clean = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");
const slots = (from: number) => (
  <InputOTPGroup>
    {Array.from({ length: LENGTH / 2 }, (_, i) => <InputOTPSlot key={i} index={from + i} className="size-9 font-mono text-base" />)}
  </InputOTPGroup>
);

export function Pairing({ serverUrl, onPair }: { serverUrl: string; onPair: (url: string, code: string) => Promise<boolean> }) {
  const [url, setUrl] = useState(serverUrl);
  const [code, setCode] = useState("");
  return (
    <Section label="koppeln">
      <p className="text-xs text-muted-foreground">Dem Bot in Discord per Direktnachricht <code className="rounded-sm border px-1 font-mono text-foreground">/pair</code> schicken und den Code hier eingeben.</p>
      <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); void onPair(url, code).then((ok) => ok && setCode("")); }}>
        <div>
          <label htmlFor="url" className={label}>server-adresse</label>
          <Input id="url" className="font-mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="wss://musik.example.org/relay" autoComplete="off" spellCheck={false} required />
        </div>
        <div>
          <label htmlFor="code" className={label}>code</label>
          {/* Ein vollständiger Code ersetzt immer alles: von sich aus überschriebe das volle Feld nur das markierte Zeichen */}
          <div onPasteCapture={(e) => {
            const pasted = clean(e.clipboardData.getData("text/plain"));
            if (pasted.length !== LENGTH) return;
            e.preventDefault();
            e.stopPropagation();
            setCode(pasted);
          }}>
            {/* „text“, sonst bietet das Feld nur Ziffern an; eingefügte Codes samt Bindestrich oder Leerzeichen werden bereinigt */}
            <InputOTP id="code" maxLength={LENGTH} value={code} onChange={(v) => setCode(clean(v))} pasteTransformer={clean} pattern="^[A-Za-z0-9]*$" inputMode="text" autoComplete="off" containerClassName="justify-center gap-1">
              {slots(0)}
              <InputOTPSeparator />
              {slots(LENGTH / 2)}
            </InputOTP>
          </div>
        </div>
        <Button type="submit" size="lg" className="w-full font-mono text-xs" disabled={code.length < LENGTH}>koppeln</Button>
      </form>
    </Section>
  );
}
