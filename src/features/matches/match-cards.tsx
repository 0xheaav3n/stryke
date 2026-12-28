import Link from "next/link";
import { Card } from "@/components/ui/card";
import { TeamCrest } from "@/components/ui/team-crest";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { TeamGame } from "./insights";

/**
 * Cartes courtes de la fiche match : une idée par carte, les deux couleurs d'équipe partout.
 * Buteurs sous le score, cotes 1N2, stats face à face, mini-classement, forme en pastilles.
 */

type Team = { name: string; shortName: string; crestUrl: string | null; color: string };
const pc = (p: number) => `${Math.round(p * 100)} %`;

/** Buteurs sous le score : ceux de chaque équipe de son côté, avec la minute. */
export function GoalLines({ goals }: { goals: { side: string; minute: number; player: string; detail: string | null }[] }) {
  if (!goals.length) return null;
  const line = (g: (typeof goals)[number]) => `${g.player} ${g.minute}'${/penalty|pénalty|péno/i.test(g.detail ?? "") ? " (p)" : /own|csc|contre son camp/i.test(g.detail ?? "") ? " (csc)" : ""}`;
  const side = (s: string) => goals.filter((g) => g.side === s).sort((a, b) => a.minute - b.minute);
  return (
    <div className="relative grid grid-cols-[1fr_auto_1fr] gap-3 px-4 pb-4 text-[12px] leading-relaxed text-ink/80 sm:px-8">
      <ul className="min-w-0 text-left">
        {side("HOME").map((g, i) => (
          <li key={i} className="truncate">{line(g)}</li>
        ))}
      </ul>
      <span aria-hidden className="pt-0.5 text-sm">⚽</span>
      <ul className="min-w-0 text-right">
        {side("AWAY").map((g, i) => (
          <li key={i} className="truncate">{line(g)}</li>
        ))}
      </ul>
    </div>
  );
}

/** Les cotes du match (meilleure cote 1, N, 2) et les probabilités qu'en tire le Lab. */
export function OddsStrip({ odds, probs, live, source }: { odds: { "1"?: number; X?: number; "2"?: number }; probs: { home: number; draw: number; away: number } | null; live: boolean; source: "marché" | "modèle" | null }) {
  const cells = [
    { k: "1", v: odds["1"], p: probs?.home },
    { k: "N", v: odds.X, p: probs?.draw },
    { k: "2", v: odds["2"], p: probs?.away },
  ];
  const priced = cells.some((c) => c.v);
  if (!priced && !probs) return null;
  return (
    <Card className="p-4">
      <p className="flex items-center gap-1.5 text-[15px] font-semibold">
        {priced ? "Les cotes" : "1 · N · 2"}
        {priced && live && <span className="text-xs font-medium text-warn">· en direct</span>}
      </p>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {cells.map((c) => (
          <div key={c.k} className="rounded-xl bg-surface-2 px-3 py-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-ink-3">{c.k}</span>
              {priced ? <b className="data text-sm text-accent">{c.v ? formatOdds(c.v) : "–"}</b> : c.p != null && <b className="data text-sm">{pc(c.p)}</b>}
            </div>
            {priced && c.p != null && <p className="data mt-0.5 text-[11px] text-ink-3">{pc(c.p)}</p>}
          </div>
        ))}
      </div>
      {probs && <p className="mt-2 text-[11px] text-ink-3">Probabilités {source === "marché" ? "des bookmakers, marge retirée" : "du modèle du Lab"}.</p>}
    </Card>
  );
}

