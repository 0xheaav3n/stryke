"use client";

import { useOptimistic, useTransition } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/cn";
import { toggleFavoriteAction } from "@/server/actions/favorites";

/** Étoile « suivre » d'une équipe ou d'une ligue. */
export function FavoriteStar({ kind, refId, on, label, size = "md", className }: { kind: "TEAM" | "COMPETITION"; refId: string; on: boolean; label: string; size?: "sm" | "md"; className?: string }) {
  const [pending, start] = useTransition();
  const [active, setActive] = useOptimistic(on);
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={active ? `Ne plus suivre ${label}` : `Suivre ${label}`}
      disabled={pending}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        start(async () => {
          setActive(!active);
          await toggleFavoriteAction(kind, refId);
        });
      }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border font-semibold transition-colors",
        size === "md" ? "min-h-10 px-3.5 text-[13px]" : "size-9",
        active ? "border-warn/50 bg-warn/15 text-warn" : "border-line-strong text-ink-2 hover:text-ink",
        className,
      )}
    >
      <Star className={cn("size-4", active && "fill-current")} aria-hidden />
      {size === "md" && (active ? "Suivie" : "Suivre")}
    </button>
  );
}
