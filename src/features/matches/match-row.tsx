import { TeamCrest } from "@/components/ui/team-crest";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatTime } from "@/lib/format";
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

export function MatchRow({ match, now }: { match: MatchListItem; now: Date }) {
  const finished = match.status === "FINISHED";
  const h = match.homeScore, a = match.awayScore;
  const kickedOffNoLive = match.status === "SCHEDULED" && match.kickoff.getTime() < now.getTime();
  return (
    <Link
      href={`/matches/${encodeURIComponent(match.id)}`}
      className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2 active:bg-surface-2 sm:px-5"
    >
      <div className="w-14 shrink-0 text-center">
        {finished ? (
          <span className="text-[11px] font-medium text-ink-3">Terminé</span>
        ) : (
          <>
            <span className="data block text-sm font-medium text-ink">{formatTime(match.kickoff)}</span>
            <span className="block text-[10px] text-ink-3">{kickedOffNoLive ? "pas de direct" : STATUS_LABEL[match.status]}</span>
          </>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5 border-l border-line pl-3">
        <TeamLine name={match.homeTeam.name} short={match.homeTeam.shortName} crest={match.homeTeam.crestUrl} score={h} winner={finished && h! > a!} dim={finished && h! < a!} />
        <TeamLine name={match.awayTeam.name} short={match.awayTeam.shortName} crest={match.awayTeam.crestUrl} score={a} winner={finished && a! > h!} dim={finished && a! < h!} />
      </div>
      <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
