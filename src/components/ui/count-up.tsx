"use client";

import { useEffect, useRef, useState } from "react";
import { animate, useInView, useReducedMotion } from "motion/react";

/**
 * Chiffre qui défile jusqu'à sa valeur à son apparition (≈ 0,9 s), en gardant le format affiché
 * (« 1 000,00 € », « +12,4 % », « 7/12 »…) : seul le premier nombre du texte est animé.
 * Le texte final est toujours exactement celui reçu ; rien n'est animé si l'appareil réduit les animations.
 */
const NUM = /[-+−]?\d[\d\s\u00a0\u202f.]*(?:,\d+)?/;

function parse(text: string) {
  const m = NUM.exec(text);
  if (!m) return null;
  const raw = m[0].trimEnd();
  const decimals = raw.includes(",") ? raw.split(",")[1]!.length : 0;
  const grouped = /[\s\u00a0\u202f.]\d{3}/.test(raw);
  const value = Number(raw.replace(/[\s\u00a0\u202f.]/g, "").replace(",", ".").replace("−", "-"));
  if (!Number.isFinite(value)) return null;
  return { value, decimals, grouped, sign: /^[+]/.test(raw), start: m.index, end: m.index + raw.length };
}

export function CountUp({ value }: { value: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-10% 0px" });
  const reduce = useReducedMotion();
  const p = parse(value);
  const [shown, setShown] = useState<string>(value);

  useEffect(() => {
    if (!p || reduce || !inView || Math.abs(p.value) < 1e-9) return;
    const fmt = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: p.decimals, maximumFractionDigits: p.decimals, useGrouping: p.grouped });
    const controls = animate(0, p.value, {
      duration: 0.9,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setShown(`${value.slice(0, p.start)}${p.sign && v >= 0 ? "+" : ""}${fmt.format(v)}${value.slice(p.end)}`),
      onComplete: () => setShown(value),
    });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, value, reduce]);

  return (
    <span ref={ref} className="tabular" aria-label={value}>
      <span aria-hidden>{shown}</span>
    </span>
  );
}
