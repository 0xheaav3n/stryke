"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { TeamCrest } from "@/components/ui/team-crest";
import { cn } from "@/lib/cn";
import { RADAR_AXES, radarPoints, teamProfile, type PlayerProfile, type RadarKey, type TeamGame, type TeamProfile } from "./insights";

type Team = { name: string; shortName: string; crestUrl: string | null; color: string };
type Averages = Record<string, Record<RadarKey, number> | null>;

const f1 = (v: number) => v.toFixed(1).replace(".", ",");
const f2 = (v: number) => (v >= 10 ? f1(v) : v.toFixed(2).replace(".", ","));
const pct = (v: number) => `${Math.round(v * 100)} %`;
const POS: Record<string, string> = { FW: "Attaquant", MF: "Milieu", DF: "Défenseur", GK: "Gardien" };

/** Une ligne du face-à-face : deux barres opposées, la meilleure valeur dans la couleur de son équipe. */
function Duel({ label, a, b, fmt, ca, cb, lowerIsBetter }: { label: string; a: number | null; b: number | null; fmt: (v: number) => string; ca: string; cb: string; lowerIsBetter?: boolean }) {
  if (a === null || b === null) return null;
  const max = Math.max(a, b) || 1;
  const aWins = lowerIsBetter ? a < b : a > b;
  const bWins = lowerIsBetter ? b < a : b > a;
  return (
    <div>
      <p className="mb-1 text-center text-[11px] text-ink-3">{label}</p>
      <div className="flex items-center gap-2">
        <b className={cn("data w-10 text-left text-xs", aWins ? "text-ink" : "text-ink-3")}>{fmt(a)}</b>
        <span className="flex h-1.5 flex-1 justify-end rounded-full bg-surface-3">
          <i className="block h-full rounded-full transition-[width] duration-700 ease-[var(--ease-out-soft)]" style={{ width: `${(a / max) * 100}%`, background: aWins ? ca : "var(--color-line-strong)" }} />
        </span>
        <span className="flex h-1.5 flex-1 rounded-full bg-surface-3">
          <i className="block h-full rounded-full transition-[width] duration-700 ease-[var(--ease-out-soft)]" style={{ width: `${(b / max) * 100}%`, background: bWins ? cb : "var(--color-line-strong)" }} />
        </span>
        <b className={cn("data w-10 text-right text-xs", bWins ? "text-ink" : "text-ink-3")}>{fmt(b)}</b>
      </div>
    </div>
  );
}

/** Radar de deux joueurs : chaque axe rapporté à la moyenne de leur poste (cercle pointillé = moyenne). */
function Radar({ players }: { players: { profile: PlayerProfile; color: string; average: Record<RadarKey, number> | null }[] }) {
  const S = 220, C = S / 2, R = 78;
  const n = RADAR_AXES.length;
  const at = (i: number, r: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [C + Math.cos(a) * R * r, C + Math.sin(a) * R * r] as const;
  };
  const poly = (rs: number[]) => rs.map((r, i) => at(i, Math.max(0.04, r)).join(",")).join(" ");
  const shown = players.filter((p) => p.average);
  if (!shown.length) return <p className="py-4 text-center text-xs text-ink-3">Pas encore assez de joueurs à ce poste dans le championnat pour situer ces profils.</p>;
  return (
    <svg viewBox={`-36 0 ${S + 72} ${S}`} className="mx-auto h-60 w-full max-w-80" role="img" aria-label="Profil des joueurs comparé à la moyenne de leur poste">
      {[0.25, 0.5, 0.75, 1].map((r) => (
        <polygon key={r} points={poly(Array(n).fill(r))} className={cn("fill-none", r === 0.5 ? "stroke-ink-3" : "stroke-line-strong")} strokeDasharray={r === 0.5 ? "3 3" : undefined} />
      ))}
      {RADAR_AXES.map((ax, i) => {
        const [x, y] = at(i, 1);
        const [lx, ly] = at(i, 1.24);
        return (
          <g key={ax.key}>
            <line x1={C} y1={C} x2={x} y2={y} className="stroke-line-strong" />
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" className="fill-ink-2 text-[9px]">
              {ax.label}
            </text>
          </g>
        );
      })}
      {shown.map((p) => {
        const pts = radarPoints(p.profile.perGame, p.average!);
        return <polygon key={p.profile.playerRef} points={poly(pts.map((x) => x.r))} fill={p.color} fillOpacity={0.22} stroke={p.color} strokeWidth={1.6} strokeLinejoin="round" />;
      })}
    </svg>
  );
}

