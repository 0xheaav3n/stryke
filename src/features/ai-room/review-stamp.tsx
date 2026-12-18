"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";

/** Verdict de la journée du Lab, d'après sa réussite (au moins 3 propositions réglées). */
export function stampOf(won: number, settled: number): { text: string; tone: "pos" | "neg" | "mid" } | null {
  if (settled < 3) return null;
  const r = won / settled;
  if (r >= 0.6) return { text: "Bonne journée", tone: "pos" };
  if (r <= 0.4) return { text: "Journée difficile", tone: "neg" };
  return { text: "Journée moyenne", tone: "mid" };
}

const TONE = { pos: "border-pos/70 text-pos", neg: "border-neg/70 text-neg", mid: "border-accent/70 text-accent" } as const;

/** Tampon posé sur le bilan : il s'abat une fois, quand le bilan apparaît. */
export function ReviewStamp({ won, settled }: { won: number; settled: number }) {
  const reduce = useReducedMotion();
  const s = stampOf(won, settled);
  if (!s) return null;
  return (
    <motion.span
      aria-label={s.text}
      className={cn(
        "pointer-events-none absolute right-1 top-1.5 select-none rounded-md border-2 px-2 py-0.5 text-[11px] font-black uppercase tracking-[0.12em] mix-blend-screen",
        TONE[s.tone],
      )}
      style={{ rotate: -9 }}
      initial={reduce ? false : { opacity: 0, scale: 2.4 }}
      whileInView={{ opacity: 0.92, scale: 1 }}
      viewport={{ once: true }}
      transition={{ type: "spring", stiffness: 520, damping: 20, mass: 0.9, delay: 1.0 }}
    >
      {s.text}
    </motion.span>
  );
}
