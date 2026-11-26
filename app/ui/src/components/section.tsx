import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** `[label]` in Akzentfarbe über einem Abschnitt, darunter eine Haarlinie (wie im harnessey). */
export function Section({ label, aside, children, className }: { label: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className="border-b last:border-b-0">
      <h2 className="flex items-center gap-2 border-b px-4 py-1.5 font-mono text-xs font-normal text-primary">
        <span>[{label}]</span><span className="ml-auto text-muted-foreground">{aside}</span>
      </h2>
      <div className={cn("px-4 py-2.5", className)}>{children}</div>
    </section>
  );
}
