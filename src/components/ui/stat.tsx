import { cn } from "@/lib/cn";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { CountUp } from "./count-up";

export type Tone = "pos" | "neg" | "neutral";

export function toneOf(v: number | null | undefined): Tone {
  if (v === null || v === undefined || v === 0) return "neutral";
  return v > 0 ? "pos" : "neg";
}

/** Tuile chiffrée. La couleur s'accompagne toujours d'une icône de direction. */
export function Stat({
  label,
  value,
  tone = "neutral",
  showTrend = false,
  sub,
  className,
}: {
  label: string;
  value: string;
  tone?: Tone;
  showTrend?: boolean;
  sub?: React.ReactNode;
  className?: string;
}) {
  const Icon = tone === "pos" ? ArrowUpRight : tone === "neg" ? ArrowDownRight : Minus;
  return (
    <div className={cn("sheen rounded-2xl border border-line bg-surface p-4", className)}>
      <p className="text-xs text-ink-3">{label}</p>
      <p
        className={cn(
          "figure mt-2 flex items-center gap-1 text-xl font-semibold tracking-tight sm:text-2xl",
          tone === "pos" && "text-pos",
          tone === "neg" && "text-neg",
        )}
      >
        {showTrend && tone !== "neutral" && <Icon className="size-5 shrink-0" strokeWidth={2.25} aria-hidden />}
        <span className="truncate">
          <CountUp value={value} />
        </span>
      </p>
      {sub && <div className="mt-1 text-xs text-ink-3">{sub}</div>}
    </div>
  );
}
