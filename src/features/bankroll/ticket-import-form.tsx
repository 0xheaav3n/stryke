"use client";

import { useActionState, useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { importTicketsAction, type ActionState } from "@/server/actions/bankroll";
import { cn } from "@/lib/cn";

const EXAMPLE = `Combiné · 17/12 18:20 · mise 10,00 · gains 22,30
Ajax – Getafe · Nombre de buts · Plus de 1,5 · 1,09 · gagné
Lugano – Saint-Trond · Résultat · Lugano · 2,05 · gagné

Simple · 18/12 · mise 2
Lens – Brest · Les 2 équipes marquent · Oui · 1,70`;

/** Colle un ou plusieurs tickets du bookmaker ; ils rejoignent la bankroll avec leurs gains réels (boost compris). */
export function TicketImportForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(importTicketsAction, { ok: false, message: null });
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state.ok && area.current) area.current.value = "";
  }, [state]);
  return (
    <form action={action} className="space-y-2">
      <textarea
        ref={area}
        name="tickets"
        rows={7}
        defaultValue={state.ok ? "" : state.values?.tickets}
        placeholder={EXAMPLE}
        spellCheck={false}
        className="field min-h-40 w-full font-mono text-xs leading-relaxed"
      />
      <p className="text-[11px] leading-relaxed text-ink-3">
        Un ticket par bloc. En-tête : « Combiné » ou « Simple », date, mise, gains si réglé. Puis une ligne par sélection :
        match · pari · choix · cote · gagné / perdu / remboursé (rien = en attente). Les gains comptés sont ceux du ticket,
        boost compris. Freebet : écrivez « Combiné freebet » ou « Simple freebet » et ses gains sans la mise offerte.
      </p>
      {state.message && (
        <p role="status" className={cn("whitespace-pre-line text-xs", state.ok ? "text-pos" : "text-neg")}>
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary inline-flex min-h-11 items-center gap-2 px-4 text-sm">
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
        Importer
      </button>
    </form>
  );
}
