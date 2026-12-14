"use client";

import { useActionState, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { startMatchAnalysisAction, type StartDebateState } from "@/server/actions/ai-room";
import { cn } from "@/lib/cn";

export interface AnalyzableMatch {
  id: string;
  label: string;
  competition: string;
  kickoff: string;
  ideas: { value: string; label: string }[];
}

const WHEN = new Intl.DateTimeFormat("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

/** « Analyser un match » : choisir un match à venir et, si on veut, son idée de pari. */
export function MatchAnalysisForm({ matches, initialMatch, disabledReason }: { matches: AnalyzableMatch[]; initialMatch: string | null; disabledReason: string | null }) {
  const [state, action, pending] = useActionState<StartDebateState, FormData>(startMatchAnalysisAction, { ok: false, message: null });
  const [matchId, setMatchId] = useState(initialMatch && matches.some((m) => m.id === initialMatch) ? initialMatch : (matches[0]?.id ?? ""));
  const [idea, setIdea] = useState("");
  const current = useMemo(() => matches.find((m) => m.id === matchId) ?? null, [matches, matchId]);
  if (!matches.length) return <p className="text-sm text-ink-2">Aucun match à venir avec des cotes dans les 48 prochaines heures.</p>;
  const missed = !!initialMatch && !matches.some((m) => m.id === initialMatch);
  const field = "w-full rounded-xl border border-line-strong bg-surface-2 px-3 py-2.5 text-sm text-ink";
  return (
    <form action={action} className="space-y-3">
      {missed && <p className="rounded-lg border border-warn/30 bg-warn/[0.06] px-3 py-2 text-xs text-warn">Ce match a déjà commencé ou n&apos;a pas de cote : il ne peut plus être analysé. Choisis-en un autre.</p>}
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-ink-2">Match</span>
        <select
          name="matchId"
          value={matchId}
          onChange={(e) => {
            setMatchId(e.target.value);
            setIdea("");
          }}
          className={field}
        >
          {matches.map((m) => (
            <option key={m.id} value={m.id}>
              {WHEN.format(new Date(m.kickoff))} · {m.label} ({m.competition})
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-ink-2">Mon idée de pari (facultatif)</span>
        <select name="idea" value={idea} onChange={(e) => setIdea(e.target.value)} className={field}>
          <option value="">Pas d&apos;idée : l&apos;analyste cherche l&apos;angle</option>
          {current?.ideas.map((i) => (
            <option key={i.value} value={i.value}>
              {i.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        disabled={pending || !!disabledReason || !matchId}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-bg transition-opacity disabled:opacity-40"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
        Analyser ce match
      </button>
      {(disabledReason || state.message) && <p className={cn("text-xs", state.ok ? "text-pos" : "text-ink-3")}>{disabledReason ?? state.message}</p>}
    </form>
  );
}
