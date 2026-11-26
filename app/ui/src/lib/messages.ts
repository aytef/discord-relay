import { useEffect } from "react";
import { toast } from "@/components/ui/toast";

const SHOW_MS = 8000;

/**
 * Zeigt eine Meldung als Toast, sobald sie neu ist oder sich ändert, und nimmt ihn weg, wenn der Anlass vorbei ist.
 * Je Herkunft eine eigene `id`, damit sich verschiedene Meldungen nicht gegenseitig verdecken.
 */
export function useMessageToast(id: string, text: string | undefined) {
  useEffect(() => {
    if (!text) return;
    toast.add({ id, type: "warning", description: text, timeout: SHOW_MS });
    return () => toast.close(id);
  }, [id, text]);
}
