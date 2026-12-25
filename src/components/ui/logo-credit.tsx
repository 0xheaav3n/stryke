import { cn } from "@/lib/cn";

/** Crédit obligatoire des logos de clubs et de championnats (football-logos.cc). */
export function LogoCredit({ className }: { className?: string }) {
  return (
    <span className={cn("text-[11px] text-ink-3", className)}>
      Logos :{" "}
      <a href="https://football-logos.cc" target="_blank" rel="noopener noreferrer" className="text-ink-2 underline-offset-2 hover:underline">
        football-logos.cc
      </a>
    </span>
  );
}
