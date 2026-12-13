import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AlertTriangle, BellRing, BrainCircuit, CalendarDays, Info, Radio, ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat, toneOf } from "@/components/ui/stat";
import { Badge, DemoBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { FadeIn } from "@/components/ui/fade-in";
import { Provenance } from "@/components/ui/provenance";
import { MatchRow } from "@/features/matches/match-row";
import { CapitalSparkline } from "@/features/bankroll/capital-chart";
import { formatDateTime, formatMoney, formatPct } from "@/lib/format";
import { getBankroll } from "@/server/services/bankroll";
import { getDataFreshness, getTodayMatches } from "@/server/services/matches";
import { getLiveBoard } from "@/server/services/live";
import { LiveBoard } from "@/features/live/live-board";
import { getEngineStatus, getLatestAnalyses } from "@/server/services/ai-room";
import { getAlerts } from "@/server/services/alerts";
import { cn } from "@/lib/cn";
import { BankrollSetup } from "@/features/bankroll/bankroll-setup";

export default function DashboardPage() {
  return (
    <>
      <PageHeader eyebrow="Vue d'ensemble" title="Dashboard" />
      <Suspense fallback={<PageSkeleton />}>
        <DashboardContent />
      </Suspense>
    </>
  );
}

async function DashboardContent() {
  await connection();
  const now = new Date();
  const [bankroll, today, live, analyses, freshness, engine] = await Promise.all([
    getBankroll(),
    getTodayMatches(now),
    getLiveBoard(),
    getLatestAnalyses(),
    getDataFreshness(),
    getEngineStatus(),
  ]);
  const alerts = await getAlerts({
    now,
    provider: freshness.provider,
    engine,
    pendingBets: bankroll.summary.pending,
    lastSyncAt: freshness.lastSync?.finishedAt ?? null,
  });
  const s = bankroll.summary;
  const currency = bankroll.settings.currency;

  return (
    <div className="space-y-4 lg:space-y-5">
      {bankroll.needsSetup && <BankrollSetup />}
      {/* Capital — chiffre principal */}
      <FadeIn>
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-4 p-4 sm:p-5 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-xs text-ink-3">Capital fictif actuel</p>
                {bankroll.hasDemoBets && <DemoBadge />}
              </div>
              <p className="figure mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">{formatMoney(s.currentCapital, currency)}</p>
              <p className={cn("tabular mt-1.5 text-sm", s.profit > 0 ? "text-pos" : s.profit < 0 ? "text-neg" : "text-ink-2")}>
                {formatMoney(s.profit, currency, true)} <span className="text-ink-3">· ROI {formatPct(s.roi)}</span>
              </p>
            </div>
            <div className="h-20 w-full md:h-24 md:w-80">
              <CapitalSparkline points={bankroll.timeline} initial={s.initialCapital} />
            </div>
          </div>
        </Card>
      </FadeIn>

      <FadeIn index={1} className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Capital initial" value={formatMoney(s.initialCapital, currency)} />
        <Stat label="ROI" value={formatPct(s.roi)} tone={toneOf(s.roi)} showTrend />
        <Stat
          label="Gains / pertes"
          value={formatMoney(s.profit, currency, true)}
          tone={toneOf(s.profit)}
          showTrend
          sub={<span className="tabular">+{formatMoney(s.grossWins, currency)} / −{formatMoney(s.grossLosses, currency)}</span>}
        />
        <Stat label="Prédictions enregistrées" value={String(s.totalBets)} sub={`${s.pending} en attente`} />
        <Stat
          label="Taux de réussite"
          value={formatPct(s.hitRate, false)}
          sub={s.won + s.lost > 0 ? `${s.won} gagnés sur ${s.won + s.lost}` : "Aucun pari réglé"}
          className="col-span-2 lg:col-span-1"
        />
      </FadeIn>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:gap-5">
        <FadeIn index={2}>
          <Card className="h-full">
            <CardHeader
              title="Prochains matchs"
              icon={<CalendarDays className="size-4" />}
              action={<Link href="/matches" className="text-xs text-ink-2 hover:text-ink">Tout voir</Link>}
              hint={<Provenance source={freshness.provider.name} fetchedAt={freshness.lastSync?.finishedAt ?? null} isDemo={freshness.provider.isFictional} />}
            />
            <div className="mt-3 divide-y divide-line border-t border-line">
              {/* les matchs en cours et terminés sont dans « En direct » : ici, seulement ce qui arrive */}
              {today.filter((m) => m.status === "SCHEDULED").length === 0 ? (
                <p className="p-4 text-sm text-ink-3">Plus de match à venir aujourd&apos;hui. <Link href="/matches" className="text-accent">Voir le calendrier</Link></p>
              ) : (
                today.filter((m) => m.status === "SCHEDULED").slice(0, 6).map((m) => <MatchRow key={m.id} match={m} now={now} />)
              )}
            </div>
          </Card>
        </FadeIn>

        <div className="space-y-4 lg:space-y-5">
          <FadeIn index={3}>
            <Card>
              <CardHeader title="En direct" icon={<Radio className="size-4" />} />
              <div className="p-4 sm:p-5">
                <LiveBoard initial={live} compact />
              </div>
            </Card>
          </FadeIn>

          <FadeIn index={4}>
            <Card>
              <CardHeader
                title="Dernières analyses IA"
                icon={<BrainCircuit className="size-4" />}
                action={<Link href="/lab" className="text-xs text-ink-2 hover:text-ink">Lab</Link>}
              />
              <div className="p-4 sm:p-5">
                {analyses.length === 0 ? (
                  <EmptyState icon={<BrainCircuit className="size-4" />} title="Aucune analyse">Lancez un débat dans le Lab : ses conclusions apparaîtront ici.</EmptyState>
                ) : (
                  <ul className="space-y-3">
                    {analyses.map((a) => (
                      <li key={a.id} className="flex items-start gap-3">
                        <span className="mt-1 size-2 shrink-0 rounded-full" style={{ background: a.agent.accent }} aria-hidden />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-ink">{a.headline}</p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                            {a.agent.name}
                            {a.match && <> · {a.match.homeTeam.name} – {a.match.awayTeam.name}</>}
                            {a.mode === "DEMO_STATIC" && <Badge tone="warn">exemple statique</Badge>}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          </FadeIn>
        </div>
      </div>

      <FadeIn index={5}>
        <Card>
          <CardHeader title="Dernières alertes" icon={<BellRing className="size-4" />} />
          <div className="p-4 sm:p-5">
            {alerts.length === 0 ? (
              <EmptyState icon={<BellRing className="size-4" />} title="Aucune alerte" />
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {alerts.map((al) => {
                  const Icon = al.level === "RISK" ? ShieldAlert : al.level === "WARNING" ? AlertTriangle : Info;
                  return (
                    <li key={al.id} className="flex gap-3 rounded-xl border border-line bg-surface-2/60 p-3">
                      <Icon className={cn("mt-0.5 size-4 shrink-0", al.level === "RISK" ? "text-neg" : al.level === "WARNING" ? "text-warn" : "text-ink-3")} />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{al.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-ink-3">{al.message}</p>
                        <p className="mt-1 text-[10px] text-ink-3">{al.source} · {formatDateTime(al.createdAt)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
      </FadeIn>
    </div>
  );
}
