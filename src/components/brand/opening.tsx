"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { STRYKE_MARK_PATH } from "./stryke-logo";
import { APP_NAME } from "@/lib/config";

/**
 * Cinématique d'ouverture (≈ 2,3 s), au premier lancement du jour :
 *  1. elle part exactement de l'écran de lancement du téléphone (fond sombre, emblème lime au centre, même taille) ;
 *  2. l'emblème s'ouvre et se referme pendant que le terrain se trace autour ;
 *  3. il monte, le nom se resserre dessous, puis la phrase du jour (pronos validés la veille, matchs du jour) ;
 *  4. l'emblème file se poser à sa place dans l'en-tête pendant que le voile s'efface sur l'accueil.
 * Un toucher, un clic ou une touche la passe. Rien ne s'affiche si elle a déjà été jouée aujourd'hui, si l'on revient
 * dans l'application peu après l'avoir quittée, ou si l'appareil demande moins d'animations : le script
 * `OPENING_GATE` (dans <head>) marque <html> avant le premier rendu, sans aucun flash.
 */

export const OPENING_KEY = "stryke-opening";
/** Jour (heure de Paris) où la cinématique a été jouée pour la dernière fois. */
export const OPENING_DAY_KEY = "stryke-opening-day";
/** Dernier moment où l'application était ouverte (ms), gardé d'une session à l'autre. */
export const ACTIVE_KEY = "stryke-last-active";
/** En deçà, un relancement est un simple retour : le téléphone vient de remontrer la dernière capture de l'écran,
 *  rejouer la cinématique ferait apparaître l'accueil puis l'ouverture. */
export const RETURN_MS = 30 * 60_000;
const PARIS_DAY = `new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Paris"}).format(new Date())`;
/** Exécuté avant l'affichage : déjà jouée (session ou jour), retour récent, ou animations réduites → pas d'ouverture. */
export const OPENING_GATE = `try{var r=+localStorage.getItem("${ACTIVE_KEY}")||0;if(sessionStorage.getItem("${OPENING_KEY}")||localStorage.getItem("${OPENING_DAY_KEY}")===${PARIS_DAY}||Date.now()-r<${RETURN_MS}||matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("opening-done")}catch(e){document.documentElement.classList.add("opening-done")}`;

const EASE = [0.22, 1, 0.36, 1] as const;
const PIECES = STRYKE_MARK_PATH.split(/(?=M)/);
/** Ouverture de chaque pièce (haut-gauche, bas-gauche, bas-droite, haut-droite), en unités de l'emblème. */
const OUT = [
  { x: -7, y: -4 },
  { x: -6, y: 5 },
  { x: 7, y: 4 },
  { x: 6, y: -5 },
];
/** Couleur de l'emblème sur l'écran de lancement (fond : .opening dans globals.css), quel que soit le thème. */
const LIME = "#c5f368";
/** Taille de l'emblème sur l'écran de lancement (px CSS) */
const MARK_PX = 127;
const LIFT = 64;
const LEAVE_AT = 2100;
const LEAVE_MS = 650;

type Target = { x: number; y: number; scale: number } | null;

/** Emblème de l'en-tête visible à l'écran : là où l'emblème de l'ouverture vient se poser. */
function headerMark(): Target {
  const el = [...document.querySelectorAll<HTMLElement>("[data-brand-mark]")].find((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight;
  });
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2 - window.innerWidth / 2, y: r.top + r.height / 2 - window.innerHeight / 2, scale: r.width / MARK_PX };
}

