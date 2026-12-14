import Link from "next/link";
import { connection } from "next/server";
import { Check, Plus, ScanSearch, Target, X, Zap } from "lucide-react";
import { Card } from "@/components/ui/card";
import { TeamCrest } from "@/components/ui/team-crest";
import { formatOdds, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { getScan, type ScanCard } from "@/server/services/scan";

/**
 * « Scan » : un avis par match, façon analyste. Pour chaque match des 36 prochaines heures, le chiffre qui ressort
 * (équipe qui reçoit sur ses matchs à domicile, visiteur sur ses déplacements), 2-3 stats qui l'appuient, puis l'avis.
 */
export async function ScanSection({ recordOnly = false }: { recordOnly?: boolean }) {
  await connection();
  const { cards, scanned, record } = await getScan();
  const total = record.won + record.lost;
  if (recordOnly) {
    if (!total) return null;
    return (
      <section className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Bilan des fiches</h2>
            <p className="text-[11px] text-ink-3">l&apos;avis de chaque fiche, vérifié au coup de sifflet final</p>
          </div>
          <p className="text-right">
            <span className="figure text-lg font-semibold text-pos">
              {record.won}/{total}
            </span>
            <span className="block text-[10px] uppercase tracking-wide text-ink-3">avis validés</span>
          </p>
        </div>
        {record.recent.length > 0 && (
          <ul className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
            {record.recent.map((r, i) => (
              <li key={i} className={cn("flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", r.won ? "border-pos/30 bg-pos/10 text-pos" : "border-neg/30 bg-neg/10 text-neg")} title={r.match}>
                {r.won ? <Check className="size-3" /> : <X className="size-3" />}
                {r.label}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <ScanSearch className="size-5 text-accent" /> Scan des matchs
          </h2>
          <p className="text-xs text-ink-3">
            {scanned ? `${cards.length} avis sur ${scanned} match${scanned > 1 ? "s" : ""} des 36 prochaines heures` : "Aucun match dans les 36 prochaines heures"} · domicile contre extérieur, 7 derniers matchs
          </p>
        </div>
        {total > 0 && (
          <div className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-right">
            <p className="figure text-lg font-semibold leading-none text-pos">
              {record.won}/{total}
            </p>
            <p className="text-[10px] uppercase tracking-wide text-ink-3">avis validés</p>
          </div>
        )}
      </div>

      {record.recent.length > 0 && (
        <ul className="flex gap-1.5 overflow-x-auto pb-1">
          {record.recent.map((r, i) => (
            <li key={i} className={cn("flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", r.won ? "border-pos/30 bg-pos/10 text-pos" : "border-neg/30 bg-neg/10 text-neg")} title={r.match}>
              {r.won ? <Check className="size-3" /> : <X className="size-3" />}
              {r.label}
            </li>
          ))}
        </ul>
      )}

      {cards.length === 0 ? (
        <Card className="p-4 text-sm text-ink-3">
          {scanned
            ? "Aucun match ne présente de tendance assez nette pour un avis : les chiffres à domicile et à l'extérieur ne vont pas dans le même sens."
            : "Les avis apparaîtront dès qu'un match des compétitions suivies sera dans les 36 prochaines heures."}
        </Card>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
          {cards.map((c, i) => (
            <ScanCardView key={c.matchId} c={c} index={i + 1} total={cards.length} />
          ))}
        </div>
      )}
    </section>
  );
}

function ScanCardView({ c, index, total }: { c: ScanCard; index: number; total: number }) {
  const pct = Math.round(c.pick.p * 100);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-2 text-[11px] text-ink-3">
        <span>
          Avis {index}/{total} · {c.competition}
        </span>
        <span className="data">{formatTime(c.kickoff)}</span>
      </div>

      <Link href={`/matches/${encodeURIComponent(c.matchId)}`} className="flex items-center justify-between gap-2 px-4 pt-3">
        <span className="flex min-w-0 items-center gap-2">
          <TeamCrest src={c.home.crest} short={c.home.shortName} name={c.home.name} />
          <span className="truncate text-sm font-medium">{c.home.name}</span>
        </span>
        <span className="shrink-0 text-[10px] text-ink-3">vs</span>
        <span className="flex min-w-0 items-center justify-end gap-2">
          <span className="truncate text-right text-sm font-medium">{c.away.name}</span>
          <TeamCrest src={c.away.crest} short={c.away.shortName} name={c.away.name} />
        </span>
      </Link>

      <div className="mx-4 mt-3 flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2.5">
        <span className="figure text-4xl font-semibold leading-none text-accent">{c.headline.value}</span>
        <span className="min-w-0">
          <span className="block text-[10px] font-medium uppercase tracking-wide text-accent">{c.headline.context}</span>
          <span className="block text-sm font-semibold leading-tight">{c.headline.label}</span>
        </span>
      </div>

      <ul className="mx-4 mt-2 space-y-1">
        {c.lines.map((l, i) => (
          <li key={i} className="border-l-2 border-accent/50 pl-2 text-xs text-ink-2">
            {l}
          </li>
        ))}
      </ul>

      <div className="mt-3 border-t border-line bg-accent/5 px-4 py-3">
        <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-ink-3">
          <Target className="size-3.5 text-accent" /> Notre avis
          {c.pick.contrarian && (
            <span className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-warn/15 px-1.5 py-px text-[10px] normal-case text-warn">
              <Zap className="size-3" /> à contre-courant
            </span>
          )}
        </p>
        <p className="mt-1 text-lg font-semibold leading-tight">{c.pick.label}</p>
        <p className="mt-1 text-xs text-ink-2">
          {pct} % selon les stats
          {c.pick.pMarket !== null && ` · ${Math.round(c.pick.pMarket * 100)} % selon les bookmakers`}
          {c.pick.odds !== null ? (
            <>
              {" "}· cote <span className="data text-ink">{formatOdds(c.pick.odds)}</span> ({c.pick.bookmaker})
            </>
          ) : (
            " · pas de cote pour ce pari chez nos bookmakers"
          )}
        </p>
        <Link href={`/bankroll?match=${encodeURIComponent(c.matchId)}#nouveau-pari`} className="mt-2 inline-flex items-center gap-1 text-xs text-accent hover:underline">
          <Plus className="size-3.5" /> Bulletin
        </Link>
      </div>
    </Card>
  );
}
