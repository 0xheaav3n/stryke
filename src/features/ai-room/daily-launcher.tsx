"use client";

import { useActionState, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { startDailyAction, type StartDebateState } from "@/server/actions/ai-room";
import { cn } from "@/lib/cn";

const SCOPES = [
  { id: "today", label: "Aujourd'hui" },
  { id: "tomorrow", label: "Demain" },
] as const;

/** Un bouton : l'application prend les matchs cotés de la journée choisie et l'analyste en sort l'analyse et le billet. */
export function DailyLauncher({ disabledReason }: { disabledReason: string | null }) {
  const [state, action, pending] = useActionState<StartDebateState, FormData>(startDailyAction, { ok: false, message: null });
  const [scope, setScope] = useState<(typeof SCOPES)[number]["id"]>("today");
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="scope" value={scope} />
      <div className="flex gap-2" role="radiogroup" aria-label="Période">
        {SCOPES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={scope === s.id}
            onClick={() => setScope(s.id)}
            className={cn("flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition-colors", scope === s.id ? "border-accent bg-accent/15 text-ink" : "border-line-strong text-ink-2 hover:text-ink")}
          >
            {s.label}
          </button>
        ))}
      </div>
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-ink-2">Pourquoi relancer ? (l&apos;analyse actuelle sera archivée « remplacée »)</span>
        <select name="reason" defaultValue="Nouvelles cotes" className="w-full rounded-xl border border-line-strong bg-surface-2 px-3 py-2.5 text-sm text-ink">
          <option>Nouvelles cotes</option>
          <option>Compositions officielles publiées</option>
          <option>Nouvelle information (blessure, actualité)</option>
          <option>Relancée à la demande</option>
        </select>
      </label>
      <button
        type="submit"
        disabled={pending || !!disabledReason}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3.5 text-sm font-semibold text-bg transition-opacity disabled:opacity-40"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        Relancer le billet du jour
      </button>
      {(disabledReason || state.message) && (
        <p role="status" className={cn("text-xs", state.ok ? "text-pos" : "text-ink-3")}>
          {disabledReason ?? state.message}
        </p>
      )}
    </form>
  );
}