export function Opening() {
  const [show, setShow] = useState(true);
  const [leave, setLeave] = useState<{ target: Target } | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const playing = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    // déjà jouée ou animations réduites : la feuille de style la masque déjà (display: none), rien à jouer
    if (root.classList.contains("opening-done")) return;
    playing.current = true;
    root.classList.add("opening-playing");
    try {
      sessionStorage.setItem(OPENING_KEY, "1");
      localStorage.setItem(OPENING_DAY_KEY, new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date()));
    } catch {
      /* navigation privée : la cinématique sera rejouée, sans gravité */
    }
    // phrase du jour : seulement si elle arrive à temps (connexion requise, sinon rien)
    const ctrl = new AbortController();
    const late = setTimeout(() => ctrl.abort(), 1500);
    fetch("/api/opening", { signal: ctrl.signal, credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { line?: string | null } | null) => d?.line && setLine(d.line))
      .catch(() => {});
    const go = () => setLeave((l) => l ?? { target: headerMark() });
    const t = setTimeout(go, LEAVE_AT);
    window.addEventListener("keydown", go, { once: true });
    return () => {
      ctrl.abort();
      clearTimeout(late);
      clearTimeout(t);
      window.removeEventListener("keydown", go);
    };
  }, []);

  // départ : le fond s'efface sur l'accueil pendant que l'emblème file vers l'en-tête ; ensuite seulement la page est « ouverte »
  useEffect(() => {
    if (!leave) return;
    const t = setTimeout(() => setShow(false), LEAVE_MS);
    return () => clearTimeout(t);
  }, [leave]);

  useEffect(() => {
    if (show || !playing.current) return;
    const root = document.documentElement;
    root.classList.add("opening-done");
    root.classList.remove("opening-playing");
  }, [show]);

  const target = leave?.target;
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="opening"
          // fond : posé par la feuille de style (.opening), peint dès le premier affichage ; effacé au départ (.opening-leave)
          className={`opening fixed inset-0 z-[100] cursor-pointer overflow-hidden${leave ? " opening-leave" : ""}`}
          style={{ pointerEvents: leave ? "none" : undefined }}
          aria-hidden
          onPointerDown={() => setLeave((l) => l ?? { target: headerMark() })}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
        >
          {/* halo, grain et lignes du terrain */}
          <motion.div animate={{ opacity: leave ? 0 : 1 }} transition={{ duration: 0.35 }} className="pointer-events-none absolute inset-0">
            <motion.div
              className="absolute left-1/2 top-1/2 size-[140vmax] -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ background: `radial-gradient(closest-side, color-mix(in oklab, ${LIME} 16%, transparent), transparent 70%)` }}
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: [0, 1, 0.75], scale: [0.5, 1, 0.95] }}
              transition={{ duration: 1.6, delay: 0.3, ease: EASE }}
            />
            <div className="grain grain-blend absolute inset-0" />
            <svg className="absolute inset-0 size-full" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice">
              <motion.line
                x1="0" y1="500" x2="1000" y2="500"
                stroke={LIME} strokeWidth="1.2" vectorEffect="non-scaling-stroke"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 0.26 }}
                transition={{ duration: 1.1, delay: 0.35, ease: EASE }}
              />
              <motion.circle
                cx="500" cy="500" r="190"
                fill="none" stroke={LIME} strokeWidth="1.2" vectorEffect="non-scaling-stroke"
                style={{ rotate: -90, transformOrigin: "500px 500px" }}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 0.2 }}
                transition={{ duration: 1.25, delay: 0.4, ease: EASE }}
              />
            </svg>
          </motion.div>

          {/* l'emblème : à la place exacte de celui de l'écran de lancement, puis vers l'en-tête */}
          <div className="absolute left-1/2 top-1/2" style={{ width: MARK_PX, height: MARK_PX, marginLeft: -MARK_PX / 2, marginTop: -MARK_PX / 2 }}>
            <motion.svg
              viewBox="0 0 100 100"
              className="size-full overflow-visible"
              initial={{ x: 0, y: 0, scale: 1 }}
              animate={
                leave
                  ? target
                    ? { x: target.x, y: target.y, scale: target.scale, opacity: 1 }
                    : { y: -LIFT - 30, scale: 0.9, opacity: 0 }
                  : { x: 0, y: -LIFT, scale: 0.86 }
              }
              transition={leave ? { duration: LEAVE_MS / 1000, ease: EASE } : { duration: 0.8, delay: 0.95, ease: EASE }}
            >
              {PIECES.map((d, i) => (
                <motion.path
                  key={i}
                  d={d}
                  fill={LIME}
                  animate={{ x: [0, OUT[i]!.x, 0], y: [0, OUT[i]!.y, 0] }}
                  transition={{ duration: 0.75, delay: 0.3 + i * 0.05, times: [0, 0.45, 1], ease: EASE }}
                />
              ))}
            </motion.svg>
          </div>

          {/* le nom et la phrase du jour, sous l'emblème */}
          <motion.div
            className="absolute inset-x-0 top-1/2 flex flex-col items-center px-6 text-center"
            style={{ marginTop: MARK_PX / 2 - LIFT + 22 }}
            animate={leave ? { opacity: 0, y: -10, filter: "blur(4px)" } : { opacity: 1 }}
            transition={{ duration: 0.3 }}
          >
            <motion.span
              className="font-display text-2xl font-semibold uppercase leading-none"
              style={{ color: "#f4f4f5", marginRight: "-0.34em" }}
              initial={{ opacity: 0, letterSpacing: "0.9em", filter: "blur(8px)" }}
              animate={{ opacity: 1, letterSpacing: "0.34em", filter: "blur(0px)" }}
              transition={{ duration: 0.85, delay: 1.1, ease: EASE }}
            >
              {APP_NAME}
            </motion.span>
            <motion.span
              className="mt-4 h-px w-24 bg-gradient-to-r from-transparent to-transparent"
              style={{ backgroundImage: `linear-gradient(90deg, transparent, ${LIME}, transparent)` }}
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 0.8 }}
              transition={{ duration: 0.7, delay: 1.35, ease: EASE }}
            />
            {line && (
              <motion.span
                className="mt-4 text-[13px] font-semibold"
                style={{ color: LIME }}
                initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.5, delay: 1.45, ease: EASE }}
              >
                {line}
              </motion.span>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
