"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useInView } from "motion/react";
import { ConsultantFace, type Consultant } from "./consultants";
import { useCalmMotion } from "@/lib/use-calm-motion";
import { cn } from "@/lib/cn";

/*
 * Mise en scène du Lab : le verdict qui se pose, la table des cinq consultants, les trois temps joués à tour de rôle.
 * Tout reste lisible et complet sans animation (mouvement réduit, ou avant hydratation).
 */

const EASE = [0.22, 1, 0.36, 1] as const;

/** Le mot du verdict : les lettres montent une à une, puis un reflet passe. */
export function VerdictWord({ word, className, tone, glow }: { word: string; className?: string; tone: string; glow: string }) {
  const calm = useCalmMotion();
  return (
    <div className="relative">
      <span
        aria-hidden
        className="breathe pointer-events-none absolute left-28 top-1/2 h-28 w-64 rounded-full blur-3xl"
        style={{ background: `radial-gradient(closest-side, ${glow}, transparent)` }}
      />
      <p className={cn("verdict-sheen relative", className)} style={{ ["--v" as string]: tone }} aria-label={word}>
        {word.split("").map((ch, i) => (
          <motion.span
            key={i}
            aria-hidden
            className="inline-block"
            initial={calm ? false : { y: "0.55em", opacity: 0, filter: "blur(6px)" }}
            animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
            transition={{ duration: 0.55, delay: 0.08 + i * 0.055, ease: EASE }}
          >
            {ch}
          </motion.span>
        ))}
      </p>
    </div>
  );
}

export type Stance = "pour" | "contre" | "neutre" | "arbitre";
export interface Seat {
  id: string;
  /** position en deux ou trois mots (« pour », « le prix ne paie pas »…) */
  say: string;
  stance: Stance;
}

const STANCE: Record<Stance, string> = {
  pour: "border-pos/50 bg-pos/10 text-pos",
  contre: "border-neg/50 bg-neg/10 text-neg",
  neutre: "border-line-strong bg-surface-2 text-ink-2",
  arbitre: "border-[#d8b45a]/60 bg-[#d8b45a]/10 text-[#e6c877]",
};

/** La table : Oracle au centre, les quatre consultants autour ; celui qui n'est pas d'accord reste visible. */
export function CastBench({ agents, seats }: { agents: Consultant[]; seats: Seat[] }) {
  const calm = useCalmMotion();
  const face = (id: string) => agents.find((a) => a.id === id) ?? { id, name: id, accent: "#a1a1aa" };
  const order = ["DATA_SCIENTIST", "SCOUT", "CHAIRMAN", "QUANT", "CONTRARIAN"];
  const list = order.map((id) => seats.find((s) => s.id === id)).filter((s): s is Seat => !!s);
  return (
    <ul className="grid grid-cols-5 items-end gap-1" aria-label="Position des consultants">
      {list.map((s, i) => {
        const c = face(s.id);
        const center = s.id === "CHAIRMAN";
        return (
          <motion.li
            key={s.id}
            className="flex min-w-0 flex-col items-center text-center"
            initial={calm ? false : { opacity: 0, y: 14, scale: 0.92 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, margin: "-40px" }}
            transition={{ duration: 0.5, delay: 0.5 + Math.abs(i - 2) * 0.09, ease: EASE }}
          >
            <span className="relative">
              {center && <span aria-hidden className="breathe absolute left-1/2 top-1/2 size-20 rounded-full" style={{ background: `radial-gradient(closest-side, ${c.accent}55, transparent)` }} />}
              <ConsultantFace c={c} size={center ? 56 : 44} />
            </span>
            <span className="mt-1.5 text-xs font-semibold" style={{ color: c.accent }}>
              {c.name}
            </span>
            <span className={cn("mt-1 max-w-full truncate rounded-full border px-1.5 py-0.5 text-[11px] leading-tight", STANCE[s.stance])}>{s.say}</span>
          </motion.li>
        );
      })}
    </ul>
  );
}

