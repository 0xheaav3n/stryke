import { Card } from "@/components/ui/card";
import { TeamCrest } from "@/components/ui/team-crest";
import { cn } from "@/lib/cn";
import { formatOdds } from "@/lib/format";
import type { MatchInsights } from "@/server/services/match-insights";

type Team = { name: string; shortName: string; crestUrl: string | null; color: string };
type Player = MatchInsights["players"]["home"][number];

const pc = (p: number) => `${Math.round(p * 100)} %`;
const POS: Record<string, string> = { FW: "Att.", MF: "Mil.", DF: "Déf." };

/** Une chance en chiffre et en jauge fine. */
function Meter({ label, p, color }: { label: string; p: number; color: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] text-ink-3">{label}</p>
      <p className="data text-sm font-semibold">{pc(p)}</p>
      <div className="mt-1 h-1 rounded-full bg-surface-3">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, p * 100)}%`, background: color }} />
      </div>
    </div>
  );
}

function Row({ p, color }: { p: Player; color: string }) {
  // valeur : la chance du modèle dépasse nettement celle du marché (marge retirée) et le pari rapporte en moyenne
  const value = p.scorerOdds !== null && p.marketScore !== null && p.score > p.marketScore * 1.1 && p.score * p.scorerOdds - 1 > 0.05;
  return (
    <li className="py-3">
      <div className="flex items-center gap-2">
        <p className="min-w-0 truncate text-sm font-medium">{p.name}</p>
        {p.position && <span className="shrink-0 text-[10px] text-ink-3">{POS[p.position] ?? p.position}</span>}
        {p.appear < 0.5 ? (
          <span className="shrink-0 rounded-full bg-warn/15 px-1.5 py-0.5 text-[10px] text-warn">incertain</span>
        ) : p.regular ? (
          <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] text-ink-2">titulaire</span>
        ) : null}
        {value && <span className="ml-auto shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-medium text-accent">Valeur</span>}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-3">
        <Meter label="Buteur" p={p.score} color={color} />
        <Meter label="1+ tir cadré" p={p.shotOnTarget} color={color} />
        <Meter label="Passeur" p={p.assist} color={color} />
      </div>
      {p.scorerOdds !== null && (
        <p className="mt-1.5 text-[11px] text-ink-3">
          Cote buteur <b className="data text-ink-2">{formatOdds(p.scorerOdds)}</b>
          {p.marketScore !== null && <> · marché {pc(p.marketScore)}</>}
        </p>
      )}
    </li>
  );
}

/** Joueurs à surveiller des deux équipes, d'après leurs derniers matchs et les buts attendus de ce match. */
export function PlayersCard({ home, away, players }: { home: Team; away: Team; players: MatchInsights["players"] }) {
  const sides = [
    { team: home, list: players.home },
    { team: away, list: players.away },
  ];
  if (!players.home.length && !players.away.length)
    return (
      <Card className="px-4 py-6 text-center text-xs text-ink-3">
        Pas encore assez de fiches de match détaillées pour ces équipes : les chances des joueurs apparaîtront au fil des matchs terminés.
      </Card>
    );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:gap-5">
      {sides.map(({ team, list }) => (
        <Card key={team.name} className="px-4 pt-4 sm:px-5">
          <div className="flex items-center gap-2">
            <TeamCrest src={team.crestUrl} short={team.shortName} name={team.name} size="sm" />
            <p className="truncate text-sm font-semibold">{team.name}</p>
            <i className="ml-auto size-2 shrink-0 rounded-full" style={{ background: team.color }} aria-hidden />
          </div>
          {list.length ? (
            <ul className={cn("mt-1 divide-y divide-line")}>
              {list.map((p) => (
                <Row key={p.playerRef} p={p} color={team.color} />
              ))}
            </ul>
          ) : (
            <p className="py-5 text-xs text-ink-3">Pas encore de fiches détaillées pour {team.name}.</p>
          )}
        </Card>
      ))}
      <p className="text-[10px] leading-relaxed text-ink-3 lg:col-span-2">
        Chances estimées par le Lab : présence sur les derniers matchs (les plus récents comptent double), part des buts, des passes et des tirs cadrés de chaque
        joueur, et buts attendus de son équipe pour ce match. « Incertain » : absent des derniers matchs. « Valeur » : le modèle donne au moins 10 % de chance de plus
        que la cote buteur, marge retirée. La compo officielle, publiée environ 1 h avant le match, reste la référence.
      </p>
    </div>
  );
}
