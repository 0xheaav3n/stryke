import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/server/db";
import { LAB_TAG } from "@/server/cache";
import { calibrate } from "@/server/agents/calibration";
import { labPicks, type LabPicks, type PlayerIn } from "@/server/agents/lab-picks";
import { getCalibration } from "./calibration";
import { getMatchInsights, type MatchInsights } from "./match-insights";

export interface MatchPicks extends LabPicks {
  /** 1N2 du Lab (modèle calibré) et des bookmakers (marge retirée), pour l'écart */
  lab: { home: number; draw: number; away: number } | null;
  market: { home: number; draw: number; away: number } | null;
  xg: { home: number; away: number };
}

type Side = MatchInsights["home"];

/** Joueurs du modèle avec leur série de tirs cadrés (matchs joués). */
function playersOf(ranked: MatchInsights["players"]["home"], side: Side): PlayerIn[] {
  return ranked.map((p) => {
    const games = side.players.find((x) => x.profile.playerRef === p.playerRef)?.games.filter((g) => g.line) ?? [];
    return { ...p, sot: games.length ? { hit: games.filter((g) => (g.line!.shotsOnTarget ?? 0) >= 1).length, n: games.length } : null };
  });
}

/** Les pronos du Lab à partir des données de la fiche match (sans les cotes, sauf pour la valeur). */
export async function picksFromInsights(
  m: { homeTeam: { name: string }; awayTeam: { name: string }; odds: { market: string; selection: string; price: number; avgPrice: number | null }[] },
  ins: MatchInsights,
): Promise<MatchPicks | null> {
  const xg = ins.scenario?.expectedGoals;
  if (!xg) return null;
  const curve = (await getCalibration(new Date()).catch(() => null))?.model ?? [];
  const fix = (p: number) => calibrate(p, curve);
  const r = labPicks({
    names: { home: m.homeTeam.name, away: m.awayTeam.name },
    lambdas: xg,
    fix,
    games: { home: ins.home.games, away: ins.away.games },
    players: { home: playersOf(ins.players.home, ins.home), away: playersOf(ins.players.away, ins.away) },
    odds: m.odds,
  });
  if (!r) return null;
  const mx = ins.scenario!.matrix;
  let lab: MatchPicks["lab"] = null;
  if (mx) {
    let h = 0, d = 0, a = 0;
    mx.forEach((row, i) => row.forEach((v, j) => (i > j ? (h += v) : i === j ? (d += v) : (a += v))));
    const f = [fix(h), fix(d), fix(a)];
    const s = f[0]! + f[1]! + f[2]! || 1;
    lab = { home: f[0]! / s, draw: f[1]! / s, away: f[2]! / s };
  }
  const market = ins.scenario!.source === "marché" ? ins.scenario!.outcome : null;
  return { ...r, lab, market, xg };
}

/** Pronos du Lab pour un match à venir, gardés une heure (`hour` : AAAA-MM-JJTHH). */
export async function labPicksFor(matchId: string, hour: string): Promise<MatchPicks | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(LAB_TAG);
  void hour;
  const m = await db.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      competitionId: true,
      homeTeamId: true,
      awayTeamId: true,
      kickoff: true,
      status: true,
      homeTeam: { select: { id: true, name: true, crestUrl: true, colors: true } },
      awayTeam: { select: { id: true, name: true, crestUrl: true, colors: true } },
      odds: { select: { market: true, selection: true, price: true, avgPrice: true } },
    },
  });
  if (!m) return null;
  const ins = await getMatchInsights(m).catch(() => null);
  return ins ? picksFromInsights(m, ins) : null;
}
