"use client";

import { Plus } from "lucide-react";
import { cn } from "@/lib/cn";

/** Ouvre la zone « Ajouter des tickets », la fait défiler à l'écran et place le curseur dedans. */
export function AddTicketsButton({ className, label = "Ajouter des tickets" }: { className?: string; label?: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        const card = document.getElementById("importer");
        const details = card?.querySelector("details");
        if (details) details.open = true;
        card?.scrollIntoView({ behavior: "smooth", block: "start" });
        window.setTimeout(() => card?.querySelector("textarea")?.focus({ preventScroll: true }), 350);
      }}
      className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-bg hover:brightness-110", className)}
    >
      <Plus className="size-3.5" aria-hidden />
      {label}
    </button>
  );
}
