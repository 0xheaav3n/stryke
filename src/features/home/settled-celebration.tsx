"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { SettledBet } from "@/server/services/live-bets";

const SEEN = "stryke-settled-seen";
const money = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2).replace(".", ",")} €`;
const CONFETTI = Array.from({ length: 26 }, (_, i) => ({ x: (i * 37) % 100, d: 0.2 + ((i * 13) % 10) / 14, r: (i * 47) % 360, c: i % 3 }));

/**
 * À l'ouverture de l'app, une fois par pari : le ticket réglé se tamponne « GAGNÉ » (confettis, vibration) ou
 * « PERDU » (sobrement). Plusieurs paris réglés : le dernier, avec le total des autres.
 */
export function SettledCelebration({ bets }: { bets: SettledBet[] }) {
  const reduce = useReducedMotion();
  const [show, setShow] = useState<{ bet: SettledBet; others: SettledBet[] } | null>(null);
  useEffect(() => {
    let seen: string[] = [];
    try {
      seen = JSON.parse(localStorage.getItem(SEEN) ?? "[]");
    } catch {}
    const fresh = bets.filter((b) => !seen.includes(b.id));
    if (!fresh.length) return;
    // un gain passe devant une perte
    const bet = fresh.find((b) => b.status === "WON") ?? fresh[0]!;
    localStorage.setItem(SEEN, JSON.stringify([...seen, ...fresh.map((b) => b.id)].slice(-60)));
    const t = setTimeout(() => {
      setShow({ bet, others: fresh.filter((b) => b !== bet) });
      if (bet.status === "WON") navigator.vibrate?.([30, 40, 60]);
    }, 900);
    return () => clearTimeout(t);
  }, [bets]);

  if (typeof document === "undefined") return null;
  const won = show?.bet.status === "WON";
  const total = show ? show.others.reduce((a, b) => a + b.profit, show.bet.profit) : 0;
  return createPortal(
    <AnimatePresence>
      {show && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 px-5 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setShow(null)}
          role="dialog"
          aria-label={won ? "Pari gagné" : "Pari perdu"}
        >
          {won && !reduce && (
            <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
              {CONFETTI.map((c, i) => (
                <motion.i
                  key={i}
                  className={cn("absolute top-0 block h-3.5 w-2 rounded-[2px]", c.c === 0 ? "bg-accent" : c.c === 1 ? "bg-pos" : "bg-white")}
                  style={{ left: `${c.x}%` }}
                  initial={{ y: -40, rotate: c.r, opacity: 1 }}
                  animate={{ y: "105vh", rotate: c.r + 540, opacity: [1, 1, 0.6] }}
                  transition={{ duration: 2.4 + c.d, delay: 0.35 + c.d * 0.6, ease: "easeIn" }}
                />
              ))}
            </div>
          )}
          <motion.div
            className={cn("relative w-full max-w-sm rounded-3xl border bg-surface p-5", won ? "border-pos/50 shadow-[0_0_60px_-10px_var(--color-pos)]" : "border-line")}
            initial={reduce ? false : { y: 40, scale: 0.96 }}
            animate={{ y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-xs text-ink-3">{show.bet.kind === "COMBO" ? `Combiné · ${show.bet.legs.length} sélections` : "Pari simple"}</p>
            <ul className="mt-3 space-y-1.5 pr-28">
              {show.bet.legs.map((l, i) => (
                <li key={i} className="flex items-start gap-2 text-[15px] leading-snug">
                  {l.status === "WON" ? <Check className="mt-0.5 size-4 shrink-0 text-pos" /> : l.status === "LOST" ? <X className="mt-0.5 size-4 shrink-0 text-neg" /> : <span className="size-4 shrink-0" />}
                  <span>
                    {l.label}
                    {l.score && <span className="text-ink-3"> {l.score}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <div className="ticket-cut relative -mx-5 mt-4 flex items-center justify-between border-t-[1.5px] border-dashed border-line-strong px-5 pt-3.5">
              <span className="text-sm text-ink-3">
                Mise {show.bet.stake.toFixed(2).replace(".", ",")} € · cote {show.bet.odds.toFixed(2).replace(".", ",")}
              </span>
              <b className={cn("data text-xl", won ? "text-pos" : "text-ink-2")}>{money(show.bet.profit)}</b>
            </div>
            <motion.span
              className={cn("pointer-events-none absolute right-3 top-4 select-none rounded-lg border-[3px] px-2.5 py-0.5 text-xl font-black uppercase tracking-[0.12em]", won ? "border-pos text-pos" : "border-neg/70 text-neg/80")}
              style={{ rotate: -14 }}
              initial={reduce ? false : { opacity: 0, scale: 2.6 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ type: "spring", stiffness: 520, damping: 18, delay: 0.45 }}
            >
              {won ? "Gagné" : "Perdu"}
            </motion.span>
            <p className="mt-5 text-center text-xl font-bold tracking-tight">{won ? "Bien joué !" : "Pas cette fois."}</p>
            {show.others.length > 0 && (
              <p className="mt-1 text-center text-sm text-ink-2">
                Et {show.others.length} autre{show.others.length > 1 ? "s" : ""} pari{show.others.length > 1 ? "s" : ""} réglé{show.others.length > 1 ? "s" : ""} · total {money(total)}
              </p>
            )}
            <button type="button" onClick={() => setShow(null)} className="mt-4 min-h-12 w-full rounded-2xl bg-surface-2 text-sm font-semibold">
              Continuer
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
