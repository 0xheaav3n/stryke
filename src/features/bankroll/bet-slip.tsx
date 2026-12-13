"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Layers, Loader2, Plus, X } from "lucide-react";
import { createBetAction, type ActionState } from "@/server/actions/bankroll";
import { MARKETS } from "./constants";
import { impliedProbability, totalOdds } from "./combo";
import { slip, useSlip, type SlipLeg } from "./slip-store";
import { formatMoney, formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";

export interface MatchOption {
  id: string;
  label: string;
  competition: string;
  isDemo: boolean;
  odds: { market: string; selection: string; price: number }[];
}

export interface SlipPrefill {
  /** Remplace le bulletin (suggestion d'agent). */
  replaceWith?: Omit<SlipLeg, "key">[];
  /** Ajoute une sélection (cote touchée sur une fiche de match). */
  add?: Omit<SlipLeg, "key">;
  /** Pré-sélectionne un match dans l'ajout manuel. */
  matchId?: string;
  agentId?: string;
  suggestionId?: string;
  note?: string;
  /** Identifiant de la demande, pour ne l'appliquer qu'une fois. */
  token?: string;
}

const initial: ActionState = { ok: false, message: null };

export function BetSlip({
  matches,
  agents,
  prefill,
  available,
}: {
  matches: MatchOption[];
  agents: { id: string; name: string }[];
  prefill: SlipPrefill;
  available: number;
}) {
  const legs = useSlip();
  const [state, action, pending] = useActionState(createBetAction, initial);
  const [adderMatch, setAdderMatch] = useState(prefill.matchId ?? "");
  const [manual, setManual] = useState({ market: "1X2", selection: "", odds: "" });
  const [stake, setStake] = useState("");
  const [adderError, setAdderError] = useState<string | null>(null);

  // Applique une seule fois la demande venue de l'URL (suggestion, cote touchée).
  useEffect(() => {
    if (!prefill.token) return;
    const k = `far-applied-${prefill.token}`;
    if (sessionStorage.getItem(k)) return;
    sessionStorage.setItem(k, "1");
    if (prefill.replaceWith) slip.replace(prefill.replaceWith);
    else if (prefill.add) slip.add(prefill.add);
  }, [prefill]);

  useEffect(() => {
    if (state.ok) slip.clear();
  }, [state]);

  const match = matches.find((m) => m.id === adderMatch);
  const total = totalOdds(legs);
  const implied = legs.length ? impliedProbability(legs) : null;
  const stakeNum = Number(stake.replace(",", "."));
  const potential = Number.isFinite(stakeNum) && stakeNum > 0 ? stakeNum * total : null;

  const addFromMatch = (o: { market: string; selection: string; price: number }) => {
    if (!match) return;
    slip.add({ matchId: match.id, matchLabel: match.label.split(" · ")[0], competition: match.competition, market: o.market, selection: o.selection, odds: o.price });
  };
  const addManual = () => {
    const odds = Number(manual.odds.replace(",", "."));
    if (!manual.selection.trim()) return setAdderError("Indiquez la sélection.");
    if (!Number.isFinite(odds) || odds < 1.01 || odds > 1000) return setAdderError("Cote entre 1,01 et 1000.");
    if (!match) return setAdderError("Choisissez un match.");
    setAdderError(null);
    slip.add({ matchId: match.id, matchLabel: match.label.split(" · ")[0], competition: match.competition, market: manual.market, selection: manual.selection.trim(), odds });
    setManual({ ...manual, selection: "", odds: "" });
  };

  const legsJson = useMemo(
    () => JSON.stringify(legs.map(({ matchId, matchLabel, competition, market, selection, odds }) => ({ matchId, matchLabel, competition, market, selection, odds }))),
    [legs],
  );
  const v = state.ok ? {} : state.values ?? {};

  return (
    <div className="space-y-4">
      {prefill.note && <p className="rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-xs text-ink-2">{prefill.note}</p>}

      {/* Ajout de sélections */}
      <div className="rounded-xl border border-line bg-surface-2/50 p-3">
        <p className="mb-2 text-xs font-medium text-ink-2">Ajouter une sélection</p>
        <select value={adderMatch} onChange={(e) => setAdderMatch(e.target.value)} className="field" aria-label="Match">
          <option value="">— Choisir un match —</option>
          {matches.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}{m.isDemo ? " (DEMO)" : ""}
            </option>
          ))}
        </select>
        {match && match.odds.length > 0 && (
          <div className="mt-3 space-y-2">
            {[...new Set(match.odds.map((o) => o.market))].map((mk) => (
              <div key={mk}>
                <p className="mb-1 text-[11px] text-ink-3">{mk}{match.isDemo ? " · cotes DEMO" : ""}</p>
                <div className="grid grid-flow-col auto-cols-fr gap-1.5">
                  {match.odds.filter((o) => o.market === mk).map((o) => {
                    const inSlip = legs.some((l) => l.matchId === match.id && l.market === o.market && l.selection === o.selection);
                    return (
                      <button
                        type="button"
                        key={o.selection}
                        onClick={() => addFromMatch(o)}
                        className={cn(
                          "rounded-lg border px-2 py-1.5 text-center transition-colors active:scale-[0.98]",
                          inSlip ? "border-accent/60 bg-accent/15" : "border-line bg-surface hover:border-line-strong",
                        )}
                      >
                        <span className="block truncate text-[11px] text-ink-3">{o.selection}</span>
                        <span className="data block text-sm font-semibold">{formatOdds(o.price)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-3 grid grid-cols-[1fr_1fr_5rem_auto] gap-1.5">
          <select value={manual.market} onChange={(e) => setManual({ ...manual, market: e.target.value })} className="field !px-2" aria-label="Marché">
            {MARKETS.map((m) => <option key={m}>{m}</option>)}
          </select>
          <input value={manual.selection} onChange={(e) => setManual({ ...manual, selection: e.target.value })} placeholder="Sélection" className="field !px-2" maxLength={80} />
          <input value={manual.odds} onChange={(e) => setManual({ ...manual, odds: e.target.value })} placeholder="Cote" inputMode="decimal" className="field tabular !px-2" />
          <button type="button" onClick={addManual} aria-label="Ajouter la sélection" className="grid w-10 place-items-center rounded-lg border border-line-strong text-ink-2 hover:text-ink">
            <Plus className="size-4" />
          </button>
        </div>
        {adderError && <p className="mt-1.5 text-xs text-neg">{adderError}</p>}
      </div>

      {/* Bulletin */}
      <form action={action} className="space-y-3" noValidate>
        <input type="hidden" name="legs" value={legsJson} />
        {prefill.suggestionId && <input type="hidden" name="suggestionId" value={prefill.suggestionId} />}

        <div className="rounded-xl border border-line-strong">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="flex items-center gap-1.5 text-xs font-medium">
              <Layers className="size-3.5 text-ink-3" />
              {legs.length === 0 ? "Bulletin vide" : legs.length === 1 ? "Pari simple" : `Combiné · ${legs.length} sélections`}
            </p>
            {legs.length > 0 && (
              <button type="button" onClick={() => slip.clear()} className="text-[11px] text-ink-3 hover:text-neg">Vider</button>
            )}
          </div>
          <ul className="divide-y divide-line">
            <AnimatePresence initial={false}>
              {legs.map((l) => (
                <motion.li
                  key={l.key}
                  layout
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{l.selection} <span className="text-ink-3">· {l.market}</span></p>
                      <p className="truncate text-[11px] text-ink-3">{l.matchLabel}</p>
                    </div>
                    <span className="data text-sm font-semibold">{formatOdds(l.odds)}</span>
                    <button type="button" onClick={() => slip.remove(l.key)} aria-label="Retirer" className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-neg">
                      <X className="size-3.5" />
                    </button>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {legs.length === 0 && <p className="px-3 py-4 text-center text-xs text-ink-3">Touchez une cote ci-dessus ou sur la fiche d&apos;un match.</p>}
          {legs.length > 0 && (
            <div className="space-y-1 border-t border-line bg-surface-2/40 px-3 py-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-ink-3">Cote totale</span>
                <span className="data text-sm font-semibold">{formatOdds(total)}</span>
              </div>
              {legs.length > 1 && implied !== null && (
                <div className="flex justify-between">
                  <span className="text-ink-3">Probabilité implicite (marge cumulée incluse)</span>
                  <span className="tabular">{(implied * 100).toFixed(1).replace(".", ",")} %</span>
                </div>
              )}
              {potential !== null && (
                <div className="flex justify-between">
                  <span className="text-ink-3">Retour potentiel</span>
                  <span className="tabular text-pos">{formatMoney(potential)}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs text-ink-3">Mise fictive (€)</span>
            <input name="stake" value={stake} onChange={(e) => setStake(e.target.value)} inputMode="decimal" placeholder="10" className="field tabular" />
            {state.errors?.stake && <p className="mt-1 text-xs text-neg">{state.errors.stake[0]}</p>}
            <p className="mt-1 text-[11px] text-ink-3">Disponible : {formatMoney(available)}</p>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-ink-3">Agent à l&apos;origine</span>
            <select name="agentId" defaultValue={v.agentId ?? prefill.agentId ?? ""} className="field">
              <option value="">Aucun (manuel)</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        </div>
        <input name="notes" defaultValue={v.notes} placeholder="Note (optionnel)" className="field" maxLength={500} />

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p role="status" className={cn("text-xs", state.ok ? "text-pos" : "text-neg")}>{state.message}</p>
          <button
            type="submit"
            disabled={pending || legs.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-bg font-semibold transition-opacity disabled:opacity-40"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
            {legs.length > 1 ? "Valider le combiné fictif" : "Valider le pari fictif"}
          </button>
        </div>
      </form>
    </div>
  );
}
