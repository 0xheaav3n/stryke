import Link from "next/link";
import { Star } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { cn } from "@/lib/cn";
import { getMyTeams } from "@/server/services/favorites";

const WHEN = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const n2 = (x: number) => x.toFixed(2).replace(".", ",");

/** « Mes équipes » : les clubs suivis et leurs prochains matchs. Sans favori : une invitation discrète. */
export async function MyTeams({ now }: { now: Date }) {
  const data = await getMyTeams(now).catch(() => null);
  if (!data)
    return (
      <Link href="/classement" className="flex min-h-14 items-center gap-3 rounded-3xl border border-dashed border-line-strong px-4 text-sm text-ink-2">
        <Star className="size-4 text-warn" aria-hidden />
        <span className="flex-1">Suis tes équipes : touche l&apos;étoile sur la page d&apos;un club ou d&apos;une ligue.</span>
      </Link>
    );
  return (
    <section aria-labelledby="mes-equipes">
      <div className="mb-2 flex items-center gap-2 px-1">
        <Star className="size-3.5 fill-warn text-warn" aria-hidden />
        <h2 id="mes-equipes" className="text-[11px] font-bold uppercase tracking-[0.14em] text-warn">Mes équipes</h2>
      </div>
      <div className="-mx-4 mb-3 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {data.clubs.map((c) => (
          <Link key={c.id} href={`/classement/club/${encodeURIComponent(c.id)}`} className="flex w-16 shrink-0 flex-col items-center gap-1.5">
            <span className="grid size-14 place-items-center rounded-full border-2 border-warn/60 bg-surface">
              <TeamCrest src={c.crestUrl} short={c.shortName} name={c.name} size="md" />
            </span>
            <span className="w-full truncate text-center text-[11px] text-ink-2">{c.shortName.length > 3 ? c.shortName : c.name}</span>
          </Link>
        ))}
      </div>
      {data.matches.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
          {data.matches.map((m) => {
            const fav = data.teams.has(m.homeTeam.id) ? m.homeTeam : m.awayTeam;
            const sel = fav.id === m.homeTeam.id ? "1" : "2";
            const odds = m.odds.find((o) => o.selection === sel)?.price;
            const live = m.status === "LIVE";
            return (
              <li key={m.id}>
                <Link href={`/matches/${encodeURIComponent(m.id)}`} className="flex items-center gap-3 px-4 py-3">
                  <TeamCrest src={fav.crestUrl} short={fav.shortName} name={fav.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold leading-tight">
                      {m.homeTeam.name} – {m.awayTeam.name}
                    </span>
                    <span className={cn("block truncate text-xs", live ? "text-neg" : "text-ink-3")}>{live ? `● En direct${m.minute ? ` · ${m.minute}'` : ""}` : `${WHEN.format(m.kickoff)} · ${m.competition.name}`}</span>
                  </span>
                  {live ? (
                    <b className="data text-base">
                      {m.homeScore ?? 0}-{m.awayScore ?? 0}
                    </b>
                  ) : (
                    odds && <span className="data rounded-xl border border-line bg-surface-2 px-2 py-1 text-sm font-semibold" title={`Victoire ${fav.name}`}>{n2(odds)}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
