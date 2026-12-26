"use client";

import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { slip } from "@/features/bankroll/slip-store";
import { flyToSlip } from "@/features/bankroll/fly-to-slip";
import type { PickLeg } from "@/features/ai-room/add-pick";

/** Ajoute tous les paris du billet à Mes paris, chacun dans son propre bulletin (des paris simples, pas un combiné). */
export function AddAllPicks({ legs }: { legs: PickLeg[] }) {
  const [done, setDone] = useState(false);
  if (!legs.length) return null;
  return (
    <button
      type="button"
      disabled={done}
      onClick={(e) => {
        for (const leg of legs) {
          slip.create();
          slip.add(leg);
        }
        flyToSlip(e.currentTarget, `${legs.length} pari${legs.length > 1 ? "s" : ""}`);
        setDone(true);
      }}
      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-semibold text-bg transition-opacity disabled:opacity-60"
    >
      {done ? <Check className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
      {done ? "Ajoutés à Mes paris" : "Tout ajouter à Mes paris"}
    </button>
  );
}
