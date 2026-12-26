import { Suspense } from "react";
import { connection } from "next/server";
import { duplicateIds } from "@/features/bankroll/duplicates";
import { ChevronDown, ClipboardPaste, History, Settings2, Trash2, Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat, toneOf } from "@/components/ui/stat";
import { Badge, DemoBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { FadeIn } from "@/components/ui/fade-in";
import { CapitalChart } from "@/features/bankroll/capital-chart";
import { DayCalendar } from "@/features/bankroll/day-calendar";
import { ExposureNote, SimulationCard } from "@/features/bankroll/risk-card";
import { LegStatusControl } from "@/features/bankroll/leg-status-control";
import { LegBar } from "@/features/bankroll/leg-bar";
import { legPick, type LegStatus } from "@/features/bankroll/combo";
import { SettingsForm } from "@/features/bankroll/settings-form";
import { TicketImportForm } from "@/features/bankroll/ticket-import-form";
import { StatusControl } from "@/features/bankroll/status-control";
import { betProfit } from "@/features/bankroll/calc";
import { BET_STATUS_LABEL, type BetStatus } from "@/features/bankroll/constants";
import { formatDateTime, formatMoney, formatOdds, formatPct } from "@/lib/format";
import { cn } from "@/lib/cn";
import { BankrollSetup } from "@/features/bankroll/bankroll-setup";
import { getBankroll } from "@/server/services/bankroll";
import { waitReason } from "@/features/bankroll/settle-extra";
import { CreditsPanel } from "@/features/bankroll/credits-panel";
import { AddTicketsButton } from "@/features/bankroll/add-tickets-button";
import { settleFromResults } from "@/server/data-sources/settle";
import { BANKROLL_TAG, invalidateTag } from "@/server/cache";
import { db } from "@/server/db";
import { clearDemoBetsAction, deleteBetAction } from "@/server/actions/bankroll";
import { Reveal } from "@/components/ui/reveal";
import { ThemePicker } from "@/components/theme/theme-picker";
import { NotifySettings } from "@/features/notify/notify-settings";
import { vapidPublicKey } from "@/server/services/push";
import { SlipBoard } from "@/features/ai-room/lab-billet";
import { poolOf } from "@/features/ai-room/pool";
import { LabBilanCard } from "@/features/bankroll/lab-bilan-card";
import { CalibrationCard } from "@/features/bankroll/calibration-card";
import { labBilan, seasonStartOf } from "@/features/bankroll/lab-bilan";
import { labSettledLegs, labTodayMatches } from "@/server/services/lab-advice";

export const metadata = { title: "Bankroll" };

export default function BankrollPage() {
  return (
    <>
      <PageHeader title="Bankroll" />
      <Reveal fallback={<PageSkeleton />}>
        <BankrollContent />
      </Reveal>
    </>
  );
}

async function BankrollContent() {
  await connection();
  // règle tout de suite ce qui peut l'être (matchs terminés depuis la dernière mise à jour des données)
  const changed = await settleFromResults(db).catch(() => 0);
  if (changed) invalidateTag(BANKROLL_TAG);
  const now = new Date();
  const [bankroll, labToday, labLegs] = await Promise.all([getBankroll(), labTodayMatches(now).catch(() => []), labSettledLegs(now).catch(() => [])]);
  const bilan = labBilan(labLegs, now);
  const seasonBets = bankroll.bets.filter((b) => (b.status === "WON" || b.status === "LOST") && !b.isDemo && b.placedAt >= seasonStartOf(now));
  const seasonStaked = seasonBets.reduce((a, b) => a + (b.freebet ? 0 : b.stake), 0);
  const mine = {
    n: seasonBets.length,
    won: seasonBets.filter((b) => b.status === "WON").length,
    rate: seasonBets.length ? seasonBets.filter((b) => b.status === "WON").length / seasonBets.length : null,
    roi: seasonStaked ? seasonBets.reduce((a, b) => a + betProfit(b), 0) / seasonStaked : null,
  };
  const dups = duplicateIds(bankroll.bets);
  const s = bankroll.summary;
  const currency = bankroll.settings.currency;
  type BetRow = (typeof bankroll.bets)[number];
  const renderBet = (b: BetRow) => {
                  const p = betProfit(b);
    const dup = dups.has(b.id);
    return (
      <li key={b.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {b.kind === "COMBO" && <Badge tone="accent">{b.legs.length ? `Combiné ×${b.legs.length}` : "Combiné"}</Badge>}
            <p className="truncate text-sm font-medium">{b.kind === "COMBO" ? `Cote ${formatOdds(b.odds)}` : b.matchLabel}</p>
            {b.isDemo && <DemoBadge />}
            {b.agent && <Badge>{b.agent.name}</Badge>}
            {b.freebet && <Badge tone="accent">Freebet</Badge>}
            {dup && (
              <span title="Même mise, même cote et mêmes sélections qu'un pari placé juste avant : à supprimer s'il a été saisi deux fois">
                <Badge tone="neg">Doublon ?</Badge>
              </span>
            )}
          </div>
          {b.kind === "COMBO" && b.legs.length > 0 && <LegBar statuses={b.legs.map((l) => l.status)} />}
          {b.kind === "COMBO" && b.legs.length === 0 ? (
            <p className="mt-0.5 text-xs text-ink-2">{b.selection}</p>
          ) : b.kind === "COMBO" ? (
            // sélections repliées sauf pour un combiné en cours (on suit chaque match)
            <details open={b.status === "PENDING"} className="group/legs mt-1">
              <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 text-[11px] text-ink-3 hover:text-ink-2">
                <ChevronDown className="size-3.5 -rotate-90 transition-transform group-open/legs:rotate-0" aria-hidden />
                {b.legs.length} sélections
              </summary>
            <ul className="mt-1 space-y-1 border-l border-line-strong pl-2.5">
              {b.legs.map((l) => (
                <li key={l.id} className="flex items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ink-2">{legPick(l.matchLabel, l.market, l.selection)} @ <span className="data">{formatOdds(l.odds)}</span></span>
                    <span className="block truncate text-[11px] text-ink-3">{l.matchLabel}</span>
                  </span>
                  {b.status !== "CANCELLED" && <LegStatusControl legId={l.id} status={l.status as LegStatus} />}
                </li>
              ))}
            </ul>
            </details>
          ) : (
            <p className="mt-0.5 text-xs text-ink-2">
              {b.market} · {b.selection} @ <span className="data">{formatOdds(b.odds)}</span>
            </p>
          )}
          <p className="mt-0.5 text-[11px] text-ink-3">{b.competition} · {formatDateTime(b.placedAt)}</p>
          {b.status === "PENDING" && (() => {
            const why = waitReason(b.legs.length ? b.legs : [{ status: "PENDING", matchId: b.matchId, competition: b.competition, match: b.match }], now);
            return why ? <p className="mt-1 inline-flex rounded-full bg-warn/10 px-2 py-0.5 text-[11px] text-warn">{why}</p> : null;
          })()}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <p className="data text-sm" title={b.freebet ? "Mise offerte par le bookmaker : rien de perdu si le pari perd" : undefined}>
            {formatMoney(b.stake, currency)}
            {b.freebet && <span className="ml-1 font-sans text-[10px] text-ink-3">offerts</span>}
          </p>
          <p className={cn("data text-xs font-medium", p > 0 ? "text-pos" : p < 0 ? "text-neg" : "text-ink-3")}>
            {b.status === "PENDING" ? "—" : formatMoney(p, currency, true)}
          </p>
          {b.status === "VOID" && b.notes?.startsWith("Cashout") ? <p className="text-[10px] text-ink-3">{b.notes}</p> : null}
          {b.status === "WON" && b.bonus ? <p className="data text-[10px] text-ink-3" title="Boost du bookmaker et arrondi de la cote">dont bonus {formatMoney(b.bonus, currency, true)}</p> : null}
          <div className="flex items-center gap-1">
            {b.kind === "COMBO" ? (
              <Badge tone={b.status === "WON" ? "pos" : b.status === "LOST" ? "neg" : b.status === "PENDING" ? "accent" : "neutral"}>{BET_STATUS_LABEL[b.status as BetStatus]}</Badge>
            ) : (
              <StatusControl betId={b.id} status={b.status as BetStatus} />
            )}
            <form action={deleteBetAction}>
              <input type="hidden" name="betId" value={b.id} />
              <button aria-label="Supprimer le pari" className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-neg">
                <Trash2 className="size-3.5" />
              </button>
            </form>
          </div>
        </div>
      </li>
    );
  };
  // historique : paris en cours à part, paris réglés groupés par jour (heure de Paris), du plus récent au plus ancien
  const pendingBets = bankroll.bets.filter((b) => b.status === "PENDING");
  const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const dayLabel = (d: Date) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" }).format(d);
  // seuls les paris d'aujourd'hui sont dépliés d'office ; les jours passés s'ouvrent d'un geste
  const today = dayKey(new Date());
  const byDay = new Map<string, BetRow[]>();
  for (const b of bankroll.bets) if (b.status !== "PENDING") byDay.set(dayKey(b.placedAt), [...(byDay.get(dayKey(b.placedAt)) ?? []), b]);
  const days = [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, bets]) => ({
      key,
      label: dayLabel(bets[0]!.placedAt),
      bets,
      won: bets.filter((b) => b.status === "WON").length,
      staked: bets.reduce((a, b) => a + (b.freebet ? 0 : b.stake), 0),
      profit: Math.round(bets.reduce((a, b) => a + betProfit(b), 0) * 100) / 100,
    }));

  const calendar = days.map((d) => ({ key: d.key, profit: d.profit, bets: d.bets.length, won: d.won }));

  return (
    <div className="space-y-4 lg:space-y-5">
      {bankroll.needsSetup && <BankrollSetup />}
      <FadeIn>
        <section className="relative overflow-hidden rounded-3xl border border-line bg-surface">
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_80%_at_20%_0%,color-mix(in_oklab,var(--color-accent)_12%,transparent),transparent_70%)]" />
          <div className="relative px-4 pt-4 sm:px-5">
            <p className="text-xs text-ink-3">Capital actuel</p>
            <p className="figure mt-0.5 text-[44px] font-bold leading-[1.02] tracking-[-0.045em]">{formatMoney(s.currentCapital, currency)}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <span className={cn("data rounded-full px-2.5 py-1 font-semibold", s.profit > 0 ? "bg-pos/15 text-pos" : s.profit < 0 ? "bg-neg/15 text-neg" : "bg-surface-2 text-ink-2")}>
                {s.profit > 0 ? "↗ " : s.profit < 0 ? "↘ " : ""}
                {formatMoney(s.profit, currency, true)}
              </span>
              <span className="data rounded-full bg-surface-2 px-2.5 py-1 text-ink-2">ROI {formatPct(s.roi)}</span>
              {s.pendingStake > 0 && <span className="data rounded-full bg-surface-2 px-2.5 py-1 text-ink-2">{formatMoney(s.pendingStake, currency)} engagés</span>}
              <AddTicketsButton className="ml-auto min-h-7 px-3 text-[11px]" />
            </div>
          </div>
          <div className="relative h-44 px-1 pb-2 pt-1 sm:h-60 sm:px-3">
            <CapitalChart points={bankroll.timeline} initial={s.initialCapital} />
          </div>
        </section>
      </FadeIn>
      <FadeIn index={1}>
        <DayCalendar days={calendar} today={today} currency={currency} />
      </FadeIn>
      <FadeIn index={2}>
        <details className="group rounded-2xl border border-line bg-surface">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 text-sm sm:px-5">
            <span className="font-medium">Toutes les stats</span>
            <span className="min-w-0 flex-1 truncate text-xs text-ink-3">
              Yield {formatPct(s.yield)} · pronos justes {formatPct(bankroll.picks.rate, false)} · {s.totalBets} paris
            </span>
            <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="grid grid-cols-2 gap-3 border-t border-line p-3 lg:grid-cols-4">
            <Stat label="Yield" value={formatPct(s.yield)} tone={toneOf(s.yield)} showTrend sub="sur montants misés" />
            <Stat label="Pronos justes" value={formatPct(bankroll.picks.rate, false)} sub={`${bankroll.picks.right} justes sur ${bankroll.picks.right + bankroll.picks.wrong} · combinés détaillés`} />
            <Stat label="Paris" value={String(s.totalBets)} sub={`${s.won} gagnés · ${s.lost} perdus · ${s.pending} en attente`} />
            <Stat label="Montant misé (réglés)" value={formatMoney(s.turnover, currency)} sub={s.hitRate !== null ? `${formatPct(s.hitRate, false)} de tickets gagnants` : undefined} />
          </div>
        </details>
      </FadeIn>

      <FadeIn index={2}>
        <section aria-labelledby="paris-titre">
          <h2 id="paris-titre" className="mb-3 scroll-mt-20 text-lg font-semibold">Mes paris</h2>
          <SlipBoard pool={poolOf(labToday)} capital={s.currentCapital} />
        </section>
      </FadeIn>

      {bankroll.exposures.length > 0 && (
        <FadeIn index={3}>
          <ExposureNote list={bankroll.exposures} currency={currency} />
        </FadeIn>
      )}

      {bankroll.simulation && (
        <FadeIn index={4}>
          <SimulationCard sim={bankroll.simulation} capital={s.currentCapital} currency={currency} />
        </FadeIn>
      )}

      <FadeIn index={5}>
        <Card id="importer" className="scroll-mt-24">
          <details className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 sm:px-5">
              <ClipboardPaste className="size-4 text-ink-2" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Ajouter des tickets</span>
                <span className="block text-[11px] text-ink-3">Colle tes nouveaux tickets : les doublons sont ignorés, les gains réels comptés</span>
              </span>
              <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="border-t border-line p-4 sm:p-5">
              <TicketImportForm />
            </div>
          </details>
        </Card>
      </FadeIn>

      <FadeIn index={6}>
        <Card>
          <CardHeader
            title="Historique"
            icon={<History className="size-4" />}
            hint={`${bankroll.bets.length} pari${bankroll.bets.length > 1 ? "s" : ""}${dups.size ? ` · ${dups.size} doublon${dups.size > 1 ? "s" : ""} probable${dups.size > 1 ? "s" : ""}` : ""}`}
            action={
              bankroll.hasDemoBets ? (
                <form action={clearDemoBetsAction}>
                  <button className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-2.5 py-1.5 text-[11px] text-ink-2 hover:text-neg">
                    <Trash2 className="size-3.5" /> Retirer les paris DEMO
                  </button>
                </form>
              ) : (
                <AddTicketsButton label="Ajouter" />
              )
            }
          />
          <div className="mt-3 border-t border-line">
            {bankroll.bets.length === 0 ? (
              <div className="p-4 sm:p-5">
                <EmptyState icon={<Wallet className="size-4" />} title="Aucun pari enregistré">Colle tes tickets avec « Ajouter des tickets ».</EmptyState>
              </div>
            ) : (
              <>
                {pendingBets.length > 0 && (
                  <section>
                    <p className="flex items-center gap-2 bg-surface-2/60 px-4 py-2 text-[11px] font-medium uppercase tracking-[0.12em] text-accent sm:px-5">
                      <span className="inline-block size-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
                      En cours · {pendingBets.length}
                    </p>
                    <ul className="divide-y divide-line">{pendingBets.map(renderBet)}</ul>
                  </section>
                )}
                {days.map((d, i) => (
                  <details key={d.key} id={`jour-${d.key}`} open={i === 0 && d.key === today} className="group/day scroll-mt-28 border-t border-line first:border-t-0">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 hover:bg-surface-2/40 sm:px-5">
                      <ChevronDown className="size-4 shrink-0 -rotate-90 text-ink-3 transition-transform group-open/day:rotate-0" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium first-letter:uppercase">{d.label}</span>
                        <span className="block text-[11px] text-ink-3">
                          {d.bets.length} pari{d.bets.length > 1 ? "s" : ""} · {d.won} gagné{d.won > 1 ? "s" : ""} · misé {formatMoney(d.staked, currency)}
                        </span>
                      </span>
                      <span className={cn("data text-sm font-semibold", d.profit > 0 ? "text-pos" : d.profit < 0 ? "text-neg" : "text-ink-3")}>{formatMoney(d.profit, currency, true)}</span>
                    </summary>
                    <ul className="divide-y divide-line border-t border-line">{d.bets.map(renderBet)}</ul>
                  </details>
                ))}
              </>
            )}
          </div>
        </Card>
      </FadeIn>

      <FadeIn index={7}>
        <LabBilanCard bilan={bilan} mine={mine} />
      </FadeIn>

      <FadeIn index={7}>
        <Suspense fallback={null}>
          <CalibrationCard />
        </Suspense>
      </FadeIn>

      <FadeIn index={7}>
        <Card>
          <details className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 sm:px-5">
              <Settings2 className="size-4 text-ink-2" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Réglages</span>
                <span className="block text-[11px] text-ink-3">Apparence, notifications · capital initial : {formatMoney(s.initialCapital, currency)}</span>
              </span>
              <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="border-t border-line p-4 sm:p-5">
              <div className="mb-4 border-b border-line pb-4">
                <ThemePicker />
              </div>
              <div className="mb-4 border-b border-line pb-4">
                <NotifySettings vapidKey={vapidPublicKey()} />
              </div>
              <SettingsForm initialCapital={s.initialCapital} />
              <p className="mt-2 text-[11px] text-ink-3">Le capital actuel est recalculé à partir du capital initial et des paris réglés.</p>
            </div>
          </details>
        </Card>
      </FadeIn>

      <FadeIn index={8}>
        <Card>
          <CreditsPanel />
        </Card>
      </FadeIn>
    </div>
  );
}
