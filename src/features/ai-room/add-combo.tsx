"use client";

import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { slip } from "@/features/bankroll/slip-store";
import { flyToSlip } from "@/features/bankroll/fly-to-slip";
import type { PickLeg } from "./add-pick";
import { cn } from "@/lib/cn";

/** Ajoute un combiné tout fait à Mes paris, dans un nouveau bulletin. */
export function AddCombo({ legs, odds, disabled = false }: { legs: PickLeg[]; odds: number; disabled?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      disabled={disabled || done}
      onClick={(e) => {
        slip.create();
        for (const l of legs) slip.add(l);
        flyToSlip(e.currentTarget, odds.toFixed(2).replace(".", ","));
        setDone(true);
      }}
      aria-label={done ? "Combiné ajouté à Mes paris" : "Ajouter ce combiné à Mes paris"}
      className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-xl border transition-colors disabled:opacity-60", done ? "border-pos/50 bg-pos/15 text-pos" : "border-accent/50 bg-accent/10 text-accent active:bg-accent/20")}
    >
      {done ? <Check className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
    </button>
  );
}
