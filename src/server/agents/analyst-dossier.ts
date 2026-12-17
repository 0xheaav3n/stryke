import "server-only";
import { db } from "@/server/db";
import { clubEloRows } from "./elo-source";
import { eloText } from "./elo";
import { crossLines } from "./cross-league";
import { getMatchKeyFacts } from "@/server/services/match-facts";
import type { Candidate, MatchIn } from "./quant-engine";
import { plainPick } from "./plain";
import { isFrenchBook, minOdds, playRefusal } from "./analyst-core";
import type { DataSection, ReportBet } from "./analyst-report";
import { newsForMatches } from "@/server/news/agent-news";
import { MODULES, block, formLines, h2hLines, loadLine, newsReliability, record, recordText, share, stakeLine, statAverage, statLine, timeline, timelineLines, type Game, type ModuleBlock } from "./modules";

/**
 * Dossier des faits vérifiés d'un match, construit par l'application à partir de la base :
 * classement et enjeu, forme, buts à domicile et à l'extérieur séparés, calendrier, compositions, cotes (avec l'heure
 * du relevé), probabilités du marché et du modèle. Ce qui manque est écrit comme manquant.
 * Sert deux fois : texte lu par l'analyste, panneau « données » replié dans l'application.
 */

const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const pct = (p: number) => `${Math.round(p * 100)} %`;
const hm = (d: Date) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const MAX_BETS_PER_MATCH = 6;

export function reportBet(c: Candidate, fetchedAt: Date | null): ReportBet {
  return {
    ref: c.ref,
    label: plainPick(c),
    market: c.market,
    selection: c.selection,
    odds: c.odds,
    bookmaker: c.bookmaker,
    fr: isFrenchBook(c.bookmaker),
    fetchedAt: fetchedAt?.toISOString() ?? null,
    p: c.pFinal,
    pMarket: c.pMarket,
    pModel: c.pModel,
    ev: c.ev,
    minOdds: minOdds(c.pFinal),
    refusal: c.unpriced ? null : playRefusal(c),
    ...(c.unpriced ? { unpriced: true } : {}),
  };
}

/** Paris retenus pour le dossier d'un match : les jouables d'abord, puis les plus probables. */
export function betsOfMatch(candidates: Candidate[], ref: string, keep: string[] = []) {
  const mine = candidates.filter((c) => c.matchRef === ref);
  // jouables d'abord, puis les cotes françaises, puis les britanniques (information seulement)
  const rank = (c: Candidate) => (!playRefusal(c) ? 0 : isFrenchBook(c.bookmaker) ? 1 : 2);
  const sorted = mine.slice().sort((a, b) => rank(a) - rank(b) || b.pFinal - a.pFinal);
  const top = sorted.slice(0, MAX_BETS_PER_MATCH);
  for (const k of keep) {
    const c = mine.find((x) => x.ref === k);
    if (c && !top.includes(c)) top.push(c);
  }
  return top;
}

interface Built {
  /** texte du match pour l'analyste */
  text: string;
  /** panneau « données » */
  data: DataSection[];
  /** incohérence détectée dans les données elles-mêmes (bloque tout verdict JOUER) */
  dataIssue: string | null;
}


/**
 * Dossier d'un match, organisé selon l'ossature de Stryke (modules 01 à 12) : chaque module donne ce que la base sait,
 * avec son niveau de fiabilité, et écrit « indisponible » ce qu'elle ne sait pas. `table` : version pour la table des
 * consultants (rapport v3), sans étiquette « jouable » : le prix informe, il ne décide pas.
 */
