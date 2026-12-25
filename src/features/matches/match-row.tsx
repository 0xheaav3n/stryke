import { TeamCrest } from "@/components/ui/team-crest";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatOdds, formatTime } from "@/lib/format";
import type { Glance } from "@/server/services/glance";
import { cn } from "@/lib/cn";
import type { MatchListItem } from "@/server/services/matches";

export const STATUS_LABEL: Record<string, string> = {
  SCHEDULED: "À venir",
  LIVE: "En direct",
  FINISHED: "Terminé",
  POSTPONED: "Reporté",
  CANCELLED: "Annulé",
};

function TeamLine({ name, short, crest, score, winner, dim }: { name: string; short: string; crest: string | null; score: number | null; winner: boolean; dim: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <TeamCrest src={crest} short={short} name={name} />
      <span className={cn("min-w-0 flex-1 truncate text-sm", dim ? "text-ink-2" : "text-ink", winner && "font-semibold text-ink")}>{name}</span>
      <span className={cn("data w-5 text-right text-sm font-semibold", winner ? "text-ink" : "text-ink-2")}>{score ?? ""}</span>
    </div>
  );
}

export function MatchRow({ match, now, glance }: { match: MatchListItem; now: Date; glance?: Glance }) {
  const finished = match.status === "FINISHED";
  const live = match.status === "LIVE";
  const h = match.homeScore, a = match.awayScore;
  const kickedOffNoLive = match.status === "SCHEDULED" && match.kickoff.getTime() < now.getTime();
  const probs = !finished && !live ? glance?.probs ?? null : null;
  const fav = probs ? (probs[0] >= probs[2] ? 0 : 2) : null;
  const pick = glance?.pick;
  return (
    <Link
      href={`/matches/${encodeURIComponent(match.id)}`}
      className={cn("group block px-4 py-3 transition-colors hover:bg-surface-2 active:bg-surface-2 sm:px-5", pick && !finished && "bg-[linear-gradient(90deg,color-mix(in_oklab,var(--color-accent)_7%,transparent),transparent_60%)]")}
    >
      <div className="flex items-center gap-3">
        <div className="w-12 shrink-0">
          {finished ? (
            <span className="text-[11px] font-medium text-ink-3">Terminé</span>
          ) : live ? (
            <span className="data text-xs font-bold text-neg">{match.minute != null ? `${match.minute}'` : "Direct"}</span>
          ) : (
            <>
              <span className="figure block text-[15px] font-semibold text-ink">{formatTime(match.kickoff)}</span>
              {(kickedOffNoLive || match.status !== "SCHEDULED") && <span className="block text-[10px] text-ink-3">{kickedOffNoLive ? "pas de direct" : STATUS_LABEL[match.status]}</span>}
            </>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <TeamLine name={match.homeTeam.name} short={match.homeTeam.shortName} crest={match.homeTeam.crestUrl} score={h} winner={finished && h! > a!} dim={finished && h! < a!} />
          <TeamLine name={match.awayTeam.name} short={match.awayTeam.shortName} crest={match.awayTeam.crestUrl} score={a} winner={finished && a! > h!} dim={finished && a! < h!} />
        </div>
        {probs && fav != null ? (
          <div className="w-[74px] shrink-0 text-right" title={`${Math.round(probs[0] * 100)} % · nul ${Math.round(probs[1] * 100)} % · ${Math.round(probs[2] * 100)} %`}>
            <p className="data text-xs font-semibold">{Math.round(probs[fav]! * 100)} %</p>
            <p className="truncate text-[10px] text-ink-3">{fav === 0 ? match.homeTeam.shortName : match.awayTeam.shortName}</p>
            <div className="mt-1 flex h-1 gap-[2px]">
              <i className={cn("block rounded-full", fav === 0 ? "bg-ink" : "bg-ink-3")} style={{ flex: probs[0] }} />
              <i className="block rounded-full bg-line-strong" style={{ flex: probs[1] }} />
              <i className={cn("block rounded-full", fav === 2 ? "bg-ink" : "bg-ink-3")} style={{ flex: probs[2] }} />
            </div>
          </div>
        ) : (
          <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" />
        )}
      </div>
      {pick && !finished && (
        <p className="ml-[60px] mt-2 flex items-center gap-1.5 text-xs font-medium text-accent">
          <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
          <span className="truncate">
            Prono du Lab : {pick.label}
            {pick.probability != null ? ` · ${Math.round(pick.probability * 100)} %` : ""} · {formatOdds(pick.odds)}
          </span>
        </p>
      )}
    </Link>
  );
}
