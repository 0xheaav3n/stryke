"use client";

import { Check, Plus } from "lucide-react";
import { slip, useSlip } from "@/features/bankroll/slip-store";
import { cn } from "@/lib/cn";
import { flyToSlip } from "@/features/bankroll/fly-to-slip";

export interface PickLeg {
  matchId: string;
  matchLabel: string;
  competition: string;
  market: string;
  selection: string;
  odds: number;
  /** pas de cote relevée : `odds` est la cote minimale, à vérifier chez son bookmaker */
  check?: boolean;
}

/** Ajoute un pronostic au pari en préparation (bulletin actif) ; un second appui le retire. */
export function AddPick({ leg, disabled = false, size = "md" }: { leg: PickLeg; disabled?: boolean; size?: "md" | "lg" }) {
  const legs = useSlip();
  const key = `${leg.matchId}|${leg.market}|${leg.selection}`;
  const inSlip = legs.some((l) => l.key === key);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        if (inSlip) return slip.remove(key);
        flyToSlip(e.currentTarget, `${leg.check ? "≥ " : ""}${leg.odds.toFixed(2).replace(".", ",")}`);
        slip.add(leg);
      }}
      aria-pressed={inSlip}
      aria-label={inSlip ? "Retirer du pari en préparation" : "Ajouter au pari en préparation"}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1 rounded-xl border font-semibold transition-colors disabled:opacity-40",
        size === "lg" ? "min-h-12 px-4 text-sm" : "size-11",
        inSlip ? "border-pos/50 bg-pos/15 text-pos" : "border-accent/50 bg-accent/10 text-accent active:bg-accent/20",
      )}
    >
      {inSlip ? <Check className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
      {size === "lg" && (inSlip ? "Dans mon pari" : "Ajouter à mon pari")}
    </button>
  );
}
