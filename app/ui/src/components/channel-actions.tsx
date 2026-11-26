import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export function ChannelActions({ inChannel, onLeave, onUnpair }: { inChannel: boolean; onLeave: () => void; onUnpair: () => void }) {
  const [confirming, setConfirming] = useState(false);
  // die Rückfrage vor dem Entkoppeln verfällt von selbst
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 5000);
    return () => clearTimeout(timer);
  }, [confirming]);
  return (
    <div className="mt-2 flex gap-2">
      <Button id="leave" variant="outline" className="flex-1 font-mono text-xs" disabled={!inChannel} onClick={onLeave}>kanal verlassen</Button>
      <Button id="unpair" variant={confirming ? "destructive" : "outline"} className="flex-1 font-mono text-xs" title="Zum erneuten Koppeln brauchst du einen neuen Code: /pair per DM an den Bot."
        onClick={() => { if (!confirming) return setConfirming(true); setConfirming(false); onUnpair(); }}>{confirming ? "wirklich entkoppeln?" : "entkoppeln"}</Button>
    </div>
  );
}
