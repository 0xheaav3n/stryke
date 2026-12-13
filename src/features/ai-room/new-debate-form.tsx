"use client";

import { useActionState, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Loader2, Sparkles } from "lucide-react";
import { startDebateAction, type StartDebateState } from "@/server/actions/ai-room";
import { cn } from "@/lib/cn";

export interface DebatableMatch {
  id: string;
  label: string;
  competition: string;
  kickoffLabel: string;
  dayLabel: string;
  quotes: number;
}

const MAX = 6;

/** Choix des matchs réels à mettre sur la table. Plusieurs matchs = combinés possibles. */
export function NewDebateForm({ matches, disabledReason }: { matches: DebatableMatch[]; disabledReason: string | null }) {
  const [state, action, pending] = useActionState<StartDebateState, FormData>(startDebateAction, { ok: false, message: null });
  const [picked, setPicked] = useState<string[]>([]);
  const [competition, setCompetition] = useState("");

  const competitions = useMemo(() => [...new Set(matches.map((m) => m.competition))].sort(), [matches]);
  const shown = matches.filter((m) => !competition || m.competition === competition);
  const days = useMemo(() => {
    const map = new Map<string, DebatableMatch[]>();
    for (const m of shown) map.set(m.dayLabel, [...(map.get(m.dayLabel) ?? []), m]);
    return [...map.entries()];
  }, [shown]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX ? p : [...p, id]));

  if (!matches.length) {
    return <p className="text-xs leading-relaxed text-ink-3">Aucun match à venir avec des cotes réelles. Synchronisez les données depuis le Match Center (cotes : ODDS_API_KEY requise).</p>;
  }

  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={competition} onChange={(e) => setCompetition(e.target.value)} className="field !w-auto !py-1.5 text-xs" aria-label="Compétition">
          <option value="">Toutes les compétitions</option>
          {competitions.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <span className="tabular text-[11px] text-ink-3">
          {picked.length}/{MAX} sélectionné{picked.length > 1 ? "s" : ""} · {picked.length > 1 ? "combinés possibles" : "1 match = paris simples"}
        </span>
      </div>

      <div className="max-h-[22rem] space-y-3 overflow-y-auto pr-1">
        {days.map(([day, list]) => (
          <div key={day}>
            <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-ink-3">{day}</p>
            <ul className="space-y-1">
              {list.map((m) => {
                const on = picked.includes(m.id);
                return (
                  <li key={m.id}>
                    <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition-colors", on ? "border-accent/50 bg-accent/10" : "border-line bg-surface hover:bg-surface-2")}>
                      <input type="checkbox" name="matchId" value={m.id} checked={on} onChange={() => toggle(m.id)} className="sr-only" />
                      <span className={cn("grid size-4 shrink-0 place-items-center rounded border", on ? "border-accent bg-accent text-bg" : "border-line-strong")}>{on && <Check className="size-3" />}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{m.label}</span>
                        <span className="block truncate text-[11px] text-ink-3">
                          {m.competition} · {m.kickoffLabel} · {m.quotes ? `${m.quotes} cotes réelles` : "sans cotes : analyse seule"}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <AnimatePresence>
        {state.message && !pending && (
          <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={cn("rounded-lg border px-3 py-2 text-xs", state.ok ? "border-pos/30 bg-pos/10 text-pos" : "border-neg/30 bg-neg/10 text-neg")} role="status">
            {state.message}
          </motion.p>
        )}
      </AnimatePresence>

      <button
        type="submit"
        disabled={!!disabledReason || pending || picked.length === 0}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-medium text-bg font-semibold transition-opacity disabled:opacity-40 sm:w-auto"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {picked.length > 1 ? `Lancer le débat sur ${picked.length} matchs` : "Lancer le débat"}
      </button>
      {disabledReason && <p className="text-[11px] text-ink-3">{disabledReason}</p>}
    </form>
  );
}
