import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/server/db";
import { LAB_TAG } from "@/server/cache";
import { calibrate } from "@/server/agents/calibration";
import { labPicks, type LabPicks, type PickKind, type PlayerIn } from "@/server/agents/lab-picks";
import { getCalibration } from "./calibration";
import { getMatchInsights, type MatchInsights } from "./match-insights";
import { getLabToday } from "./lab-advice";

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
  return computePicks(matchId);
}

/** Pronos du Lab pour un match (sans cache). */
export async function computePicks(matchId: string): Promise<MatchPicks | null> {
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

/** Type de suivi des pronos du Lab (Suggestion.risk). */
export const PICK_RISK: Record<PickKind, string> = { sûr: "LAB_SUR", surprise: "LAB_SURPRISE", joueur: "LAB_JOUEUR" };
export const isPickRisk = (risk: string | null) => !!risk && risk.startsWith("LAB_");

/**
 * Enregistre les pronos du Lab (prono sûr, belle surprise, joueur) des matchs du billet, une fois le billet dévoilé :
 * suivi « papier », réglé après le match, pour le Bilan du Lab. Une seule fois par billet.
 */
export async function recordLabPicks(now = new Date()) {
  const today = await getLabToday(now);
  if (today.state !== "ready" || !today.debateId) return 0;
  const done = await db.suggestion.count({ where: { debateId: today.debateId, risk: { startsWith: "LAB_" } } });
  if (done) return 0;
  let n = 0;
  for (const m of today.matches) {
    if (new Date(m.kickoff).getTime() <= now.getTime()) continue;
    const r = await computePicks(m.matchId).catch(() => null);
    for (const p of r?.picks ?? []) {
      await db.suggestion.create({
        data: {
          debateId: today.debateId,
          agentId: "CHAIRMAN",
          kind: "SINGLE",
          market: p.market,
          selection: p.selection,
          odds: p.odds ?? p.minOdds,
          rationale: `${p.kind === "sûr" ? "Prono sûr" : p.kind === "surprise" ? "Belle surprise" : "Joueur"} — ${p.series?.text ?? "modèle du Lab"}`.slice(0, 600),
          confidence: p.p,
          status: "PROPOSED",
          risk: PICK_RISK[p.kind],
          stake: 0,
          expectedValue: p.value,
          support: JSON.stringify({ unpriced: !p.odds, kind: p.kind }),
          legs: {
            create: [{ matchId: m.matchId, matchLabel: m.label, competition: m.competition, market: p.market, selection: p.selection, odds: p.odds ?? p.minOdds, estimatedProbability: p.p, position: 0 }],
          },
        },
      });
      n++;
    }
  }
  return n;
}
