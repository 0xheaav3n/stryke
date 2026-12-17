"use client";

import { useEffect, useState } from "react";
import { ConsultantFace, type Consultant } from "./consultants";
import { useCalmMotion } from "@/lib/use-calm-motion";
import { cn } from "@/lib/cn";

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
