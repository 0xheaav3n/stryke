"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Card } from "@/components/ui/card";
import { TeamCrest } from "@/components/ui/team-crest";
import { cn } from "@/lib/cn";
import { PLAYER_METRICS, series, TEAM_METRICS, type Metric, type PlayerGame, type PlayerProfile, type TeamGame } from "./insights";

type Team = { name: string; shortName: string; crestUrl: string | null; color: string };
type Side = { games: TeamGame[]; players: { profile: PlayerProfile; games: PlayerGame[] }[] };

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(".", ","));
const shortDate = (d: Date) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(new Date(d));

/** Barres des derniers matchs : vert quand le seuil est atteint, rouge sinon, gris si la donnée manque. */
function Bars<T extends { matchId: string; kickoff: Date; opponent: { name: string; shortName: string; crestUrl: string | null } }>({ games, metric, threshold }: { games: T[]; metric: Metric<T>; threshold: number }) {
  const s = series(games, metric, threshold);
  const top = Math.max(threshold + 1, ...s.values.map((v) => v ?? 0));
  const line = (threshold / top) * 100;
  return (
    <div>
      <div className="grid grid-cols-2 text-center">
        <div>
          <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">Moyenne</p>
          <p className="figure text-2xl">{s.average === null ? "—" : fmt(Math.round(s.average * 10) / 10)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">Fréquence {threshold}+</p>
          <p className={cn("figure text-2xl", s.n && s.hits / s.n >= 0.6 ? "text-pos" : s.n && s.hits / s.n <= 0.3 ? "text-neg" : "text-ink")}>
            {s.n ? `${Math.round((s.hits / s.n) * 100)} %` : "—"} <span className="text-sm text-ink-3">({s.hits}/{s.n})</span>
          </p>
        </div>
      </div>
      <div className="relative mt-4 h-40">
        <div className="absolute inset-x-0 border-t border-dashed border-ink-3/60" style={{ bottom: `${line}%` }} aria-hidden>
          <span className="absolute -left-0.5 -top-2.5 rounded-full bg-ink px-1.5 text-[10px] font-semibold leading-5 text-bg">{threshold}+</span>
        </div>
        <div className="flex h-full items-end gap-1.5 pl-8">
          {s.values.map((v, i) => {
            const hit = v !== null && v >= threshold;
            return (
              <div key={games[i]!.matchId} className="flex h-full flex-1 flex-col justify-end" title={`${shortDate(games[i]!.kickoff)} · ${games[i]!.opponent.name} : ${v ?? "absent"}`}>
                <span className={cn("mb-0.5 text-center text-[10px] font-semibold", v === null ? "text-ink-3" : "text-ink-2")}>{v === null ? "–" : fmt(v)}</span>
                <span
                  className={cn("block w-full rounded-t-md transition-[height] duration-500 ease-[var(--ease-out-soft)]", v === null ? "bg-surface-3" : hit ? "bg-pos" : "bg-neg")}
                  style={{ height: v === null ? 3 : v === 0 ? 3 : `${(v / top) * 100}%` }}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-1.5 flex gap-1.5 pl-8">
        {games.map((g) => (
          <span key={g.matchId} className="flex flex-1 justify-center">
            <TeamCrest src={g.opponent.crestUrl} short={g.opponent.shortName} name={g.opponent.name} size="xs" />
          </span>
        ))}
      </div>
    </div>
  );
}

function Chips<T extends string>({ items, value, onChange, color }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; color?: string }) {
  return (
    <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
      {items.map((it) => (
        <button
          key={it.id}
          onClick={() => onChange(it.id)}
          className={cn("min-h-9 shrink-0 rounded-full border px-3 text-xs transition-colors", value === it.id ? "border-transparent bg-ink font-medium text-bg" : "border-line-strong text-ink-2 hover:text-ink")}
          style={value === it.id && color ? { background: color, color: "#0a0a0b" } : undefined}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button aria-label="Baisser le seuil" onClick={() => onChange(Math.max(1, value - 1))} className="grid size-9 place-items-center rounded-full border border-line-strong text-ink-2 hover:text-ink">
        <Minus className="size-3.5" />
      </button>
      <span className="data w-10 text-center text-sm font-semibold">{value}+</span>
      <button aria-label="Monter le seuil" onClick={() => onChange(value + 1)} className="grid size-9 place-items-center rounded-full border border-line-strong text-ink-2 hover:text-ink">
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

/** Séries des 10 derniers matchs : d'une équipe, ou d'un de ses joueurs clés. */
export function SeriesCard({ home, away, data }: { home: Team; away: Team; data: { home: Side; away: Side } }) {
  const [side, setSide] = useState<"home" | "away">("home");
  const [mode, setMode] = useState<"team" | "player">("team");
  const [teamMetric, setTeamMetric] = useState(TEAM_METRICS[0]!.key);
  const [playerMetric, setPlayerMetric] = useState(PLAYER_METRICS[0]!.key);
  const [player, setPlayer] = useState<Record<string, string>>({});
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const team = side === "home" ? home : away;
  const d = data[side];
  // mesures d'équipe disponibles : celles qui ont au moins une valeur sur ces matchs
  const teamMetrics = TEAM_METRICS.filter((m) => d.games.some((g) => m.value(g) !== null));
  // aucune statistique d'équipe connue (matchs sans stats) : on garde la première mesure, les barres seront vides
  const tm = teamMetrics.find((m) => m.key === teamMetric) ?? teamMetrics[0] ?? TEAM_METRICS[0]!;
  const pm = PLAYER_METRICS.find((m) => m.key === playerMetric)!;
  const chosen = d.players.find((p) => p.profile.playerRef === player[side]) ?? d.players[0];
  const metric = mode === "team" ? tm : pm;
  const tKey = `${mode}:${metric.key}`;
  const threshold = thresholds[tKey] ?? metric.threshold;
  const setThreshold = (v: number) => setThresholds((t) => ({ ...t, [tKey]: v }));

  return (
    <Card className="px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-ink-3">Séries · 10 derniers matchs</p>
        <div className="flex rounded-full bg-surface-2 p-0.5 text-xs">
          {(["team", "player"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={cn("min-h-8 rounded-full px-3", mode === m ? "bg-surface-3 font-medium text-ink" : "text-ink-3")}>
              {m === "team" ? "Équipe" : "Joueurs"}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(["home", "away"] as const).map((s) => {
          const t = s === "home" ? home : away;
          return (
            <button key={s} onClick={() => setSide(s)} className={cn("flex min-h-11 items-center gap-2 rounded-xl border px-3 text-left text-sm transition-colors", side === s ? "border-line-strong bg-surface-2" : "border-line text-ink-3")}>
              <TeamCrest src={t.crestUrl} short={t.shortName} name={t.name} size="sm" />
              <span className="truncate">{t.name}</span>
              {side === s && <i className="ml-auto size-2 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden />}
            </button>
          );
        })}
      </div>

      {mode === "player" && (
        <div className="mt-3">
          {d.players.length ? (
            <Chips items={d.players.map((p) => ({ id: p.profile.playerRef, label: p.profile.name }))} value={chosen?.profile.playerRef ?? ""} onChange={(v) => setPlayer((x) => ({ ...x, [side]: v }))} color={team.color} />
          ) : (
            <p className="text-xs text-ink-3">Pas encore de statistiques de joueurs pour {team.name} : elles arrivent au fil des matchs terminés.</p>
          )}
        </div>
      )}
      <div className="mt-3">
        <Chips
          items={(mode === "team" ? teamMetrics : PLAYER_METRICS).map((m) => ({ id: m.key, label: m.label }))}
          value={metric.key}
          onChange={(v) => (mode === "team" ? setTeamMetric(v) : setPlayerMetric(v))}
        />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="min-w-0 text-xs text-ink-2">
          {mode === "player" && chosen ? (
            <>
              <b className="text-ink">{chosen.profile.name}</b> · {chosen.profile.goals} but{chosen.profile.goals > 1 ? "s" : ""}, {chosen.profile.assists} passe{chosen.profile.assists > 1 ? "s" : ""} déc. en {chosen.profile.games} matchs
            </>
          ) : (
            <>Seuil réglable : {metric.label.toLowerCase()} atteint ou dépassé</>
          )}
        </p>
        <Stepper value={threshold} onChange={setThreshold} />
      </div>
      <div className="mt-4">
        {mode === "team" ? (
          d.games.length ? <Bars games={d.games} metric={tm} threshold={threshold} /> : <p className="py-6 text-center text-xs text-ink-3">Aucun match terminé de {team.name} dans les données.</p>
        ) : chosen ? (
          <Bars games={chosen.games} metric={pm} threshold={threshold} />
        ) : null}
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-ink-3">
        Du plus ancien (à gauche) au plus récent. {mode === "player" ? "« – » : n'a pas joué ce match. " : ""}Données : scores et fiches de match (ESPN).
      </p>
    </Card>
  );
}