export async function buildMatchDossier(m: MatchIn, bets: Candidate[], now: Date, idea: string | null, opts: { table?: boolean; catalogue?: string[] } = {}): Promise<Built> {
  const match = await db.match.findUnique({
    where: { id: m.id },
    include: {
      homeTeam: true,
      awayTeam: true,
      competition: true,
      lineups: { select: { side: true, starter: true } },
      odds: { select: { market: true, selection: true, price: true, avgPrice: true, books: true, fetchedAt: true } },
    },
  });
  if (!match) return { text: `[${m.ref}] ${m.label} : match introuvable.`, data: [], dataIssue: "match introuvable" };
  const H = match.homeTeam.name, A = match.awayTeam.name;
  const [table, homeGames, awayGames, h2hGames, facts, news] = await Promise.all([
    db.standing.findMany({ where: { competitionId: match.competitionId }, orderBy: { position: "asc" } }),
    teamGames(match.homeTeamId, match.kickoff),
    teamGames(match.awayTeamId, match.kickoff),
    headToHead(match.homeTeamId, match.awayTeamId, match.kickoff),
    getMatchKeyFacts(match.id, now).catch(() => []),
    newsForMatches([{ ref: m.ref, matchId: m.id }], now).catch(() => []),
  ]);
  const eloRows = await clubEloRows(now).catch(() => []);
  const modules: ModuleBlock[] = [];
  // 00 · comparaison inter-championnats : lue par tous les consultants avant les autres modules
  if (m.cross) {
    const rel = { élevée: "Fiable", moyenne: "Probable", faible: "Incertain", insuffisante: "Indisponible" } as const;
    modules.push(block({ id: "00", name: "Comparaison inter-championnats" }, rel[m.cross.unc.confidence], crossLines(m.cross)));
  }
  let dataIssue: string | null = null;
  const st = (id: string) => table.find((s) => s.teamId === id) ?? null;
  const hs = st(match.homeTeamId), as = st(match.awayTeamId);
  const rankOf = (id: string) => st(id)?.position ?? null;
  const sameComp = (games: Game[]) => games.filter((g) => g.competitionId === match.competitionId);

  // 01 · performance collective : classement, buts domicile / extérieur, production (xG, tirs, grosses occasions)
  const team: string[] = [];
  for (const [name, id, s, games] of [[H, match.homeTeamId, hs, homeGames], [A, match.awayTeamId, as, awayGames]] as const) {
    if (s) team.push(`${name} ${s.position}e sur ${table.length}, ${s.points} pts en ${s.played} matchs (${n2(s.played ? s.points / s.played : 0)} pt/match), buts ${s.goalsFor}-${s.goalsAgainst}`);
    const comp = sameComp(games);
    const home = record(comp.filter((g) => g.homeTeamId === id), id), away = record(comp.filter((g) => g.awayTeamId === id), id);
    const sides = [home.n ? `à domicile ${recordText(home)} (${home.n} matchs)` : null, away.n ? `à l'extérieur ${recordText(away)} (${away.n} matchs)` : null].filter(Boolean);
    if (sides.length) team.push(`${name} en ${match.competition.name} : ${sides.join(" ; ")}`);
    // contrôle : si tous les matchs du classement sont en base, les buts doivent correspondre exactement
    if (s && home.n + away.n === s.played && (home.gf + away.gf !== s.goalsFor || home.ga + away.ga !== s.goalsAgainst))
      dataIssue = `buts de ${name} incohérents entre le classement (${s.goalsFor}-${s.goalsAgainst}) et les matchs en base (${home.gf + away.gf}-${home.ga + away.ga})`;
    for (const line of [
      statLine("xG créés", name, statAverage(games, id, "xg", 5), 2),
      statLine("tirs", name, statAverage(games, id, "shots")),
      statLine("tirs cadrés", name, statAverage(games, id, "shots_on_target")),
      statLine("grosses occasions", name, statAverage(games, id, "big_chances")),
    ])
      if (line) team.push(line);
  }
  // indice Elo (ClubElo) : force des deux équipes sur plusieurs saisons, toutes compétitions ; repère, pas une probabilité
  const eloLine = eloText(match, eloRows);
  if (eloLine) team.push(eloLine);
  modules.push(block(MODULES.TEAM, team.length ? "Confirmé" : "Indisponible", team.length ? team : ["aucun résultat ni classement en base pour ces équipes"]));

  // 02 · tactique : seul le style de possession est mesurable avec nos sources
  const tactics = [statLine("% de possession", H, statAverage(homeGames, match.homeTeamId, "possession")), statLine("% de possession", A, statAverage(awayGames, match.awayTeamId, "possession"))].filter((l): l is string => !!l);
  modules.push(
    block(MODULES.TACTICS, tactics.length ? "Probable" : "Indisponible", [
      ...tactics.map((l) => l.replace(/ concédés/, " pour l'adversaire")),
      "système, hauteur du bloc, pressing : aucune source structurée, ne rien supposer",
    ]),
  );

  // 03 · joueurs : compositions et absences (actualités datées, avec niveau de confirmation)
  const starters = (side: string) => match.lineups.filter((l) => l.side === side && l.starter).length;
  const playerNews = news.filter((n) => n.category && ["INJURY", "SUSPENSION", "OFFICIAL_LINEUP", "PROBABLE_LINEUP"].includes(n.category));
  const players = [
    match.lineups.length ? `Compositions officielles publiées : ${H} ${starters("HOME")} titulaires, ${A} ${starters("AWAY")} titulaires` : "compositions non publiées (officielles environ 1 h avant le coup d'envoi)",
    playerNews.length ? `${playerNews.length} actualité${playerNews.length > 1 ? "s" : ""} sur les absences ou compositions : ${playerNews.map((n) => `${n.ref} niveau ${n.level}`).join(", ")}` : "absences non vérifiées : aucune actualité fiable, ne rien supposer",
  ];
  modules.push(block(MODULES.PLAYERS, match.lineups.length ? "Confirmé" : newsReliability(playerNews.map((n) => n.level)), players));

  // 04 · forme et dynamique : 5, 10, 15 matchs, corrigée selon le niveau des adversaires
  const form = [...formLines(H, homeGames, match.homeTeamId, rankOf, table.length), ...formLines(A, awayGames, match.awayTeamId, rankOf, table.length)];
  modules.push(block(MODULES.FORM, homeGames.length || awayGames.length ? "Confirmé" : "Indisponible", form));

  // 05 · contexte des clubs : actualités hors joueurs (entraîneur, direction, vestiaire, mercato)
  const clubNews = news.filter((n) => !playerNews.includes(n));
  modules.push(
    block(
      MODULES.CLUB,
      newsReliability(clubNews.map((n) => n.level)),
      clubNews.length
        ? [`${clubNews.length} actualité${clubNews.length > 1 ? "s" : ""} de contexte : ${clubNews.map((n) => `${n.ref} niveau ${n.level}`).join(", ")}`]
        : ["entraîneur, mercato, vestiaire, direction : rien de documenté cette semaine, ne rien supposer"],
    ),
  );

  // 06 · contexte du match : compétition, enjeu, calendrier et fatigue
  const env = [
    `${match.competition.name}${match.round ? `, ${match.round}` : ""} · ${hm(match.kickoff)}${match.venue ? ` · ${match.venue}` : ""}`,
    ...[stakeLine(H, hs?.position ?? null, hs?.points ?? null, table), stakeLine(A, as?.position ?? null, as?.points ?? null, table)].filter((l): l is string => !!l),
    loadLine(H, match.kickoff, homeGames.map((g) => g.kickoff)),
    loadLine(A, match.kickoff, awayGames.map((g) => g.kickoff)),
    "arbitre, météo, état de la pelouse : indisponibles",
  ];
  modules.push(block(MODULES.MATCH, "Confirmé", env));

  // 07 · confrontations directes
  const h2h = h2hLines(h2hGames, match.homeTeamId, H, A);
  modules.push(block(MODULES.H2H, h2h.length ? "Confirmé" : "Indisponible", h2h.length ? [...h2h, "poids limité : effectifs et entraîneurs ont pu changer"] : ["aucune confrontation en base"]));

  // 08 · coups de pied arrêtés : corners (seule mesure disponible)
  const corners = [statLine("corners obtenus", H, statAverage(homeGames, match.homeTeamId, "corners")), statLine("corners obtenus", A, statAverage(awayGames, match.awayTeamId, "corners"))].filter((l): l is string => !!l);
  modules.push(block(MODULES.SET_PIECES, corners.length ? "Fiable" : "Indisponible", corners.length ? corners : ["corners, coups francs, penalties : non fournis par nos sources pour ces équipes"]));

  // 09 · analyse temporelle : quand les équipes marquent et encaissent
  const tl = [...timelineLines(H, timeline(homeGames, match.homeTeamId)), ...timelineLines(A, timeline(awayGames, match.awayTeamId))];
  modules.push(block(MODULES.TIMELINE, tl.length ? "Fiable" : "Indisponible", tl.length ? tl : ["minutes des buts non disponibles pour assez de matchs"]));

  // 10 · scénarios : déroulements plausibles selon le modèle de buts
  if (m.model) {
    const mx = m.model.matrix;
    const sum = (f: (i: number, j: number) => boolean) => mx.reduce((a, row, i) => a + row.reduce((b, v, j) => b + (f(i, j) ? v : 0), 0), 0);
    const p00 = mx[0]?.[0] ?? 0;
    const lh = m.model.lambdaHome, la = m.model.lambdaAway;
    const first = (1 - p00) * (lh / (lh + la));
    modules.push(
      block(MODULES.SCENARIOS, "Probable", [
        `buts attendus : ${H} ${n2(lh)}, ${A} ${n2(la)}`,
        `${H} ouvre le score : ${share(first)} ; ${A} ouvre le score : ${share(1 - p00 - first)} ; 0-0 : ${share(p00)}`,
        `match fermé (2 buts ou moins) : ${share(sum((i, j) => i + j <= 2))} ; les deux marquent : ${share(sum((i, j) => i > 0 && j > 0))}`,
      ]),
    );
  } else modules.push(block(MODULES.SCENARIOS, "Indisponible", ["modèle de buts indisponible (pas assez de matchs en base)"]));

  // 11 · marchés : ceux que les bookmakers cotent pour ce match
  const markets = [...new Set(bets.map((c) => c.market))];
  modules.push(block(MODULES.MARKETS, markets.length ? "Fiable" : "Indisponible", markets.length ? [`marchés étudiés : ${markets.map(marketName).join(", ")}`] : ["aucun marché coté"]));

  // 12 · cotes : marge du bookmaker, nombre de bookmakers, meilleure cote contre la moyenne
  const x = match.odds.filter((o) => o.market === "1X2");
  const odds: string[] = [];
  if (x.length === 3) {
    const margin = x.reduce((a, o) => a + 1 / o.price, 0) - 1;
    odds.push(`1X2 : marge des meilleures cotes ${share(Math.max(0, margin))}${x[0]!.books ? `, ${x[0]!.books} bookmakers comparés` : ""}`);
    const spread = x.filter((o) => o.avgPrice).map((o) => `${o.selection === "1" ? H : o.selection === "2" ? A : "nul"} ${n2(o.price)} contre ${n2(o.avgPrice!)} en moyenne`);
    if (spread.length) odds.push(`meilleure cote / moyenne : ${spread.join(" ; ")}`);
  }
  const fetched = x[0]?.fetchedAt ?? match.odds[0]?.fetchedAt ?? null;
  if (fetched) odds.push(`relevé à ${hm(fetched)}`);
  odds.push("cotes d'ouverture et mouvements : non conservés");
  modules.push(block(MODULES.ODDS, match.odds.length ? "Confirmé" : "Indisponible", match.odds.length ? odds : ["aucune cote pour ce match"]));

  // panneau « données » : un module par section, avec sa fiabilité, puis les cotes
  const data: DataSection[] = modules.map((mod) => ({ title: `${mod.id} · ${mod.name}`, status: mod.status, lines: mod.lines }));
  if (facts.length) data.push({ title: "Chiffres clés", lines: facts.slice(0, 5).map((f) => f.text) });
  const fetchedOf = (c: Candidate) => match.odds.find((o) => o.market === c.market && o.selection === c.selection)?.fetchedAt ?? null;
  data.push({
    title: "Cotes et probabilités",
    lines: bets.filter((c) => !c.unpriced).length ? bets.filter((c) => !c.unpriced).map((c) => `${plainPick(c)} · ${n2(c.odds)} (${c.bookmaker}${fetchedOf(c) ? `, relevée à ${hm(fetchedOf(c)!)}` : ""})`) : ["Aucune cote exploitable pour ce match."],
  });

  const betLines = bets.map((c) => {
    if (opts.table && c.unpriced) return `${c.ref} ${plainPick(c)} · pas de cote relevée · nos chiffres : ${pct(c.pFinal)} de chance (cote juste ${n2(c.odds)})`;
    if (opts.table) return `${c.ref} ${plainPick(c)} · cote ${n2(c.odds)} · la cote paie ${pct(1 / c.odds)} · nos chiffres : ${pct(c.pFinal)} de chance`;
    const no = playRefusal(c);
    return `${c.ref} ${plainPick(c)} · cote ${n2(c.odds)}${isFrenchBook(c.bookmaker) ? "" : " (UK)"} · la cote paie ${pct(1 / c.odds)} · chance ${pct(c.pFinal)} (marché ${pct(c.pMarket)}, modèle ${c.pModel !== null ? pct(c.pModel) : "absent"}) · ${no ? `non jouable : ${no.replace(/^cote d'un bookmaker britannique : /, "")}` : "JOUABLE"}`;
  });
  const text = [
    `[${m.ref}] ${m.label} · ${match.competition.name} · ${hm(match.kickoff)}`,
    ...modules.map((mod) => `${mod.id} ${mod.name} [${mod.status}] : ${mod.lines.join(" ; ")}`),
    ...(facts.length ? [`Chiffres clés : ${facts.slice(0, 3).map((f) => f.text).join(" ; ")}`] : []),
    ...(opts.catalogue?.length ? [`Catalogue (probabilités de tous les paris d'avant-match) :\n  ${opts.catalogue.join("\n  ")}`] : []),
    ...(dataIssue ? [opts.table ? `ALERTE DONNÉES : ${dataIssue}. Baisse ta confiance.` : `ALERTE DONNÉES : ${dataIssue}. Aucun verdict JOUER possible sur ce match.`] : []),
    ...(idea ? [`IDÉE DE L'UTILISATEUR : ${idea}`] : []),
    betLines.length ? `Paris évalués :\n  ${betLines.join("\n  ")}` : "Paris évalués : aucun (pas de cote exploitable).",
  ].join("\n");
  return { text, data, dataIssue };
}

const MARKET_NAMES: Record<string, string> = { "1X2": "résultat", DC: "double chance", DNB: "remboursé si nul", OU: "nombre de buts", BTTS: "les deux marquent", Buteur: "buteur" };
const marketName = (k: string) => MARKET_NAMES[k] ?? k;

const STAT_KEYS = ["xg", "shots", "shots_on_target", "big_chances", "possession", "corners"];

/** 15 derniers matchs terminés d'une équipe (toutes compétitions en base), avec statistiques et minutes des buts. */
async function teamGames(teamId: string, before: Date): Promise<Game[]> {
  const rows = await db.match.findMany({
    where: { status: "FINISHED", isDemo: false, kickoff: { lt: before }, homeScore: { not: null }, awayScore: { not: null }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
    select: {
      kickoff: true,
      competitionId: true,
      homeTeamId: true,
      awayTeamId: true,
      homeScore: true,
      awayScore: true,
      stats: { where: { key: { in: STAT_KEYS } }, select: { key: true, home: true, away: true } },
      events: { where: { type: "GOAL" }, select: { minute: true, side: true } },
    },
    orderBy: { kickoff: "desc" },
    take: 15,
  });
  return rows.map(toGame);
}

/** Les 8 dernières confrontations entre les deux équipes. */
async function headToHead(a: string, b: string, before: Date): Promise<Game[]> {
  const rows = await db.match.findMany({
    where: {
      status: "FINISHED",
      isDemo: false,
      kickoff: { lt: before },
      homeScore: { not: null },
      awayScore: { not: null },
      OR: [
        { homeTeamId: a, awayTeamId: b },
        { homeTeamId: b, awayTeamId: a },
      ],
    },
    select: { kickoff: true, competitionId: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
    orderBy: { kickoff: "desc" },
    take: 8,
  });
  return rows.map((r) => toGame({ ...r, stats: [], events: [] }));
}

function toGame(r: {
  kickoff: Date;
  competitionId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number | null;
  awayScore: number | null;
  stats: { key: string; home: number; away: number }[];
  events: { minute: number; side: string }[];
}): Game {
  return {
    kickoff: r.kickoff,
    competitionId: r.competitionId,
    homeTeamId: r.homeTeamId,
    awayTeamId: r.awayTeamId,
    homeScore: r.homeScore!,
    awayScore: r.awayScore!,
    stats: r.stats,
    goals: r.events.filter((e) => e.side === "HOME" || e.side === "AWAY").map((e) => ({ minute: e.minute, side: e.side as "HOME" | "AWAY" })),
  };
}



