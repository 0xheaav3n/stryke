import { Database } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { LogoCredit } from "./logo-credit";

/** Ligne de traçabilité : d'où vient la donnée et quand elle a été récupérée. */
export function Provenance({ source, fetchedAt, isDemo, className }: { source: string; fetchedAt: Date | null; isDemo: boolean; className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-ink-3", className)}>
      <Database className="size-3" aria-hidden />
      <span>
        Source : <span className={isDemo ? "text-warn" : "text-ink-2"}>{source}{isDemo && !/fictiv/i.test(source) ? " (fictif)" : ""}</span>
      </span>
      <span aria-hidden>·</span>
      <span>récupéré {fetchedAt ? `le ${formatDateTime(fetchedAt)}` : "— jamais"}</span>
      <span aria-hidden>·</span>
      <LogoCredit />
    </p>
  );
}
