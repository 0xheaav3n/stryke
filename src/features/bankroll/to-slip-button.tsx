"use client";

import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { slip, type SlipLeg } from "./slip-store";

/** Charge des sélections dans le pari en préparation (Lab · Mes paris), puis y mène. Rien n'est enregistré sans validation. */
export function ToSlipButton({ legs, label = "Ajouter à mes paris" }: { legs: Omit<SlipLeg, "key">[]; label?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        if (legs.length === 1) slip.add(legs[0]!);
        else slip.replace(legs);
        router.push("/bankroll#paris-titre");
      }}
      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-bg"
    >
      <Plus className="size-3.5" aria-hidden /> {label}
    </button>
  );
}
