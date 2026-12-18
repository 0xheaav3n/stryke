"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";

const TONE: Record<string, string> = {
  WON: "bg-pos shadow-[0_0_8px_rgba(61,214,140,0.45)]",
  LOST: "bg-neg shadow-[0_0_8px_rgba(239,107,108,0.45)]",
  VOID: "bg-ink-3/60",
  PENDING: "bg-transparent",
};
const LABEL: Record<string, string> = { WON: "gagnée", LOST: "perdue", VOID: "remboursée", PENDING: "en attente" };

/**
 * Barre d'un combiné, un segment par sélection : vert gagnée, rouge perdue, gris remboursée, vide en attente.
 * Les segments se remplissent l'un après l'autre quand la barre apparaît.
 */
export function LegBar({ statuses }: { statuses: string[] }) {
  const reduce = useReducedMotion();
  const label = statuses.map((s, i) => `sélection ${i + 1} ${LABEL[s] ?? s}`).join(", ");
  // la barre entière déclenche le remplissage : un segment à largeur nulle ne se voit jamais « à l'écran » tout seul
  return (
    <motion.div className="mt-2 flex gap-1" role="img" aria-label={label} initial={reduce ? false : "off"} whileInView="on" viewport={{ once: true }}>
      {statuses.map((s, i) => (
        <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-line-strong/60">
          {s !== "PENDING" && (
            <motion.span
              className={cn("block h-full origin-left rounded-full", TONE[s])}
              variants={{ off: { scaleX: 0 }, on: { scaleX: 1, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: 0.1 + i * 0.09 } } }}
            />
          )}
        </span>
      ))}
    </motion.div>
  );
}
