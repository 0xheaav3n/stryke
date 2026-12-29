"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { STRYKE_MARK_PATH } from "./stryke-logo";
import { APP_NAME, APP_SLOGAN } from "@/lib/config";

/**
 * Cinématique d'ouverture (≈ 2,5 s), une fois par session :
 *  1. les lignes du terrain se tracent (rond central, ligne médiane) ;
 *  2. les quatre pièces de l'emblème arrivent de leur côté et s'emboîtent, un halo lime s'allume ;
 *  3. le nom se resserre, la signature apparaît mot à mot ;
 *  4. le rideau se lève sur l'application.
 * Un toucher, un clic ou une touche la passe. Rien ne s'affiche si l'appareil demande moins d'animations :
 * le script `OPENING_GATE` (dans <head>) marque <html> avant le premier rendu, sans aucun flash.
 */

export const OPENING_KEY = "stryke-opening";
/** Dernier moment où l'application était ouverte (ms), gardé d'une session à l'autre. */
export const ACTIVE_KEY = "stryke-last-active";
/** En deçà, un relancement est un simple retour : le téléphone vient de remontrer la dernière capture de l'écran,
 *  rejouer la cinématique ferait apparaître l'accueil puis l'ouverture. */
export const RETURN_MS = 30 * 60_000;
/** Exécuté avant l'affichage : cinématique déjà vue dans cette session, retour récent, ou animations réduites → pas d'ouverture. */
export const OPENING_GATE = `try{var r=+localStorage.getItem("${ACTIVE_KEY}")||0;if(sessionStorage.getItem("${OPENING_KEY}")||Date.now()-r<${RETURN_MS}||matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("opening-done")}catch(e){document.documentElement.classList.add("opening-done")}`;

const EASE = [0.22, 1, 0.36, 1] as const;
const PIECES = STRYKE_MARK_PATH.split(/(?=M)/);
/** Direction d'arrivée de chaque pièce (haut-gauche, bas-gauche, bas-droite, haut-droite). */
const FROM = [
  { x: -26, y: -14 },
  { x: -22, y: 18 },
  { x: 26, y: 14 },
  { x: 22, y: -18 },
];
const TOTAL_MS = 2550;

export function Opening() {
  const [show, setShow] = useState(true);

  useEffect(() => {
    // déjà vue ou animations réduites : la feuille de style la masque déjà (display: none), rien à jouer
    if (document.documentElement.classList.contains("opening-done")) return;
    try {
      sessionStorage.setItem(OPENING_KEY, "1");
    } catch {
      /* navigation privée : la cinématique sera rejouée, sans gravité */
    }
    const end = () => setShow(false);
    const t = setTimeout(end, TOTAL_MS);
    window.addEventListener("keydown", end, { once: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", end);
    };
  }, []);

  useEffect(() => {
    if (!show) document.documentElement.classList.add("opening-done");
  }, [show]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="opening"
          className="opening fixed inset-0 z-[100] grid cursor-pointer place-items-center overflow-hidden bg-bg"
          aria-hidden
          onPointerDown={() => setShow(false)}
          exit={{ opacity: 0, transition: { duration: 0.55, ease: EASE } }}
        >
          {/* halo et grain */}
          <motion.div
            className="pointer-events-none absolute left-1/2 top-1/2 size-[140vmax] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--color-accent) 16%, transparent), transparent 70%)" }}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0, 1, 0.75], scale: [0.6, 1, 0.95] }}
            transition={{ duration: 1.6, delay: 0.55, ease: EASE }}
          />
          <div className="grain grain-blend pointer-events-none absolute inset-0" />

          {/* lignes du terrain */}
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice">
            <motion.line
              x1="0" y1="500" x2="1000" y2="500"
              stroke="var(--color-accent)" strokeWidth="1.2" vectorEffect="non-scaling-stroke"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 0.28 }}
              transition={{ duration: 1.1, ease: EASE }}
            />
            <motion.circle
              cx="500" cy="500" r="190"
              fill="none" stroke="var(--color-accent)" strokeWidth="1.2" vectorEffect="non-scaling-stroke"
              style={{ rotate: -90, transformOrigin: "500px 500px" }}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 0.22 }}
              transition={{ duration: 1.25, delay: 0.1, ease: EASE }}
            />
          </svg>

          {/* le rideau se lève : tout le contenu monte et se floute légèrement à la sortie */}
          <motion.div className="relative flex flex-col items-center" exit={{ y: -24, scale: 1.04, filter: "blur(6px)", transition: { duration: 0.5, ease: EASE } }}>
            <svg viewBox="0 0 100 100" className="size-24 overflow-visible sm:size-28">
              {PIECES.map((d, i) => (
                <motion.path
                  key={i}
                  d={d}
                  fill="var(--color-accent)"
                  initial={{ opacity: 0, x: FROM[i]!.x, y: FROM[i]!.y, filter: "blur(6px)" }}
                  animate={{ opacity: 1, x: 0, y: 0, filter: "blur(0px)" }}
                  transition={{ duration: 0.7, delay: 0.3 + i * 0.08, ease: EASE }}
                />
              ))}
            </svg>
            <motion.span
              className="mt-7 font-display text-2xl font-semibold uppercase leading-none text-ink sm:text-3xl"
              initial={{ opacity: 0, letterSpacing: "0.9em", filter: "blur(8px)" }}
              animate={{ opacity: 1, letterSpacing: "0.34em", filter: "blur(0px)" }}
              transition={{ duration: 0.9, delay: 0.85, ease: EASE }}
              style={{ marginRight: "-0.34em" }}
            >
              {APP_NAME}
            </motion.span>
            <span className="mt-4 flex gap-[0.6em] font-display text-[10px] uppercase tracking-[0.32em] text-ink-3 sm:text-[11px]">
              {APP_SLOGAN.split(" ").map((w, i) => (
                <motion.span
                  key={i}
                  initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  transition={{ duration: 0.5, delay: 1.35 + i * 0.09, ease: EASE }}
                >
                  {w}
                </motion.span>
              ))}
            </span>
            <motion.span
              className="mt-6 h-px w-24 origin-center bg-gradient-to-r from-transparent via-accent to-transparent"
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 0.8 }}
              transition={{ duration: 0.8, delay: 1.55, ease: EASE }}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
