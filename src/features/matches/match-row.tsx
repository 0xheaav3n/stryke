import { FlyingCrest, MatchLink } from "@/features/matches/crest-flight";
import { FlipScore } from "@/components/ui/flip-score";
import { Check, ChevronRight, X } from "lucide-react";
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

function TeamLine({ matchId, side, name, short, crest, score, winner, dim }: { matchId: string; side: "h" | "a"; name: string; short: string; crest: string | null; score: number | null; winner: boolean; dim: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <FlyingCrest matchId={matchId} side={side} crest={{ src: crest, short, name }} />
      <span className={cn("min-w-0 flex-1 truncate text-sm", dim ? "text-ink-2" : "text-ink", winner && "font-semibold text-ink")}>{name}</span>
      <FlipScore value={score} className={cn("data w-5 text-right text-sm font-semibold", winner ? "text-ink" : "text-ink-2")} />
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
  // le résultat du prono ne compte qu'une fois le match terminé
  const pick = glance?.pick ? { ...glance.pick, result: finished ? glance.pick.result : null } : undefined;
  return (
    <MatchLink
      matchId={match.id}
      home={{ src: match.homeTeam.crestUrl, short: match.homeTeam.shortName, name: match.homeTeam.name }}
      away={{ src: match.awayTeam.crestUrl, short: match.awayTeam.shortName, name: match.awayTeam.name }}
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
          <TeamLine matchId={match.id} side="h" name={match.homeTeam.name} short={match.homeTeam.shortName} crest={match.homeTeam.crestUrl} score={h} winner={finished && h! > a!} dim={finished && h! < a!} />
          <TeamLine matchId={match.id} side="a" name={match.awayTeam.name} short={match.awayTeam.shortName} crest={match.awayTeam.crestUrl} score={a} winner={finished && a! > h!} dim={finished && a! < h!} />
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
      {pick && (
        // prono du Lab : coché vert ou rouge une fois le match réglé
        <p className="ml-[60px] mt-2 flex items-center gap-1.5 text-xs">
          {pick.result === "WON" ? (
            <Check className="size-3.5 shrink-0 rounded-full bg-pos p-[2px] text-bg" strokeWidth={4} aria-label="Prono validé" />
          ) : pick.result === "LOST" ? (
            <X className="size-3.5 shrink-0 rounded-full bg-neg p-[2px] text-white" strokeWidth={4} aria-label="Prono perdu" />
          ) : (
            <span className={cn("size-1.5 shrink-0 rounded-full", live ? "animate-pulse bg-neg" : "bg-accent")} aria-hidden />
          )}
          <span className={cn("font-semibold", pick.result === "WON" ? "text-pos" : pick.result === "LOST" ? "text-neg" : pick.result === "VOID" ? "text-ink-3" : "text-accent")}>Lab</span>
          <span className={cn("min-w-0 flex-1 truncate", finished ? "text-ink-2" : "text-ink")}>
            {pick.label}
            {!finished && pick.probability != null ? ` · ${Math.round(pick.probability * 100)} %` : ""}
          </span>
          <span className="data shrink-0 text-ink-3">{formatOdds(pick.odds)}</span>
        </p>
      )}
    </MatchLink>
  );
}
