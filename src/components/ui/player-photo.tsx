"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Photo ronde d'un joueur (TheSportsDB), ou ses initiales si elle manque ou ne charge pas. */
export function PlayerPhoto({ src, name, size = "sm", color, className }: { src?: string | null; name: string; size?: "sm" | "md" | "xl"; color?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = size === "xl" ? "size-24 text-2xl" : size === "md" ? "size-11 text-sm" : "size-9 text-[11px]";
  return (
    <span className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-full border border-line bg-surface-2 font-semibold text-ink-2", box, className)} style={color ? { background: `linear-gradient(160deg, ${color}55, transparent 75%)` } : undefined}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- image distante (TheSportsDB)
        <img src={`/api/player-photo?s=${size === "xl" ? "xl" : "sm"}&u=${encodeURIComponent(src)}`} alt="" loading={size === "xl" ? "eager" : "lazy"} decoding="async" onError={() => setFailed(true)} className="absolute inset-x-0 bottom-0 h-[112%] w-full object-cover object-top" />
      ) : (
        initials(name)
      )}
    </span>
  );
}
