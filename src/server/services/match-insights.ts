import "server-only";
import { calibrate } from "@/server/agents/calibration";
import { getCalibration } from "./calibration";
import { db } from "@/server/db";
import { blendShots, devig, leagueBase, scoreModel, shotRates, teamRates, type ShotMatch } from "@/server/agents/quant-engine";
import { legPick } from "@/features/bankroll/combo";
import { keyPlayers, matrixShare, outcomeOf, playerProfile, positionAverage, topScores, type PlayerGame, type PlayerLine, type PlayerProfile, type TeamGame } from "@/features/matches/insights";
import { teamColors } from "./team-colors";
import { teamPlayerProps } from "@/features/matches/player-props";
import { findPlayer, SCORER_MARGIN } from "@/server/agents/quant-engine";

/**
 * Données de la fiche match : scénario (1N2 du marché ou du modèle, scores probables), sélection du Lab,
 * séries des 10 derniers matchs des deux équipes et de leurs joueurs, face-à-face et moyennes des postes.
 */

const SERIES_GAMES = 10;

type MatchLite = {
  id: string;
  competitionId: string;
  homeTeamId: string;
  awayTeamId: string;
  kickoff: Date;
  status: string;
  homeTeam: { id: string; name: string; crestUrl: string | null; colors?: string | null };
  awayTeam: { id: string; name: string; crestUrl: string | null; colors?: string | null };
  odds: { market: string; selection: string; price: number; avgPrice: number | null }[];
};

