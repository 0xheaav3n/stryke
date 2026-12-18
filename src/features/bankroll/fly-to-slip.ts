"use client";

import { animate } from "motion";

/**
 * Pastille qui part d'un pronostic touché et atterrit sur le compteur de « Mes paris » (onglet Lab), qui rebondit.
 * Rien si l'appareil réduit les animations ou si le compteur n'est pas visible.
 */
export function flyToSlip(from: Element, label: string) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = [...document.querySelectorAll<HTMLElement>("[data-slip-target]")].find((el) => el.offsetParent !== null && el.getBoundingClientRect().width > 0);
  if (!target) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const pill = document.createElement("div");
  pill.textContent = label;
  pill.setAttribute("aria-hidden", "true");
  Object.assign(pill.style, {
    position: "fixed",
    left: "0px",
    top: "0px",
    zIndex: "80",
    pointerEvents: "none",
    padding: "4px 10px",
    borderRadius: "999px",
    background: "var(--color-accent, #C5F368)",
    color: "var(--color-bg, #0b0d10)",
    font: "600 12px/1.2 var(--font-mono, ui-monospace, monospace)",
    boxShadow: "0 8px 24px rgba(197,243,104,0.35)",
    whiteSpace: "nowrap",
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(pill);
  const p = pill.getBoundingClientRect();
  pill.style.left = `${a.left + a.width / 2 - p.width / 2}px`;
  pill.style.top = `${a.top + a.height / 2 - p.height / 2}px`;
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  // trajectoire en arc : monte d'abord, puis plonge vers le compteur
  const lift = Math.min(-60, dy * 0.25 - 60);
  animate(
    pill,
    {
      x: [0, dx * 0.35, dx],
      y: [0, lift, dy],
      scale: [1, 1.1, 0.4],
      opacity: [1, 1, 0.2],
    },
    { duration: 0.75, ease: [0.5, 0, 0.75, 0.2], times: [0, 0.35, 1] },
  ).then(() => {
    pill.remove();
    animate(target, { scale: [1, 1.5, 0.9, 1] }, { duration: 0.45, ease: "easeOut" });
  });
}