export interface Beat {
  id: string;
  who: string;
  what: string;
  text: string;
}

/**
 * Les trois temps : chaque consultant prend la parole à son tour (sa bouche bouge, sa bulle s'allume),
 * puis tout reste affiché. Sans animation : les trois sont affichés d'emblée.
 */
export function BeatsPlayer({ beats, agents, compact = false }: { beats: Beat[]; agents: Consultant[]; compact?: boolean }) {
  const calm = useCalmMotion();
  const ref = useRef<HTMLOListElement>(null);
  const inView = useInView(ref, { once: true, margin: "-15% 0px" });
  const [step, setStep] = useState(-1);
  useEffect(() => {
    if (calm || !inView) return;
    let i = 0;
    const tick = () => setStep(i);
    const t0 = window.setTimeout(tick, 150);
    const id = window.setInterval(() => {
      i += 1;
      setStep(i);
      if (i >= beats.length) window.clearInterval(id);
    }, 1500);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(id);
    };
  }, [calm, inView, beats.length]);
  const face = (id: string) => agents.find((a) => a.id === id) ?? { id, name: id, accent: "#a1a1aa" };
  return (
    <ol ref={ref} className={cn("relative", compact ? "space-y-3" : "space-y-4")}>
      <span aria-hidden className="absolute bottom-4 left-[15px] top-4 w-px bg-gradient-to-b from-line-strong via-line to-transparent" />
      {beats.map((b, i) => {
        const shown = calm || step >= i;
        const speaking = !calm && step === i;
        const c = face(b.id);
        return (
          <li key={b.id} className="relative flex items-start gap-3">
            <span className={cn("relative z-10 rounded-full transition-transform duration-300", speaking && "scale-110")} style={speaking ? { boxShadow: `0 0 0 3px ${c.accent}40, 0 0 18px ${c.accent}55` } : undefined}>
              <ConsultantFace c={c} size={32} speaking={speaking} />
            </span>
            <div
              className={cn("min-w-0 flex-1 transition-all duration-500", shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0")}
              style={{ transitionTimingFunction: "cubic-bezier(.22,1,.36,1)" }}
            >
              <p className="text-xs font-semibold" style={{ color: c.accent }}>
                {i + 1}. {b.what} · {b.who}
              </p>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-2">{b.text}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Apparition douce à l'entrée dans l'écran (lignes du scan, cartes du billet). */
export function Reveal({ children, index = 0, className }: { children: React.ReactNode; index?: number; className?: string }) {
  const calm = useCalmMotion();
  return (
    <motion.div
      className={className}
      initial={calm ? false : { opacity: 0, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-20px" }}
      transition={{ duration: 0.45, delay: Math.min(index * 0.045, 0.35), ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/** Le billet se prépare : les consultants prennent la parole tour à tour autour de la table. */
export function TableThinking({ agents }: { agents: Consultant[] }) {
  const calm = useCalmMotion();
  const [k, setK] = useState(0);
  useEffect(() => {
    if (calm) return;
    const id = window.setInterval(() => setK((x) => x + 1), 1100);
    return () => window.clearInterval(id);
  }, [calm]);
  const order = ["DATA_SCIENTIST", "SCOUT", "CHAIRMAN", "QUANT", "CONTRARIAN"];
  const list = order.map((id) => agents.find((a) => a.id === id)).filter((a): a is Consultant => !!a);
  const speaker = calm ? -1 : k % list.length;
  return (
    <div className="flex items-end justify-center gap-2" aria-hidden>
      {list.map((c, i) => (
        <span key={c.id} className={cn("transition-all duration-500", i === speaker ? "-translate-y-1.5 opacity-100" : "opacity-55")}>
          <ConsultantFace c={c} size={c.id === "CHAIRMAN" ? 52 : 40} speaking={i === speaker} />
        </span>
      ))}
    </div>
  );
}
