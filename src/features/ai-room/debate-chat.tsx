"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useCalmMotion } from "@/lib/use-calm-motion";
import { Ban, Check, RefreshCw, ShieldAlert, X } from "lucide-react";
import { ConsultantFace, ConsultantsTable } from "./consultants";
import { FicheCard, readFiche } from "./fiche-card";
import { cn } from "@/lib/cn";
import { ROLE, parseMessage, type Vote } from "./chat-text";

export interface ChatAgent {
  id: string;
  name: string;
  accent: string;
}
export interface ChatMessage {
  id: string;
  agentId: string;
  stance: string;
  content: string;
}

const VOTES_SHOWN = 3;

function VoteRow({ v }: { v: Vote }) {
  const pos = v.kind === "POUR";
  return (
    <li className="flex items-start gap-2 text-[13px] leading-snug">
      <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full", pos ? "bg-pos/15 text-pos" : v.kind === "REEVALUER" ? "bg-warn/15 text-warn" : "bg-neg/15 text-neg")}>
        {pos ? (
          <Check className="size-3" strokeWidth={3} />
        ) : v.kind === "VETO" ? (
          <ShieldAlert className="size-3" />
        ) : v.kind === "ANNULER" ? (
          <Ban className="size-3" strokeWidth={2.5} />
        ) : v.kind === "REEVALUER" ? (
          <RefreshCw className="size-2.5" strokeWidth={3} />
        ) : (
          <X className="size-3" strokeWidth={3} />
        )}
      </span>
      <span className="min-w-0">
        <span className="font-medium text-ink">{v.pick}</span>
        {v.odds && <span className="data text-ink-3"> · {v.odds}</span>}
        {v.kind === "VETO" && <span className="text-neg"> · veto</span>}
        {v.kind === "ANNULER" && <span className="font-medium text-neg"> · à annuler</span>}
        {v.kind === "REEVALUER" && <span className="font-medium text-warn"> · à réévaluer</span>}
        <span className="text-ink-2"> — {v.reason}</span>
      </span>
    </li>
  );
}

function Author({ m, agent, label }: { m: ChatMessage; agent: ChatAgent | undefined; label?: string }) {
  return (
    <p className="mb-1 text-[11px] text-ink-3">
      <span className="font-semibold" style={{ color: agent?.accent }}>
        {agent?.name ?? m.agentId}
      </span>{" "}
      · {label ?? ROLE[m.agentId] ?? ""}
    </p>
  );
}

const face = (id: string, agent: ChatAgent | undefined) => ({ id, name: agent?.name ?? id, accent: agent?.accent ?? "#888" });

function Bubble({ m, agent }: { m: ChatMessage; agent: ChatAgent | undefined }) {
  const [open, setOpen] = useState(false);
  const fiche = readFiche(m.content);
  if (fiche || m.content.startsWith("[[scan]]")) {
    if (!fiche) return null;
    return (
      <div className="flex items-start gap-2.5">
        <ConsultantFace c={face(m.agentId, agent)} />
        <div className="min-w-0 flex-1">
          <Author m={m} agent={agent} label="sa fiche d'analyse" />
          <FicheCard f={fiche} />
        </div>
      </div>
    );
  }
  const { head, points, votes, notes } = parseMessage(m.content);
  const chair = m.agentId === "CHAIRMAN";
  const shown = open ? votes : votes.slice(0, VOTES_SHOWN);
  return (
    <div className="flex items-start gap-2.5">
      <ConsultantFace c={face(m.agentId, agent)} />
      <div className="min-w-0 flex-1">
        <Author m={m} agent={agent} />
        <div className={cn("rounded-2xl rounded-tl-md border px-3.5 py-2.5", chair ? "border-accent/30 bg-accent/[0.07]" : "border-line bg-surface-2/60")}>
          <p className="text-sm leading-snug text-ink">{head}</p>
          {points.length > 0 && !chair && <p className="mt-1 text-[13px] leading-snug text-ink-2">{points[0]}</p>}
          {chair && points.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {(open || points.length <= 1 ? points : []).map((p, i) => (
                <li key={i} className="text-[13px] leading-snug text-ink-2">
                  {p}
                </li>
              ))}
            </ul>
          )}
          {chair && points.length > 1 && (
            <button onClick={() => setOpen(!open)} className="mt-1.5 text-[11px] text-ink-3 underline-offset-2 hover:text-ink hover:underline">
              {open ? "Réduire" : "Voir le détail de la décision"}
            </button>
          )}
          {votes.length > 0 && (
            <ul className="mt-2 space-y-1.5 border-t border-line/70 pt-2">
              {shown.map((v, i) => (
                <VoteRow key={i} v={v} />
              ))}
            </ul>
          )}
          {votes.length > VOTES_SHOWN && (
            <button onClick={() => setOpen(!open)} className="mt-1.5 text-[11px] text-ink-3 underline-offset-2 hover:text-ink hover:underline">
              {open ? "Réduire" : `+ ${votes.length - VOTES_SHOWN} autre${votes.length - VOTES_SHOWN > 1 ? "s" : ""} avis`}
            </button>
          )}
          {notes.length > 0 && <p className="mt-2 text-[11px] leading-snug text-ink-3">{notes.join(" ")}</p>}
        </div>
      </div>
    </div>
  );
}

/**
 * La discussion du Lab, comme une conversation : une bulle par spécialiste, son argument en une phrase,
 * puis ses avis (pour / contre) sur les paris. Le Chairman conclut.
 */
export function DebateChat({ agents, messages, thinkingAgentId, table = false }: { agents: ChatAgent[]; messages: ChatMessage[]; thinkingAgentId?: string | null; table?: boolean }) {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const reduce = useCalmMotion();
  const thinking = thinkingAgentId ? byId.get(thinkingAgentId) : undefined;
  return (
    <div className="space-y-4">
      {table && (
        <div className="rounded-2xl border border-line bg-surface-2/40 px-2 pb-2 pt-1">
          <ConsultantsTable agents={agents} speakingId={thinkingAgentId} />
        </div>
      )}
      <AnimatePresence initial={false}>
        {messages.map((m) => (
          <motion.div key={m.id} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
            <Bubble m={m} agent={byId.get(m.agentId)} />
          </motion.div>
        ))}
      </AnimatePresence>
      {thinking && (
        <div className="flex items-center gap-2.5" aria-live="polite">
          <ConsultantFace c={thinking} speaking />
          <span className="inline-flex items-center gap-1 rounded-2xl rounded-tl-md border border-line bg-surface-2/60 px-3 py-2 text-xs text-ink-3">
            {thinking.name} écrit
            <span className="inline-flex gap-0.5">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1 animate-pulse rounded-full bg-ink-3" style={{ animationDelay: `${i * 150}ms` }} />
              ))}
            </span>
          </span>
        </div>
      )}
      {!messages.length && !thinking && <p className="text-xs text-ink-3">La discussion démarre…</p>}
    </div>
  );
}
