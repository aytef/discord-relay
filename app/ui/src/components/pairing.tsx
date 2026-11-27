import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Mode } from "@/lib/relay";

const label = "mb-1 block font-mono text-[11px] text-muted-foreground";
// Länge wie der Code des Bots (XXXX-XXXX); den Bindestrich zeigt das Feld selbst
const LENGTH = 8;
const clean = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");
const slots = (from: number) => (
  <InputOTPGroup>
    {Array.from({ length: LENGTH / 2 }, (_, i) => <InputOTPSlot key={i} index={from + i} className="size-9 font-mono text-base" />)}
  </InputOTPGroup>
);

function Remote({ serverUrl, onPair }: { serverUrl: string; onPair: (url: string, code: string) => Promise<boolean> }) {
  const [url, setUrl] = useState(serverUrl);
  const [code, setCode] = useState("");
  return (
    <>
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
    </>
  );
}

/** Steht überall dort, wo man den eigenen Bot wählen könnte, er aber nicht installiert ist. */
export const NO_LOCAL_BOT = "Der Bot wurde nicht mitinstalliert. Führe den Installer noch einmal aus und wähle „Discord-Bot“ mit aus.";

/** Eigener Bot, den die App selbst startet: dafür braucht sie seinen Token und deine Benutzer-ID. */
function Local({ ownerId, onSetup }: { ownerId: string; onSetup: (ownerId: string, token: string) => Promise<boolean> }) {
  const [token, setToken] = useState("");
  const [id, setId] = useState(ownerId);
  return (
    <>
      <p className="text-xs text-muted-foreground">Braucht eine eigene Discord-Anwendung (discord.com/developers → New Application → Bot). Nimm <b className="text-foreground">nicht</b> den Token eines Bots, der schon anderswo läuft.</p>
      <form className="mt-2.5 space-y-2.5" onSubmit={(e) => { e.preventDefault(); void onSetup(id, token).then((ok) => ok && setToken("")); }}>
        <div>
          <label htmlFor="token" className={label}>bot-token (bleibt im schlüsselspeicher)</label>
          <Input id="token" type="password" className="font-mono" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} required />
        </div>
        <div>
          <label htmlFor="owner" className={label}>deine discord-benutzer-id</label>
          <Input id="owner" className="font-mono" value={id} onChange={(e) => setId(e.target.value)} placeholder="123456789012345678" inputMode="numeric" autoComplete="off" spellCheck={false} required />
        </div>
        <Button type="submit" size="lg" className="w-full font-mono text-xs">bot starten</Button>
      </form>
    </>
  );
}

type Props = {
  mode: Mode;
  /** Der Reiter IST die gewählte Art: ist sie schon eingerichtet, geht es damit direkt weiter. */
  onMode: (mode: Mode) => void;
  serverUrl: string;
  ownerId: string;
  localAvailable: boolean;
  onPair: (url: string, code: string) => Promise<boolean>;
  onSetup: (ownerId: string, token: string) => Promise<boolean>;
};

/** Einrichtung: entweder mit einem laufenden Bot koppeln oder den mitgelieferten starten. */
export function Pairing({ mode, onMode, serverUrl, ownerId, localAvailable, onPair, onSetup }: Props) {
  return (
    <Tabs value={mode} onValueChange={(v) => onMode(v as Mode)} className="gap-0">
      <div className="border-b px-3 py-2">
        <TabsList className="w-full">
          <TabsTrigger value="remote" className="font-mono text-xs">server-adresse</TabsTrigger>
          <TabsTrigger value="local" className="font-mono text-xs">eigener bot</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="remote" className="px-4 py-3"><Remote serverUrl={serverUrl} onPair={onPair} /></TabsContent>
      <TabsContent value="local" className="px-4 py-3">
        {localAvailable ? <Local ownerId={ownerId} onSetup={onSetup} /> : <p id="no-local-bot" className="text-xs text-muted-foreground">{NO_LOCAL_BOT}</p>}
      </TabsContent>
    </Tabs>
  );
}
