"use client";

import { useEffect, useState } from "react";
import { animate, motion, useReducedMotion } from "motion/react";

const SEEN = "stryke-billet-revealed";
export type RevealMode = "pending" | "play" | "still";

/**
 * Le billet ne s'imprime qu'une fois : à sa première ouverture (en général à midi), au moment où il entre à l'écran
 * (sur téléphone il est sous le bilan : sans ça l'impression se jouerait hors de vue). Ensuite, et si l'appareil
 * réduit les animations, il s'affiche directement. « pending » : le billet reste masqué le temps de lire l'appareil,
 * puis tant qu'il n'est pas visible, pour ne pas le montrer puis le rejouer.
 */
export function useBilletReveal(
  debateId: string,
  ref: React.RefObject<Element | null>,
): RevealMode {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<RevealMode>("pending");
  useEffect(() => {
    let seen = true;
    try {
      seen = localStorage.getItem(SEEN) === debateId;
    } catch {
      /* stockage indisponible : pas d'animation */
    }
    const el = ref.current;
    if (reduce || seen || !el || typeof IntersectionObserver === "undefined") {
      const id = requestAnimationFrame(() => setMode("still"));
      return () => cancelAnimationFrame(id);
    }
    const io = new IntersectionObserver(
      (entries) => {
        // qu'il soit vraiment sous les yeux : 60 % du billet, ou la moitié de l'écran s'il est plus grand
        const inView = entries.some(
          (e) =>
            e.isIntersecting &&
            (e.intersectionRatio >= 0.6 ||
              e.intersectionRect.height >= window.innerHeight * 0.5),
        );
        if (!inView) return;
        io.disconnect();
        try {
          localStorage.setItem(SEEN, debateId);
        } catch {
          /* rien */
        }
        setMode("play");
      },
      { threshold: [0.2, 0.4, 0.6, 0.8, 1] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [debateId, reduce, ref]);
  return mode;
}

export const EASE = [0.22, 1, 0.36, 1] as const;
/** Délai de la ligne `i` du billet : le ticket se déroule d'abord, puis les pronostics montent un à un. */
export const rowDelay = (i: number) => 0.45 + i * 0.14;

/**
 * Le ticket qui sort de l'imprimante : il se déroule de haut en bas. Les éléments animés se remontent quand le mode
 * change (clé = mode) : l'état de départ masqué ne s'applique qu'à l'impression.
 */
export function TicketPaper({
  mode,
  children,
  className,
}: {
  mode: RevealMode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      key={mode}
      className={className}
      style={{ visibility: mode === "pending" ? "hidden" : undefined }}
      initial={
        mode === "play"
          ? { clipPath: "inset(0% 0% 100% 0% round 24px)", y: -12 }
          : false
      }
      animate={{ clipPath: "inset(0% 0% 0% 0% round 24px)", y: 0 }}
      transition={{ duration: 0.75, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/** Ligne de pronostic qui monte en sortant du flou. */
export function RevealRow({
  mode,
  index,
  children,
}: {
  mode: RevealMode;
  index: number;
  children: React.ReactNode;
}) {
  return (
    <motion.li
      initial={
        mode === "play" ? { opacity: 0, y: 16, filter: "blur(8px)" } : false
      }
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.6, ease: EASE, delay: rowDelay(index) }}
    >
      {children}
    </motion.li>
  );
}

/** Cote qui défile de 1,00 jusqu'à sa valeur, au moment où sa ligne apparaît. */
export function OddsRoll({
  mode,
  index,
  text,
}: {
  mode: RevealMode;
  index: number;
  text: string;
}) {
  const m = /(\d+),(\d{2})/.exec(text);
  const target = m ? Number(`${m[1]}.${m[2]}`) : null;
  const prefix = m ? text.slice(0, m.index) : "";
  // le composant est remonté quand le mode change : la valeur de départ suit le mode
  const [shown, setShown] = useState(
    mode === "play" && target !== null ? `${prefix}1,00` : text,
  );
  useEffect(() => {
    if (mode !== "play" || target === null) return;
    const c = animate(1, target, {
      duration: 0.8,
      delay: rowDelay(index) + 0.15,
      ease: EASE,
      onUpdate: (v) => setShown(`${prefix}${v.toFixed(2).replace(".", ",")}`),
      onComplete: () => setShown(text),
    });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  return (
    <span className="tabular" aria-label={text}>
      <span aria-hidden>{mode === "play" ? shown : text}</span>
    </span>
  );
}

/** Badge de confiance : il s'allume en dernier ; « forte » garde un bref halo. */
export function BadgeIn({
  mode,
  index,
  strong,
  children,
}: {
  mode: RevealMode;
  index: number;
  strong: boolean;
  children: React.ReactNode;
}) {
  const delay = rowDelay(index) + 0.55;
  return (
    <motion.span
      className="inline-flex rounded-full"
      initial={mode === "play" ? { opacity: 0, scale: 0.6 } : false}
      animate={
        mode === "play" && strong
          ? {
              opacity: 1,
              scale: [0.6, 1.12, 1],
              boxShadow: [
                "0 0 0 0px rgba(61,214,140,0)",
                "0 0 0 6px rgba(61,214,140,0.28)",
                "0 0 0 0px rgba(61,214,140,0)",
              ],
            }
          : { opacity: 1, scale: 1 }
      }
      transition={{ duration: 0.7, ease: EASE, delay }}
    >
      {children}
    </motion.span>
  );
}