/** Une statistique face à face : barres qui partent du centre, chacune à la couleur de son équipe. */
export function DuelBar({ label, home, away, unit, colors }: { label: string; home: number; away: number; unit: string | null; colors: { home: string; away: string } }) {
  const total = home + away || 1;
  const fmt = (v: number) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(v)}${unit ?? ""}`;
  return (
    <div>
      <p className="mb-1 text-center text-xs text-ink-2">{label}</p>
      <div className="flex items-center gap-2.5">
        <span className={cn("data w-10 text-[13px]", home >= away ? "font-semibold text-ink" : "text-ink-2")}>{fmt(home)}</span>
        <div className="flex h-[7px] flex-1 gap-0.5">
          <div className="flex flex-1 justify-end overflow-hidden rounded-l-full bg-surface-3">
            <div className="h-full rounded-l-full" style={{ width: `${(home / total) * 100}%`, background: colors.home, opacity: home >= away ? 1 : 0.55 }} />
          </div>
          <div className="flex-1 overflow-hidden rounded-r-full bg-surface-3">
            <div className="h-full rounded-r-full" style={{ width: `${(away / total) * 100}%`, background: colors.away, opacity: away >= home ? 1 : 0.55 }} />
          </div>
        </div>
        <span className={cn("data w-10 text-right text-[13px]", away >= home ? "font-semibold text-ink" : "text-ink-2")}>{fmt(away)}</span>
      </div>
    </div>
  );
}

/** Statistiques du match : possession en tête, puis chaque stat face à face. */
export function MatchStatsCard({ stats, home, away }: { stats: { id: number; key: string; label: string; home: number; away: number; unit: string | null }[]; home: Team; away: Team }) {
  const colors = { home: home.color, away: away.color };
  const poss = stats.find((s) => s.key === "possession");
  const rest = stats.filter((s) => s !== poss);
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <TeamCrest src={home.crestUrl} short={home.shortName} name={home.name} size="sm" />
        <p className="flex-1 text-center text-[15px] font-semibold">Statistiques du match</p>
        <TeamCrest src={away.crestUrl} short={away.shortName} name={away.name} size="sm" />
      </div>
      {poss && (
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="rounded-md px-2 py-0.5" style={{ background: home.color, color: readableOn(home.color) }}>{Math.round(poss.home)} %</span>
            <span className="font-medium text-ink-2">Possession</span>
            <span className="rounded-md px-2 py-0.5" style={{ background: away.color, color: readableOn(away.color) }}>{Math.round(poss.away)} %</span>
          </div>
          <div className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full">
            <i style={{ flex: poss.home, background: home.color }} />
            <i style={{ flex: poss.away, background: away.color }} />
          </div>
        </div>
      )}
      <div className="mt-2 space-y-3.5">
        {rest.map((s) => (
          <DuelBar key={s.id} label={s.label} home={s.home} away={s.away} unit={s.unit} colors={colors} />
        ))}
      </div>
    </Card>
  );
}

/** Texte noir ou blanc selon la couleur du fond. */
function readableOn(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#fff";
  const n = parseInt(m[1]!, 16);
  const y = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return y > 160 ? "#0a0a0b" : "#fff";
}

type StandingRow = { position: number; played: number; goalsFor: number; goalsAgainst: number; points: number };

/** Le classement réduit aux deux équipes du match, dans l'ordre du classement. */
export function MiniStandings({ competition, competitionId, rows }: { competition: string; competitionId: string; rows: { team: Team; s: StandingRow | null }[] }) {
  const list = rows.filter((r): r is { team: Team; s: StandingRow } => !!r.s).sort((a, b) => a.s.position - b.s.position);
  if (!list.length) return null;
  return (
    <Card className="p-4">
      <div className="flex items-center">
        <p className="text-[15px] font-semibold">Classement · {competition}</p>
        <Link href={`/classement?c=${encodeURIComponent(competitionId)}`} className="ml-auto text-xs font-medium text-accent">
          Voir tout ›
        </Link>
      </div>
      <table className="data mt-2 w-full text-[13px]">
        <thead>
          <tr className="text-[11px] text-ink-3">
            <th className="w-6 py-1 text-left font-medium">#</th>
            <th className="py-1 text-left font-medium">Équipe</th>
            <th className="w-8 py-1 text-right font-medium">J</th>
            <th className="w-12 py-1 text-right font-medium">Diff</th>
            <th className="w-10 py-1 text-right font-medium">Pts</th>
          </tr>
        </thead>
        <tbody>
          {list.map(({ team, s }) => {
            const diff = s.goalsFor - s.goalsAgainst;
            return (
              <tr key={team.name} className="border-t border-line">
                <td className="py-2 text-ink-3">{s.position}</td>
                <td className="py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <TeamCrest src={team.crestUrl} short={team.shortName} name={team.name} size="sm" />
                    <span className="truncate font-sans">{team.name}</span>
                  </span>
                </td>
                <td className="py-2 text-right">{s.played}</td>
                <td className={cn("py-2 text-right", diff > 0 ? "text-pos" : diff < 0 ? "text-neg" : "text-ink-2")}>{diff > 0 ? `+${diff}` : diff}</td>
                <td className="py-2 text-right font-semibold">{s.points}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

const TONE = { V: "bg-pos", N: "bg-ink-3", D: "bg-neg" } as const;

/** Les 5 derniers matchs de chaque équipe : pastille V / N / D, adversaire et score (le plus récent à droite). */
export function RecentForm({ home, away }: { home: { team: Team; games: TeamGame[] }; away: { team: Team; games: TeamGame[] } }) {
  if (!home.games.length && !away.games.length) return null;
  return (
    <Card className="p-4">
      <p className="text-[15px] font-semibold">Forme récente</p>
      {[home, away].map(({ team, games }) => {
        const last = [...games].sort((a, b) => +b.kickoff - +a.kickoff).slice(0, 5).reverse();
        const res = last.map((g) => (g.gf > g.ga ? "V" : g.gf < g.ga ? "D" : "N") as keyof typeof TONE);
        const pts = res.reduce((n, r) => n + (r === "V" ? 3 : r === "N" ? 1 : 0), 0);
        return (
          <div key={team.name} className="mt-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <TeamCrest src={team.crestUrl} short={team.shortName} name={team.name} size="sm" />
              <span className="truncate">{team.name}</span>
              {last.length > 0 && <span className="data ml-auto text-[11px] font-normal text-ink-3">{pts} pts / {last.length * 3}</span>}
            </div>
            {last.length ? (
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {last.map((g, i) => (
                  <div key={g.matchId} className="overflow-hidden rounded-xl bg-surface-2 text-center" title={`${g.home ? "contre" : "à"} ${g.opponent.name}`}>
                    <b className={cn("block py-0.5 text-[11px] text-bg", TONE[res[i]!])}>{res[i]}</b>
                    <div className="flex flex-col items-center gap-1 pb-1.5 pt-2">
                      <TeamCrest src={g.opponent.crestUrl} short={g.opponent.shortName} name={g.opponent.name} size="sm" />
                      <span className="data text-[11px] text-ink-2">{g.home ? `${g.gf}-${g.ga}` : `${g.ga}-${g.gf}`}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-ink-3">Pas encore de match joué dans nos données.</p>
            )}
          </div>
        );
      })}
    </Card>
  );
}
