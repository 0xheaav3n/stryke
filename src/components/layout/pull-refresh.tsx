"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

const THRESHOLD = 72;
const MAX = 110;

/**
 * Tirer la page vers le bas (en haut de page, au doigt) pour la recharger : un ballon descend et tourne avec le geste,
 * tourne seul pendant la mise à jour, puis « À jour » s'affiche un instant. Fenêtre ouverte (story, menu) : rien.
 */
export function PullRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const was = useRef(false);
  const pullRef = useRef(0);
  const g = useRef<{ y: number; x: number; active: boolean } | null>(null);

  useEffect(() => {
    const onStart = (e: TouchEvent) => {
      if (window.scrollY > 0 || e.touches.length !== 1 || document.querySelector("[role=dialog], [aria-modal=true]")) return (g.current = null);
      g.current = { y: e.touches[0]!.clientY, x: e.touches[0]!.clientX, active: false };
    };
    const onMove = (e: TouchEvent) => {
      const s = g.current;
      if (!s) return;
      const dy = e.touches[0]!.clientY - s.y;
      const dx = Math.abs(e.touches[0]!.clientX - s.x);
      if (!s.active) {
        // geste vertical vers le bas seulement (pas un glissement d'une liste horizontale)
        if (dx > 12 && dx > dy) return (g.current = null);
        if (dy < 8) return;
        s.active = true;
      }
      const v = window.scrollY > 0 ? 0 : Math.min(MAX, Math.max(0, dy - 8) * 0.55);
      pullRef.current = v;
      setPull(v);
      if (v > 4) setShowCheck(false);
    };
    const onEnd = () => {
      const s = g.current;
      g.current = null;
      if (!s?.active) return;
      const p = pullRef.current;
      pullRef.current = 0;
      setPull(0);
      if (p >= THRESHOLD / 1.4) {
        navigator.vibrate?.(8);
        start(() => router.refresh());
      }
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  // fin de la mise à jour : « À jour » un instant
  useEffect(() => {
    if (pending) {
      was.current = true;
      return;
    }
    if (!was.current) return;
    was.current = false;
    setDone(true);
    setShowCheck(true);
    const t = setTimeout(() => setDone(false), 1400);
    return () => clearTimeout(t);
  }, [pending]);

  const ready = pull >= THRESHOLD / 1.4;
  const visible = pull > 4 || pending || done;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top)+64px)] z-40 flex justify-center lg:top-4"
      style={{ transform: `translateY(${pending || done ? 18 : pull * 0.6}px)`, opacity: visible ? 1 : 0, transition: pull ? "none" : "transform 300ms cubic-bezier(0.22,1,0.36,1), opacity 250ms" }}
    >
      {/* après la mise à jour, « À jour » reste affiché pendant qu'il s'efface (pas de retour du ballon) */}
      {done || (!pending && pull <= 4 && showCheck) ? (
        <span className="flex items-center gap-1.5 rounded-full border border-accent/40 bg-surface/95 px-3 py-1.5 text-xs font-semibold text-accent shadow-lg backdrop-blur">
          <Check className="size-3.5" strokeWidth={3} /> À jour · à l&apos;instant
        </span>
      ) : (
        <span className={cn("grid size-10 place-items-center rounded-full border bg-surface/95 shadow-lg backdrop-blur", ready || pending ? "border-accent/60" : "border-line")}>
          <svg viewBox="0 0 40 40" className="size-9" aria-label={pending ? "Mise à jour" : "Tire pour actualiser"}>
            <circle cx="20" cy="20" r="17" fill="none" stroke="var(--color-line)" strokeWidth="2.5" />
            <circle
              cx="20" cy="20" r="17" fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinecap="round"
              strokeDasharray={`${pending ? 40 : Math.min(1, pull / (THRESHOLD / 1.4)) * 106.8} 106.8`}
              transform="rotate(-90 20 20)"
              className={pending ? "origin-center animate-spin" : undefined}
            />
            <g style={{ transform: `rotate(${pending ? 0 : pull * 4}deg)`, transformOrigin: "20px 20px" }} className={pending ? "animate-spin" : undefined}>
              <circle cx="20" cy="20" r="9" fill="var(--color-ink)" />
              <path d="M20 15.2l3.6 2.6-1.4 4.2h-4.4l-1.4-4.2z" fill="var(--color-bg)" />
              <path d="M20 11v4.2M23.6 17.8l4-1.3M22.2 22l2.5 3.4M17.8 22l-2.5 3.4M16.4 17.8l-4-1.3" stroke="var(--color-bg)" strokeWidth="1.1" />
            </g>
          </svg>
        </span>
      )}
    </div>
  );
}
