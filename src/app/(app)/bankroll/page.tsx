import { connection } from "next/server";
import { duplicateIds } from "@/features/bankroll/duplicates";
import { ChartLine, ChevronDown, ClipboardPaste, History, Settings2, Trash2, Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat, toneOf } from "@/components/ui/stat";
import { Badge, DemoBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { FadeIn } from "@/components/ui/fade-in";
import { CapitalChart } from "@/features/bankroll/capital-chart";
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
import { clearDemoBetsAction, deleteBetAction } from "@/server/actions/bankroll";
import { Reveal } from "@/components/ui/reveal";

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
  const bankroll = await getBankroll();
  const dups = duplicateIds(bankroll.bets);
  const s = bankroll.summary;
  const currency = bankroll.settings.currency;

  return (
    <div className="space-y-4 lg:space-y-5">
      {bankroll.needsSetup && <BankrollSetup />}
      <FadeIn className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Capital actuel"
          value={formatMoney(s.currentCapital, currency)}
          sub={<span className="tabular">dont {formatMoney(s.pendingStake, currency)} engagés</span>}
          className="col-span-2 lg:col-span-1"
        />
        <Stat label="Résultat net" value={formatMoney(s.profit, currency, true)} tone={toneOf(s.profit)} showTrend />
        <Stat label="ROI" value={formatPct(s.roi)} tone={toneOf(s.roi)} showTrend sub="sur capital initial" />
        <Stat label="Yield" value={formatPct(s.yield)} tone={toneOf(s.yield)} showTrend sub="sur montants misés" />
        <Stat label="Pronos justes" value={formatPct(bankroll.picks.rate, false)} sub={`${bankroll.picks.right} justes sur ${bankroll.picks.right + bankroll.picks.wrong} · combinés détaillés`} />
        <Stat label="Paris" value={String(s.totalBets)} sub={`${s.pending} en attente · ${s.cancelled} annulés`} />
        <Stat label="Montant misé (réglés)" value={formatMoney(s.turnover, currency)} />
      </FadeIn>

      <FadeIn index={1}>
        <Card>
          <CardHeader title="Évolution du capital" icon={<ChartLine className="size-4" />} />
          <div className="h-56 p-2 pr-4 sm:h-72 sm:p-4">
            <CapitalChart points={bankroll.timeline} initial={s.initialCapital} />
          </div>
        </Card>
      </FadeIn>

      {bankroll.exposures.length > 0 && (
        <FadeIn index={2}>
          <ExposureNote list={bankroll.exposures} currency={currency} />
        </FadeIn>
      )}

      {bankroll.simulation && (
        <FadeIn index={3}>
          <SimulationCard sim={bankroll.simulation} capital={s.currentCapital} currency={currency} />
        </FadeIn>
      )}

      <FadeIn index={4}>
        <Card id="importer" className="scroll-mt-24">
          <details className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 sm:px-5">
              <ClipboardPaste className="size-4 text-ink-2" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Importer des tickets</span>
                <span className="block text-[11px] text-ink-3">Paris joués chez ton bookmaker : collés tels quels, comptés avec leurs gains réels</span>
              </span>
              <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="border-t border-line p-4 sm:p-5">
              <TicketImportForm />
            </div>
          </details>
        </Card>
      </FadeIn>

      <FadeIn index={5}>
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
              ) : undefined
            }
          />
          <div className="mt-3 border-t border-line">
            {bankroll.bets.length === 0 ? (
              <div className="p-4 sm:p-5">
                <EmptyState icon={<Wallet className="size-4" />} title="Aucun pari enregistré">Ajoutez votre premier pari fictif avec le formulaire.</EmptyState>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {bankroll.bets.map((b) => {
                  const p = betProfit(b);
                  const dup = dups.has(b.id);
                  return (
                    <li key={b.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {b.kind === "COMBO" && <Badge tone="accent">Combiné ×{b.legs.length}</Badge>}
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
                        {b.kind === "COMBO" && <LegBar statuses={b.legs.map((l) => l.status)} />}
                        {b.kind === "COMBO" ? (
                          <ul className="mt-1.5 space-y-1 border-l border-line-strong pl-2.5">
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
                        ) : (
                          <p className="mt-0.5 text-xs text-ink-2">
                            {b.market} · {b.selection} @ <span className="data">{formatOdds(b.odds)}</span>
                          </p>
                        )}
                        <p className="mt-0.5 text-[11px] text-ink-3">{b.competition} · {formatDateTime(b.placedAt)}</p>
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
                })}
              </ul>
            )}
          </div>
        </Card>
      </FadeIn>

      <FadeIn index={6}>
        <Card>
          <CardHeader title="Réglages" icon={<Settings2 className="size-4" />} />
          <div className="p-4 sm:p-5">
            <SettingsForm initialCapital={s.initialCapital} />
            <p className="mt-2 text-[11px] text-ink-3">Le capital actuel est recalculé à partir du capital initial et des paris réglés.</p>
          </div>
        </Card>
      </FadeIn>
    </div>
  );
}
