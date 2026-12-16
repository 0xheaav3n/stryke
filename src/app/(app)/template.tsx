"use client";

import { motion } from "motion/react";

/** Transition entre les pages : le contenu monte et se précise (≈ 0,4 s). Rejoué à chaque navigation. */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10, filter: "blur(4px)" }}
      // en fin d'animation, plus de filtre ni de transformation : un « position: fixed » de la page (bulletin, panneaux)
      // resterait sinon prisonnier de ce conteneur
      animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none", transform: "none" } }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
