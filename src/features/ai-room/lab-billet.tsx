"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Layers,
  Loader2,
  MessagesSquare,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { createBetAction, type ActionState } from "@/server/actions/bankroll";
import { slip, useSlips, type Slip } from "@/features/bankroll/slip-store";
import { comboAdvice, type AdviceLeg } from "@/features/bankroll/combo-advice";
import { legPick } from "@/features/bankroll/combo";
import { cn } from "@/lib/cn";
import type { TableMatch } from "@/server/agents/analyst-report";
import { AddPick } from "./add-pick";
import type { PoolPick } from "./pool";
import { splitBillet } from "./billet-select";
import {
  BadgeIn,
  OddsRoll,
  RevealRow,
  TicketPaper,
  useBilletReveal,
  type RevealMode,
} from "./billet-reveal";
import {
  openTable,
  CONF_STYLE,
  PRICE_LABEL,
  legOf,
  oddsText,
} from "./table-window";

const HM = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Paris",
});
const n2 = (x: number) => x.toFixed(2).replace(".", ",");

/** Une ligne du billet : le pronostic principal ; en la touchant, la conclusion d'Oracle, les autres options et l'analyse. */
function BilletRow({
  debateId,
  m,
  t,
  reveal,
}: {
  debateId: string;
  m: TableMatch;
  t: number;
  reveal?: { mode: RevealMode; index: number };
}) {
  const started = new Date(m.kickoff).getTime() <= t;
  const oracle = m.voices.find((v) => v.id === "CHAIRMAN")?.text;
  const mode = reveal?.mode ?? "still";
  const index = reveal?.index ?? 0;
  return (
    <RevealRow mode={mode} index={index}>
      <details className="smooth group">
        <summary
          className={cn(
            "flex min-h-[68px] cursor-pointer list-none items-center gap-3 py-2 pl-4 pr-2",
            started && "opacity-55",
          )}
        >
          <span
            className="data w-11 shrink-0 text-xs text-ink-3"
            title={started ? "match commencé" : undefined}
          >
            {HM.format(new Date(m.kickoff))}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] text-ink-3">
              {m.label}
            </span>
            <span className="block truncate text-[15px] font-semibold">
              {m.pick ? m.pick.label : "Pas de pronostic"}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-xs">
              {m.pick && (
                <BadgeIn
                  mode={mode}
                  index={index}
                  strong={m.confiance === "forte"}
                >
                  <span
                    className={cn(
                      "rounded-full border px-1.5 py-px font-medium",
                      CONF_STYLE[m.confiance].cls,
                    )}
                  >
                    {m.confiance}
                  </span>
                </BadgeIn>
              )}
              {m.price ? (
                <span className="truncate text-ink-3">
                  {PRICE_LABEL[m.price]}
                </span>
              ) : (
                m.pick?.unpriced && (
                  <span className="truncate text-ink-3">cote à vérifier</span>
                )
              )}
            </span>
          </span>
          {m.pick && (
            <span className="data shrink-0 text-lg font-semibold">
              <OddsRoll mode={mode} index={index} text={oddsText(m.pick)} />
            </span>
          )}
          {m.pick && (
            <span onClick={(e) => e.stopPropagation()}>
              <AddPick disabled={started} leg={legOf(m, m.pick)} />
            </span>
          )}
        </summary>
        <div className="space-y-3 px-4 pb-4 pl-[72px]">
          {oracle && (
            <p className="text-sm leading-snug text-ink-2">{oracle}</p>
          )}
          {!!m.extras?.length && (
            <ul className="space-y-2">
              {m.extras.map((x) => (
                <li key={x.pick.ref} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-snug">
                      {x.pick.label}
                    </span>
                    <span className="block text-xs text-ink-3">
                      autre option ·{" "}
                      {x.pick.unpriced
                        ? "cote à vérifier"
                        : x.price
                          ? PRICE_LABEL[x.price]
                          : x.pick.bookmaker}
                    </span>
                  </span>
                  <span className="data shrink-0 text-sm font-semibold">
                    {oddsText(x.pick)}
                  </span>
                  <AddPick disabled={started} leg={legOf(m, x.pick)} />
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => openTable(debateId, m.matchId)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong px-3 text-sm font-medium"
          >
            <MessagesSquare className="size-4" aria-hidden /> Voir
            l&apos;analyse
          </button>
        </div>
      </details>
    </RevealRow>
  );
}

/**
 * Le billet d'analyse : les meilleurs pronostics du jour en avant (confiance forte, 3 à 5), tous les autres matchs
 * repliés en dessous. Rien n'est joué sans le choix de l'utilisateur.
 */
export function DayBillet({
  debateId,
  matches,
  now,
}: {
  debateId: string;
  matches: TableMatch[];
  now: string;
}) {
  const t = new Date(now).getTime();
  const paper = useRef<HTMLDivElement>(null);
  const mode = useBilletReveal(debateId, paper);
  if (!matches.length) return null;
  const { best, rest } = splitBillet(matches);
  return (
    <div className="space-y-3">
      <div ref={paper}>
        <TicketPaper
          mode={mode}
          className="ticket-edge overflow-hidden rounded-3xl border border-line bg-surface"
        >
          {best.length ? (
            <ul className="divide-y divide-line">
              {best.map((m, i) => (
                <BilletRow
                  key={`${m.ref}-${mode}`}
                  debateId={debateId}
                  m={m}
                  t={t}
                  reveal={{ mode, index: i }}
                />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-5 text-center text-sm leading-relaxed text-ink-2">
              Aucun pronostic assez sûr aujourd&apos;hui. Tous les matchs
              restent consultables ci-dessous.
            </p>
          )}
        </TicketPaper>
      </div>
      {rest.length > 0 && (
        <details className="group overflow-hidden rounded-3xl border border-line bg-surface">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4">
            <span className="flex-1 text-sm font-semibold">
              {best.length ? "Les autres matchs" : "Tous les matchs"}{" "}
              <span className="font-normal text-ink-3">({rest.length})</span>
            </span>
            <ChevronDown
              className="size-4 text-ink-3 transition-transform group-open:rotate-180"
              aria-hidden
            />
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {rest.map((m) => (
              <BilletRow key={m.ref} debateId={debateId} m={m} t={t} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const initial: ActionState = { ok: false, message: null };

/** Mes paris : plusieurs bulletins à la fois, construits au fil des analyses, validés quand je le décide. */
export function SlipBoard({
  pool,
  capital,
}: {
  pool: PoolPick[];
  capital: number | null;
}) {
  const board = useSlips();
  const [saved, setSaved] = useState<string | null>(null);
  const filled = board.slips.filter((s) => s.legs.length);
  const active = board.slips.find((s) => s.id === board.active);
  return (
    <div className="space-y-3">
      {saved && (
        <p
          role="status"
          className="rounded-2xl border border-pos/40 bg-pos/10 px-4 py-3 text-sm text-pos"
        >
          {saved}
        </p>
      )}
      {filled.length === 0 && (
        <p className="rounded-2xl border border-dashed border-line-strong px-4 py-5 text-center text-sm text-ink-3">
          Touche{" "}
          <Plus className="inline size-3.5 align-[-2px]" aria-label="plus" />{" "}
          sur un pronostic pour commencer un pari. Ajoute-en d&apos;autres pour
          faire un combiné.
        </p>
      )}
      {board.slips.map((s) =>
        s.legs.length ? (
          <SlipCard
            key={s.id}
            s={s}
            active={s.id === board.active}
            pool={pool}
            capital={capital}
            multi={filled.length > 1}
            onSaved={setSaved}
          />
        ) : null,
      )}
      {filled.length > 0 && (
        <button
          type="button"
          onClick={() => slip.create()}
          disabled={!!active && !active.legs.length}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line-strong text-sm font-semibold disabled:opacity-50"
        >
          <Plus className="size-4" aria-hidden />
          {active && !active.legs.length
            ? "Nouveau pari prêt : ajoute un pronostic"
            : "Nouveau pari séparé"}
        </button>
      )}
    </div>
  );
}

/** Cote d'une option sans cote relevée : l'utilisateur saisit celle de son bookmaker (au moins la cote juste conseillée). */
function CheckOdds({
  slipId,
  legKey,
  min,
}: {
  slipId: string;
  legKey: string;
  min: number;
}) {
  const [v, setV] = useState("");
  const x = Number(v.replace(",", "."));
  const ok = Number.isFinite(x) && x >= 1.01 && x <= 1000;
  return (
    <span
      className="flex shrink-0 items-center gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        inputMode="decimal"
        placeholder={`≥ ${n2(min)}`}
        aria-label={`Cote de ton bookmaker (conseillé : au moins ${n2(min)})`}
        className="field tabular h-10 w-20 !px-2 text-sm"
      />
      <button
        type="button"
        disabled={!ok}
        onClick={() => slip.setOdds(legKey, Math.round(x * 100) / 100, slipId)}
        className="min-h-10 rounded-lg border border-accent/50 px-2 text-xs font-semibold text-accent disabled:opacity-40"
      >
        OK
      </button>
    </span>
  );
}

function SlipCard({
  s,
  active,
  pool,
  capital,
  multi,
  onSaved,
}: {
  s: Slip;
  active: boolean;
  pool: PoolPick[];
  capital: number | null;
  multi: boolean;
  onSaved: (msg: string) => void;
}) {
  const [state, action, pending] = useActionState(createBetAction, initial);
  const [stake, setStake] = useState("");
  useEffect(() => {
    if (!state.ok) return;
    onSaved(
      s.legs.length > 1
        ? `Combiné ×${s.legs.length} enregistré dans ta bankroll.`
        : "Pari enregistré dans ta bankroll.",
    );
    slip.drop(s.id);
  }, [state.ok, s.id, s.legs.length, onSaved]);
  const find = (l: Slip["legs"][number]) =>
    pool.find(
      (p) =>
        p.matchId === l.matchId &&
        p.market === l.market &&
        p.selection === l.selection,
    );
  const legs: AdviceLeg[] = s.legs.map((l) => {
    const p = find(l);
    return {
      matchId: l.matchId,
      label: legPick(l.matchLabel, l.market, l.selection),
      odds: l.odds,
      p: p?.p ?? null,
      confiance: p?.confiance ?? null,
    };
  });
  const { tips, suggest } = comboAdvice(
    legs,
    pool.map((p) => ({
      matchId: p.matchId,
      label: p.label,
      odds: p.odds,
      p: p.p,
      confiance: p.confiance,
    })),
  );
  const extra = suggest
    ? pool.find((p) => p.matchId === suggest.matchId)
    : undefined;
  const total = s.legs.reduce((a, l) => a * l.odds, 1);
  const unchecked = s.legs.some((l) => l.check);
  const st = Number(stake.replace(",", "."));
  const json = JSON.stringify(
    s.legs.map(
      ({ matchId, matchLabel, competition, market, selection, odds }) => ({
        matchId,
        matchLabel,
        competition,
        market,
        selection,
        odds,
      }),
    ),
  );
  return (
    <section
      className={cn(
        "rounded-3xl border bg-surface p-4",
        active && multi ? "border-accent/50" : "border-line",
      )}
      onClick={() => !active && slip.activate(s.id)}
      aria-label={
        s.legs.length > 1
          ? `Combiné de ${s.legs.length} sélections`
          : "Pari simple"
      }
    >
      <div className="flex items-center gap-2">
        {s.legs.length > 1 && (
          <Layers className="size-4 text-accent" aria-hidden />
        )}
        <p className="text-sm font-semibold">
          {s.legs.length > 1 ? `Combiné ×${s.legs.length}` : "Pari simple"}
        </p>
        {multi && active && (
          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent">
            les ajouts vont ici
          </span>
        )}
        <p className="data ml-auto text-xl font-semibold">{n2(total)}</p>
      </div>
      <ul className="mt-3 space-y-1">
        {s.legs.map((l) => (
          <li key={l.key} className="flex items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {legPick(l.matchLabel, l.market, l.selection)}
              </span>
              <span className="block truncate text-xs text-ink-3">
                {l.matchLabel}
              </span>
            </span>
            {l.check ? (
              <CheckOdds slipId={s.id} legKey={l.key} min={l.odds} />
            ) : (
              <span className="data shrink-0 text-sm">{n2(l.odds)}</span>
            )}
            <button
              type="button"
              onClick={(e) => (e.stopPropagation(), slip.remove(l.key, s.id))}
              className="inline-flex size-11 shrink-0 items-center justify-center text-ink-3"
              aria-label={`Retirer ${l.matchLabel}`}
            >
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>

      {(tips.length > 0 || extra) && (
        <div className="mt-3 space-y-1.5 rounded-2xl bg-surface-2/60 p-3">
          <p className="text-xs font-semibold text-ink-2">Conseil</p>
          {tips.map((t) => (
            <p
              key={t.text}
              className={cn(
                "text-sm leading-snug",
                t.tone === "warn"
                  ? "text-warn"
                  : t.tone === "ok"
                    ? "text-pos"
                    : "text-ink-2",
              )}
            >
              {t.text}
            </p>
          ))}
          {extra && (
            <button
              type="button"
              onClick={(e) => (
                e.stopPropagation(),
                slip.addTo(s.id, {
                  matchId: extra.matchId,
                  matchLabel: extra.matchLabel,
                  competition: extra.competition,
                  market: extra.market,
                  selection: extra.selection,
                  odds: extra.odds,
                })
              )}
              className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-xl border border-line-strong px-3 text-left text-sm"
            >
              <Plus className="size-4 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                Ajouter {extra.label}{" "}
                <span className="text-ink-3">({extra.matchLabel})</span>
              </span>
              <span className="data shrink-0">{n2(extra.odds)}</span>
            </button>
          )}
        </div>
      )}

      <form
        action={action}
        className="mt-3 flex items-end gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <input type="hidden" name="legs" value={json} />
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs text-ink-3">
            Mise fictive{capital ? ` · capital ${Math.round(capital)} €` : ""}
          </span>
          <input
            name="stake"
            value={stake}
            onChange={(e) => setStake(e.target.value)}
            inputMode="decimal"
            placeholder="10"
            className="field tabular w-full"
            required
          />
        </label>
        <button
          type="submit"
          disabled={pending || !(st > 0) || unchecked}
          className="btn-primary inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-bg disabled:opacity-50"
        >
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Valider
          {st > 0 ? ` · gain ${Math.round(st * total * 100) / 100} €` : ""}
        </button>
        <button
          type="button"
          onClick={() => slip.drop(s.id)}
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl border border-line text-ink-3"
          aria-label="Abandonner ce pari"
        >
          <Trash2 className="size-4" />
        </button>
      </form>
      {unchecked && (
        <p className="mt-2 text-xs text-warn">
          Saisis la cote de ton bookmaker pour chaque sélection « à vérifier »,
          puis valide.
        </p>
      )}
      {state.message && !state.ok && (
        <p className="mt-2 text-sm text-warn">{state.message}</p>
      )}
    </section>
  );
}

/** Lien discret pour rouvrir toute la table. */
export function OpenTableButton({
  debateId,
  label,
}: {
  debateId: string;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={() => openTable(debateId)}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong px-3 text-sm font-semibold"
    >
      <MessagesSquare className="size-4" aria-hidden /> {label}
      <ChevronDown className="size-4 -rotate-90 text-ink-3" aria-hidden />
    </button>
  );
}
