"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Chiffre de score qui bascule comme un panneau d'affichage quand il augmente (but en direct), et fait briller en vert
 * la ligne qui le contient (élément marqué `data-flash`). Au premier affichage, rien ne bouge.
 */
export function FlipScore({ value, className }: { value: number | null | undefined; className?: string }) {
  const prev = useRef(value);
  const el = useRef<HTMLSpanElement>(null);
  const [old, setOld] = useState<number | null>(null);

  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before == null || value == null || value <= before) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setOld(before);
    const row = el.current?.closest<HTMLElement>("[data-flash]");
    row?.animate(
      [
        { boxShadow: "inset 0 0 0 1.5px rgb(60 207 122 / 0.9)", backgroundColor: "rgb(60 207 122 / 0.22)" },
        { boxShadow: "inset 0 0 0 1.5px rgb(60 207 122 / 0)", backgroundColor: "rgb(60 207 122 / 0)" },
      ],
      { duration: 2400, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    const t = setTimeout(() => setOld(null), 700);
    return () => clearTimeout(t);
  }, [value]);

  return (
    <span ref={el} className={cn("relative inline-block [perspective:120px]", className)}>
      {old != null ? (
        <>
          <span aria-hidden className="flip-out absolute inset-0">{old}</span>
          <span className="flip-in inline-block text-accent">{value}</span>
        </>
      ) : (
        (value ?? "")
      )}
    </span>
  );
}
