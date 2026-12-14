"use client";

import { useReducedMotion } from "motion/react";
import { AgentCharacter } from "./agent-character";
import { ROLE } from "./chat-text";
import { cn } from "@/lib/cn";

export interface Consultant {
  id: string;
  name: string;
  accent: string;
}

/** Portrait rond d'un consultant (avatar des messages) ; la bouche bouge quand il parle. */
export function ConsultantFace({ c, speaking = false, size = 36 }: { c: Consultant; speaking?: boolean; size?: number }) {
  const reduce = !!useReducedMotion();
  return (
    <span
      className="relative block shrink-0 overflow-hidden rounded-full border"
      style={{ width: size, height: size, borderColor: speaking ? c.accent : `${c.accent}55`, background: `radial-gradient(circle at 50% 30%, ${c.accent}33, #111316 75%)` }}
      aria-hidden
    >
      <AgentCharacter id={c.id} accent={c.accent} speaking={speaking} addressed={false} lookAt={0} blinkDelay={c.id.length * 0.7} reduceMotion={reduce} face />
    </span>
  );
}

/** La table des consultants : les cinq personnages, celui qui parle mis en avant. */
export function ConsultantsTable({ agents, speakingId }: { agents: Consultant[]; speakingId?: string | null }) {
  const reduce = !!useReducedMotion();
  return (
    <div className="grid grid-cols-5 gap-1.5 sm:gap-3">
      {agents.map((a, i) => {
        const speaking = speakingId === a.id;
        return (
          <div key={a.id} className={cn("min-w-0 text-center transition-opacity", speakingId && !speaking && "opacity-60")}>
            <div className="mx-auto max-w-[92px]">
              <AgentCharacter id={a.id} accent={a.accent} speaking={speaking} addressed={false} lookAt={0} blinkDelay={i * 1.3} reduceMotion={reduce} />
            </div>
            <p className="mt-1 truncate text-[11px] font-semibold" style={{ color: a.accent }}>
              {a.name}
            </p>
            <p className="truncate text-[10px] text-ink-3">{ROLE[a.id] ?? ""}</p>
          </div>
        );
      })}
    </div>
  );
}
