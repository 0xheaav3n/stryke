"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

const SIZES = {
  xs: { box: "size-4", text: "" },
  sm: { box: "size-6", text: "text-[9px]" },
  md: { box: "size-7", text: "text-[10px]" },
  lg: { box: "size-12 sm:size-14", text: "text-xs" },
  xl: { box: "size-[72px] sm:size-20", text: "text-sm" },
} as const;

/**
 * Écusson du club tel que publié par la source de données. Chargé directement par le navigateur ;
 * si l'image est absente ou ne charge pas, l'abréviation du club est affichée à la place.
 */
export function TeamCrest({ src, short, name, size = "sm", className }: { src?: string | null; short: string; name: string; size?: keyof typeof SIZES; className?: string }) {
  const [failed, setFailed] = useState(false);
  const s = SIZES[size];
  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- image distante servie telle quelle par la source
      <img
        src={src}
        alt={`Écusson ${name}`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn("shrink-0 object-contain", s.box, (size === "lg" || size === "xl") && "p-1", className)}
      />
    );
  }
  if (size === "xs") return null; // trop petit pour l'abréviation : le nom du club suffit
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-md border border-line bg-surface-3 font-semibold text-ink-2", s.box, s.text, (size === "lg" || size === "xl") && "rounded-xl border-line-strong", className)}>
      {short}
    </span>
  );
}
