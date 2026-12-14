import Link from "next/link";
import { Target, Zap } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { formatOdds } from "@/lib/format";
import { SCAN_PREFIX, type ScanPost } from "@/server/agents/scan";

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

/**
 * Fiche d'analyse d'un match, présentée par un consultant : le chiffre qui ressort, les stats qui l'appuient, l'avis.
 * Les chances viennent des résultats réels ; la cote est celle du bookmaker le plus généreux, s'il propose ce pari.
 */
/** Lit une fiche publiée dans la discussion ; null si le message n'en est pas une ou est illisible. */
export function readFiche(content: string): ScanPost | null {
  if (!content.startsWith(SCAN_PREFIX)) return null;
  try {
    const f = JSON.parse(content.slice(SCAN_PREFIX.length)) as ScanPost;
    return f && f.home && f.away && f.headline && f.pick && Array.isArray(f.lines) ? f : null;
  } catch {
    return null;
  }
}

export function FicheCard({ f }: { f: ScanPost }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <Link href={`/matches/${encodeURIComponent(f.matchId)}`} className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <span className="flex min-w-0 flex-1 basis-0 items-center gap-1.5">
          <TeamCrest src={f.home.crest} short={f.home.shortName} name={f.home.name} />
          <span className="min-w-0 break-words text-[13px] font-medium leading-tight">{f.home.name}</span>
        </span>
        <span className="shrink-0 text-center text-[10px] leading-tight text-ink-3">
          <span className="data block text-ink-2">{time(f.kickoff)}</span>
          {f.competition}
        </span>
        <span className="flex min-w-0 flex-1 basis-0 items-center justify-end gap-1.5">
          <span className="min-w-0 break-words text-right text-[13px] font-medium leading-tight">{f.away.name}</span>
          <TeamCrest src={f.away.crest} short={f.away.shortName} name={f.away.name} />
        </span>
      </Link>
      <div className="px-3 pt-2.5">
        <div className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2">
          <span className="figure text-3xl font-semibold leading-none text-accent">{f.headline.value}</span>
          <span className="min-w-0">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-accent">{f.headline.context}</span>
            <span className="block text-[13px] font-semibold leading-tight">{f.headline.label}</span>
          </span>
        </div>
        <ul className="mt-2 space-y-1">
          {f.lines.map((l, i) => (
            <li key={i} className="border-l-2 border-accent/50 pl-2 text-xs leading-snug text-ink-2">
              {l}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-2.5 border-t border-line bg-accent/[0.06] px-3 py-2.5">
        <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-ink-3">
          <Target className="size-3.5 text-accent" /> Mon avis
          {f.pick.contrarian && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-warn/15 px-1.5 py-px text-[10px] normal-case text-warn">
              <Zap className="size-3" /> à contre-courant
            </span>
          )}
        </p>
        <p className="mt-0.5 text-base font-semibold leading-tight">{f.pick.label}</p>
        <p className="mt-0.5 text-xs text-ink-2">
          {Math.round(f.pick.p * 100)} % selon les stats
          {f.pick.pMarket !== null && ` · ${Math.round(f.pick.pMarket * 100)} % selon les bookmakers`}
          {f.pick.odds !== null ? (
            <>
              {" "}· cote <span className="data text-ink">{formatOdds(f.pick.odds)}</span>
              {f.pick.bookmaker && ` (${f.pick.bookmaker})`}
            </>
          ) : (
            " · pas de cote pour ce pari"
          )}
        </p>
      </div>
    </div>
  );
}