function PlayerPicker({ list, value, onChange, team }: { list: PlayerProfile[]; value: string; onChange: (v: string) => void; team: Team }) {
  return (
    <label className="block min-w-0">
      <span className="sr-only">Joueur de {team.name}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="min-h-11 w-full truncate rounded-xl border border-line-strong bg-surface-2 px-3 text-sm text-ink">
        {list.map((p) => (
          <option key={p.playerRef} value={p.playerRef}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Face-à-face des deux équipes (moyennes des 10 derniers matchs) ou de deux joueurs, avec leur profil radar. */
export function FaceOff({ home, away, games, players, averages }: { home: Team; away: Team; games: { home: TeamGame[]; away: TeamGame[] }; players: { home: PlayerProfile[]; away: PlayerProfile[] }; averages: Averages }) {
  const [mode, setMode] = useState<"teams" | "players">("teams");
  const [pa, setPa] = useState(players.home[0]?.playerRef ?? "");
  const [pb, setPb] = useState(players.away[0]?.playerRef ?? "");
  const th: TeamProfile | null = teamProfile(games.home);
  const ta: TeamProfile | null = teamProfile(games.away);
  const A = players.home.find((p) => p.playerRef === pa) ?? players.home[0];
  const B = players.away.find((p) => p.playerRef === pb) ?? players.away[0];
  const avgOf = (p?: PlayerProfile) => (p?.position ? averages[p.position] ?? null : null);

  return (
    <Card className="px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-ink-3">Face-à-face</p>
        <div className="flex rounded-full bg-surface-2 p-0.5 text-xs">
          {(["teams", "players"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={cn("min-h-8 rounded-full px-3", mode === m ? "bg-surface-3 font-medium text-ink" : "text-ink-3")}>
              {m === "teams" ? "Équipes" : "Joueurs"}
            </button>
          ))}
        </div>
      </div>

      {mode === "teams" ? (
        th && ta ? (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 text-center">
              {[home, away].map((t) => (
                <div key={t.name} className="flex flex-col items-center gap-1.5">
                  <TeamCrest src={t.crestUrl} short={t.shortName} name={t.name} size="md" />
                  <b className="truncate text-sm">{t.name}</b>
                </div>
              ))}
            </div>
            <div className="mt-4 space-y-3">
              <Duel label="Buts marqués par match" a={th.goalsFor} b={ta.goalsFor} fmt={f2} ca={home.color} cb={away.color} />
              <Duel label="Buts encaissés par match" a={th.goalsAgainst} b={ta.goalsAgainst} fmt={f2} ca={home.color} cb={away.color} lowerIsBetter />
              <Duel label="Tirs par match" a={th.shots} b={ta.shots} fmt={f1} ca={home.color} cb={away.color} />
              <Duel label="Tirs cadrés par match" a={th.shotsOnTarget} b={ta.shotsOnTarget} fmt={f1} ca={home.color} cb={away.color} />
              <Duel label="Possession" a={th.possession} b={ta.possession} fmt={(v) => `${Math.round(v)} %`} ca={home.color} cb={away.color} />
              <Duel label="Corners par match" a={th.corners} b={ta.corners} fmt={f1} ca={home.color} cb={away.color} />
              <Duel label="Matchs sans encaisser" a={th.cleanSheets} b={ta.cleanSheets} fmt={pct} ca={home.color} cb={away.color} />
              <Duel label="Matchs à plus de 2,5 buts" a={th.over25} b={ta.over25} fmt={pct} ca={home.color} cb={away.color} />
              <Duel label="Les deux équipes marquent" a={th.btts} b={ta.btts} fmt={pct} ca={home.color} cb={away.color} />
              <Duel label="Cartons par match" a={th.cards} b={ta.cards} fmt={f1} ca={home.color} cb={away.color} lowerIsBetter />
            </div>
            <p className="mt-3 text-[10px] text-ink-3">
              Moyennes sur les {th.games} et {ta.games} derniers matchs, toutes compétitions suivies.
            </p>
          </>
        ) : (
          <p className="py-6 text-center text-xs text-ink-3">Pas assez de matchs terminés dans les données pour comparer ces équipes.</p>
        )
      ) : A && B ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <PlayerPicker list={players.home} value={A.playerRef} onChange={setPa} team={home} />
            <PlayerPicker list={players.away} value={B.playerRef} onChange={setPb} team={away} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-ink-3">
            {[A, B].map((p, i) => (
              <p key={p.playerRef} className={cn("flex items-center gap-1.5", i === 1 && "justify-end")}>
                <i className="size-2 rounded-full" style={{ background: i === 0 ? home.color : away.color }} aria-hidden />
                {p.position ? POS[p.position] : "Poste inconnu"} · {p.games} matchs
              </p>
            ))}
          </div>
          <div className="mt-4 space-y-3">
            <Duel label="Buts" a={A.goals} b={B.goals} fmt={String} ca={home.color} cb={away.color} />
            <Duel label="Passes décisives" a={A.assists} b={B.assists} fmt={String} ca={home.color} cb={away.color} />
            <Duel label="Tirs par match" a={A.perGame.shots} b={B.perGame.shots} fmt={f1} ca={home.color} cb={away.color} />
            <Duel label="Tirs cadrés par match" a={A.perGame.shotsOnTarget} b={B.perGame.shotsOnTarget} fmt={f1} ca={home.color} cb={away.color} />
            <Duel label="Fautes subies par match" a={A.perGame.foulsSuffered} b={B.perGame.foulsSuffered} fmt={f1} ca={home.color} cb={away.color} />
            <Duel label="Cartons" a={A.cards} b={B.cards} fmt={String} ca={home.color} cb={away.color} lowerIsBetter />
          </div>
          <div className="mt-5 border-t border-line pt-4">
            <p className="mb-1 text-center text-[11px] text-ink-3">Profil par match, comparé à la moyenne de leur poste (pointillés)</p>
            <Radar
              players={[
                { profile: A, color: home.color, average: avgOf(A) },
                { profile: B, color: away.color, average: avgOf(B) },
              ]}
            />
          </div>
          <p className="mt-2 text-[10px] text-ink-3">Sur les 10 derniers matchs de leur équipe. ESPN ne publie ni note ni passes des joueurs : le profil porte sur les données réellement fournies.</p>
        </>
      ) : (
        <p className="py-6 text-center text-xs text-ink-3">Pas encore de statistiques de joueurs pour ces équipes : elles arrivent au fil des matchs terminés.</p>
      )}
    </Card>
  );
}
