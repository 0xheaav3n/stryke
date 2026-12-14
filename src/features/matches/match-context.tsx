import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import type { getMatchContext } from "@/server/services/matches";
import type { FactResult } from "@/server/services/key-facts";

type Ctx = Awaited<ReturnType<typeof getMatchContext>>;
type Team = { id: string; name: string; shortName: string };
type Row = Ctx["homeForm"][number];

/** Résultat d'un match du point de vue d'une équipe. */
function outcome(m: Row, teamId: string) {
  const home = m.homeTeamId === teamId;
  const gf = (home ? m.homeScore : m.awayScore) ?? 0;
  const ga = (home ? m.awayScore : m.homeScore) ?? 0;
  return { r: gf > ga ? "V" : gf < ga ? "D" : "N", gf, ga, opp: home ? m.awayTeam.shortName : m.homeTeam.shortName, venue: home ? "dom." : "ext." } as const;
}

const PILL: Record<string, string> = { V: "bg-pos/15 text-pos", N: "bg-ink-3/15 text-ink-2", D: "bg-neg/15 text-neg" };

function FormColumn({ team, rows }: { team: Team; rows: Row[] }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 truncate text-xs font-medium text-ink-2">{team.name}</p>
      {rows.length === 0 ? (
        <p className="text-xs text-ink-3">Aucun match joué récemment dans les données.</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((m) => {
            const o = outcome(m, team.id);
            return (
              <li key={m.id} className="flex items-center gap-2 text-xs">
                <span className={cn("data grid size-5 shrink-0 place-items-center rounded text-[10px] font-semibold", PILL[o.r])}>{o.r}</span>
                <span className="data shrink-0 text-ink">{o.gf}–{o.ga}</span>
                <span className="min-w-0 truncate text-ink-2">{o.opp} <span className="text-ink-3">({o.venue})</span></span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function MatchContext({ ctx, h2h, home, away, competition }: { ctx: Ctx; h2h: FactResult[]; home: Team; away: Team; competition: string }) {
  const rows = [
    { team: home, s: ctx.home },
    { team: away, s: ctx.away },
  ];
  const hasStandings = rows.some((r) => r.s);
  return (
    <>
      <Card className="h-full">
        <CardHeader title="Forme récente" hint={<span className="text-[11px] text-ink-3">5 derniers matchs</span>} />
        <div className="grid grid-cols-2 gap-4 p-4 sm:p-5">
          <FormColumn team={home} rows={ctx.homeForm} />
          <FormColumn team={away} rows={ctx.awayForm} />
        </div>
      </Card>

      {hasStandings && (
        <Card className="h-full">
          <CardHeader title="Classement" hint={<span className="text-[11px] text-ink-3">{competition}</span>} />
          <div className="overflow-x-auto p-4 sm:p-5">
            <table className="w-full text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-ink-3">
                <tr>
                  <th className="pb-2 text-left font-medium">Équipe</th>
                  <th className="pb-2 text-right font-medium">Rang</th>
                  <th className="pb-2 text-right font-medium">Pts</th>
                  <th className="pb-2 text-right font-medium">J</th>
                  <th className="pb-2 text-right font-medium">V-N-D</th>
                  <th className="pb-2 text-right font-medium">Buts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map(({ team, s }) => (
                  <tr key={team.id}>
                    <td className="max-w-[9rem] truncate py-2 pr-2">{team.name}</td>
                    {s ? (
                      <>
                        <td className="data py-2 text-right">{s.position}<span className="text-ink-3">/{ctx.teamCount}</span></td>
                        <td className="data py-2 text-right font-semibold">{s.points}</td>
                        <td className="data py-2 text-right text-ink-2">{s.played}</td>
                        <td className="data py-2 text-right text-ink-2">{s.won}-{s.draw}-{s.lost}</td>
                        <td className="data py-2 text-right text-ink-2">{s.goalsFor}:{s.goalsAgainst}</td>
                      </>
                    ) : (
                      <td colSpan={5} className="py-2 text-right text-ink-3">non classé</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="h-full">
        <CardHeader title="Confrontations directes" />
        <div className="p-4 sm:p-5">
          {h2h.length === 0 ? (
            <p className="text-xs text-ink-3">Aucune confrontation entre ces deux équipes chez notre fournisseur de données.</p>
          ) : (
            <ul className="space-y-2">
              {h2h.map((m) => (
                <li key={m.kickoff.toISOString()} className="flex items-center justify-between gap-3 text-xs">
                  <span className="shrink-0 text-ink-3">{m.kickoff.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" })}</span>
                  <span className="min-w-0 flex-1 truncate text-right">
                    {m.homeName} <span className="data font-semibold">{m.homeScore}–{m.awayScore}</span> {m.awayName}
                    {m.competition && <span className="block truncate text-[10px] text-ink-3">{m.competition}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </>
  );
}