/** 10 derniers matchs terminés d'une équipe avant `before`, du plus ancien au plus récent, avec leurs stats. */
async function lastGames(teamId: string, before: Date) {
  const rows = await db.match.findMany({
    where: { status: "FINISHED", isDemo: false, kickoff: { lt: before }, homeScore: { not: null }, awayScore: { not: null }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
    orderBy: { kickoff: "desc" },
    take: SERIES_GAMES,
    select: {
      id: true,
      kickoff: true,
      homeTeamId: true,
      homeScore: true,
      awayScore: true,
      homeTeam: { select: { name: true, shortName: true, crestUrl: true } },
      awayTeam: { select: { name: true, shortName: true, crestUrl: true } },
      stats: { select: { key: true, home: true, away: true } },
      playerStats: { where: { teamId }, select: { playerRef: true, name: true, position: true, starter: true, goals: true, assists: true, shots: true, shotsOnTarget: true, foulsSuffered: true, yellow: true, red: true } },
      detailsAt: true,
    },
  });
  return rows.reverse().map((r) => {
    const home = r.homeTeamId === teamId;
    const game: TeamGame = {
      matchId: r.id,
      kickoff: r.kickoff,
      home,
      opponent: home ? r.awayTeam : r.homeTeam,
      gf: (home ? r.homeScore : r.awayScore)!,
      ga: (home ? r.awayScore : r.homeScore)!,
      stats: Object.fromEntries(r.stats.map((s) => [s.key, (home ? [s.home, s.away] : [s.away, s.home]) as [number, number]])),
    };
    return { game, players: r.playerStats, detailed: !!r.detailsAt };
  });
}

type Last = Awaited<ReturnType<typeof lastGames>>;

/** Lignes de match des joueurs (pour profils, séries et joueurs clés), uniquement sur les matchs détaillés. */
function playerSide(last: Last) {
  const detailed = last.filter((g) => g.detailed);
  const lines: PlayerLine[] = detailed.flatMap((g) => g.players);
  const players = keyPlayers(lines);
  const gamesOf = (ref: string): PlayerGame[] =>
    detailed.map((g) => {
      const l = g.players.find((p) => p.playerRef === ref);
      return { matchId: g.game.matchId, kickoff: g.game.kickoff, opponent: g.game.opponent, line: l ? { goals: l.goals, assists: l.assists, shots: l.shots, shotsOnTarget: l.shotsOnTarget, foulsSuffered: l.foulsSuffered, yellow: l.yellow, red: l.red } : null };
    });
  return { players: players.map((p) => ({ profile: p, games: gamesOf(p.playerRef) })), detailedGames: detailed.length };
}

/** Moyennes par poste dans la compétition (joueurs avec au moins 3 matchs), pour situer un joueur sur le radar. */
async function positionAverages(competitionId: string, since: Date) {
  const rows = await db.playerMatchStat.findMany({
    where: { match: { competitionId, kickoff: { gte: since } } },
    select: { playerRef: true, name: true, position: true, goals: true, assists: true, shots: true, shotsOnTarget: true, foulsSuffered: true, yellow: true, red: true },
  });
  const by = new Map<string, PlayerLine[]>();
  for (const r of rows) by.set(r.playerRef, [...(by.get(r.playerRef) ?? []), r]);
  const profiles = [...by.values()].map(playerProfile).filter((p): p is PlayerProfile => !!p);
  return { FW: positionAverage(profiles, "FW"), MF: positionAverage(profiles, "MF"), DF: positionAverage(profiles, "DF") };
}

/** Scénario : 1N2 du marché (marge retirée) si les cotes existent, sinon du modèle ; scores probables du modèle. */
async function scenario(m: MatchLite) {
  const since = new Date(m.kickoff.getTime() - 365 * 86400_000);
  const [rows, hs, as] = await Promise.all([
    db.match.findMany({
      where: { competitionId: m.competitionId, status: "FINISHED", kickoff: { gte: since, lt: m.kickoff }, homeScore: { not: null }, awayScore: { not: null } },
      select: { kickoff: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true, stats: { where: { key: "shots_on_target" }, select: { home: true, away: true } } },
    }),
    db.standing.findUnique({ where: { competitionId_teamId: { competitionId: m.competitionId, teamId: m.homeTeamId } } }),
    db.standing.findUnique({ where: { competitionId_teamId: { competitionId: m.competitionId, teamId: m.awayTeamId } } }),
  ]);
  const past = rows.map((r) => ({ date: r.kickoff, homeId: r.homeTeamId, awayId: r.awayTeamId, homeGoals: r.homeScore!, awayGoals: r.awayScore! }));
  const base = leagueBase(past);
  const now = m.kickoff;
  const shots: ShotMatch[] = rows.flatMap((r) => (r.stats[0] ? [{ date: r.kickoff, homeId: r.homeTeamId, awayId: r.awayTeamId, homeSot: r.stats[0].home, awaySot: r.stats[0].away }] : []));
  const hr = blendShots(teamRates(m.homeTeamId, past, base, now, hs), shotRates(m.homeTeamId, shots, now));
  const ar = blendShots(teamRates(m.awayTeamId, past, base, now, as), shotRates(m.awayTeamId, shots, now));
  const model = hr.n >= 3 && ar.n >= 3 ? scoreModel(hr, ar, base) : null;

  const q = (s: string) => m.odds.find((o) => o.market === "1X2" && o.selection === s);
  const q1 = q("1"), qx = q("X"), q2 = q("2");
  const market = q1 && qx && q2 ? devig([q1.avgPrice ?? q1.price, qx.avgPrice ?? qx.price, q2.avgPrice ?? q2.price]).probs : null;
  // modèle de buts seul : trop sûr de lui sur l'historique, ses probabilités passent par le calibrage
  const curve = model ? (await getCalibration(new Date()).catch(() => null))?.model ?? [] : [];
  const fix = (p: number) => calibrate(p, curve);
  const raw = !market && model ? outcomeOf(model.matrix) : null;
  const fixed = raw ? [fix(raw.home), fix(raw.draw), fix(raw.away)] : null;
  const sum = fixed ? fixed[0]! + fixed[1]! + fixed[2]! : 1;
  const outcome = market ? { home: market[0]!, draw: market[1]!, away: market[2]! } : fixed ? { home: fixed[0]! / sum, draw: fixed[1]! / sum, away: fixed[2]! / sum } : null;
  if (!outcome) return null;
  return {
    outcome,
    source: market ? ("marché" as const) : ("modèle" as const),
    scores: model ? topScores(model.matrix, 3) : [],
    over25: model ? fix(matrixShare(model.matrix, (h, a) => h + a > 2)) : null,
    btts: model ? fix(matrixShare(model.matrix, (h, a) => h > 0 && a > 0)) : null,
    expectedGoals: model ? { home: model.lambdaHome, away: model.lambdaAway } : null,
    // grille des scores (arrondie) : combiné d'un même match, calculé sur l'appareil
    matrix: model ? model.matrix.slice(0, 9).map((row) => row.slice(0, 9).map((v) => Math.round(v * 1e5) / 1e5)) : null,
  };
}

/** Dernière sélection du Lab sur ce match (prono, pari de valeur ou option de la table). */
async function labPick(m: MatchLite) {
  const legs = await db.suggestionLeg.findMany({
    where: { matchId: m.id, suggestion: { risk: { not: null }, kind: "SINGLE" } },
    orderBy: { suggestion: { createdAt: "desc" } },
    take: 3,
    select: { market: true, selection: true, odds: true, estimatedProbability: true, result: true, suggestion: { select: { rationale: true, risk: true, createdAt: true, expectedValue: true } } },
  });
  const label = `${m.homeTeam.name} – ${m.awayTeam.name}`;
  return legs.map((l) => ({
    pick: legPick(label, l.market, l.selection),
    odds: l.odds,
    probability: l.estimatedProbability,
    value: l.suggestion.risk === "CARTE",
    expectedValue: l.suggestion.expectedValue,
    why: l.suggestion.rationale,
    result: l.result,
    at: l.suggestion.createdAt,
  }));
}

export async function getMatchInsights(m: MatchLite) {
  const before = m.status === "SCHEDULED" ? m.kickoff : new Date(m.kickoff.getTime() - 60_000);
  const [homeLast, awayLast, scen, picks, colors, averages] = await Promise.all([
    lastGames(m.homeTeamId, before),
    lastGames(m.awayTeamId, before),
    scenario(m).catch(() => null),
    labPick(m),
    teamColors([
      { id: m.homeTeam.id, crestUrl: m.homeTeam.crestUrl, colors: m.homeTeam.colors ?? null },
      { id: m.awayTeam.id, crestUrl: m.awayTeam.crestUrl, colors: m.awayTeam.colors ?? null },
    ]).catch(() => ({}) as Record<string, string[]>),
    positionAverages(m.competitionId, new Date(m.kickoff.getTime() - 150 * 86400_000)),
  ]);
  // joueurs à surveiller : chances de marquer, cadrer, faire une passe décisive, comparées aux cotes « Buteur »
  const props = (last: Last, lambda: number | undefined, side: "home" | "away") => {
    const detailed = last.filter((g) => g.detailed);
    if (!detailed.length || !lambda) return [];
    const avg = last.reduce((a, g) => a + g.game.gf, 0) / Math.max(1, last.length);
    const ranked = teamPlayerProps(detailed.map((g) => ({ teamGoals: g.game.gf, players: g.players })), lambda, avg, 6);
    const quotes = m.odds.filter((o) => o.market === "Buteur");
    return ranked.map((p) => {
      const q = quotes.find((o) => findPlayer(o.selection, [{ name: p.name, side, goals: 0, penalties: 0, share: 0 }]));
      const price = q ? q.avgPrice ?? q.price : null;
      return { ...p, scorerOdds: q?.price ?? null, marketScore: price ? 1 / price / (1 + SCORER_MARGIN) : null };
    });
  };
  const xg = scen?.expectedGoals;
  return {
    scenario: scen,
    players: { home: props(homeLast, xg?.home, "home"), away: props(awayLast, xg?.away, "away") },
    picks,
    colors: { home: colors[m.homeTeamId] ?? [], away: colors[m.awayTeamId] ?? [] },
    home: { games: homeLast.map((g) => g.game), ...playerSide(homeLast) },
    away: { games: awayLast.map((g) => g.game), ...playerSide(awayLast) },
    averages,
  };
}

export type MatchInsights = Awaited<ReturnType<typeof getMatchInsights>>;
