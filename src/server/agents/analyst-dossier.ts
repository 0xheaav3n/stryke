import "server-only";
import { db } from "@/server/db";
import { getMatchKeyFacts } from "@/server/services/match-facts";
import type { Candidate, MatchIn } from "./quant-engine";
import { plainPick } from "./plain";
import { isFrenchBook, minOdds, playRefusal } from "./analyst-core";
import type { DataSection, ReportBet } from "./analyst-report";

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
    refusal: playRefusal(c),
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

type Res = { kickoff: Date; homeTeamId: string; awayTeamId: string; homeScore: number | null; awayScore: number | null };
const letter = (r: Res, teamId: string) => {
  const mine = r.homeTeamId === teamId ? r.homeScore! : r.awayScore!;
  const other = r.homeTeamId === teamId ? r.awayScore! : r.homeScore!;
  return mine > other ? "V" : mine < other ? "D" : "N";
};

/**
 * Dossier d'un match. `table` : version pour la table des consultants (rapport v3), sans étiquette « jouable » : le prix
 * informe, il ne décide pas.
 */
export async function buildMatchDossier(m: MatchIn, bets: Candidate[], now: Date, idea: string | null, opts: { table?: boolean } = {}): Promise<Built> {
  const match = await db.match.findUnique({
    where: { id: m.id },
    include: { homeTeam: true, awayTeam: true, competition: true, lineups: { select: { side: true, starter: true } }, odds: { select: { market: true, selection: true, fetchedAt: true } } },
  });
  if (!match) return { text: `[${m.ref}] ${m.label} : match introuvable.`, data: [], dataIssue: "match introuvable" };
  const H = match.homeTeam.name, A = match.awayTeam.name;
  const [table, seasonRows, homeAll, awayAll, facts] = await Promise.all([
    db.standing.findMany({ where: { competitionId: match.competitionId }, orderBy: { position: "asc" } }),
    db.match.findMany({
      where: {
        competitionId: match.competitionId,
        status: "FINISHED",
        homeScore: { not: null },
        awayScore: { not: null },
        kickoff: { lt: match.kickoff, gte: new Date(match.kickoff.getTime() - 330 * 86400_000) },
        OR: [{ homeTeamId: { in: [match.homeTeamId, match.awayTeamId] } }, { awayTeamId: { in: [match.homeTeamId, match.awayTeamId] } }],
      },
      select: { kickoff: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
    }),
    lastGames(match.homeTeamId, match.kickoff),
    lastGames(match.awayTeamId, match.kickoff),
    getMatchKeyFacts(match.id, now).catch(() => []),
  ]);
  const data: DataSection[] = [];
  let dataIssue: string | null = null;

  // classement et enjeu
  const st = (id: string) => table.find((s) => s.teamId === id) ?? null;
  const hs = st(match.homeTeamId), as = st(match.awayTeamId);
  const standLine = (name: string, s: typeof hs) => (s ? `${name} ${s.position}e, ${s.points} pts en ${s.played} matchs (buts ${s.goalsFor}-${s.goalsAgainst})` : `${name} : classement non disponible`);
  const marks = [1, 4, table.length - 2].filter((p, i, a) => p >= 1 && p <= table.length && a.indexOf(p) === i).map((p) => `${p}e ${table[p - 1]!.points} pts`);
  const classement = [standLine(H, hs), standLine(A, as), ...(table.length >= 6 ? [`Repères : ${marks.join(" ; ")}`] : [])];
  data.push({ title: "Classement et enjeu", lines: classement });

  // forme : 5 derniers matchs, toutes compétitions en base
  const formOf = (games: Res[], id: string) => (games.length ? games.slice(0, 5).map((g) => letter(g, id)).join("-") : "non disponible");
  const forme = [`${H} : ${formOf(homeAll, match.homeTeamId)}`, `${A} : ${formOf(awayAll, match.awayTeamId)}`];
  data.push({ title: "Forme (5 derniers, le plus récent d'abord)", lines: forme });

  // buts à domicile et à l'extérieur, séparés, dans ce championnat
  const split = (id: string) => {
    const home = seasonRows.filter((r) => r.homeTeamId === id);
    const away = seasonRows.filter((r) => r.awayTeamId === id);
    const sum = (rows: typeof home, f: (r: (typeof home)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
    return {
      home: { n: home.length, gf: sum(home, (r) => r.homeScore!), ga: sum(home, (r) => r.awayScore!) },
      away: { n: away.length, gf: sum(away, (r) => r.awayScore!), ga: sum(away, (r) => r.homeScore!) },
    };
  };
  const goals: string[] = [];
  for (const [name, id, s] of [[H, match.homeTeamId, hs], [A, match.awayTeamId, as]] as const) {
    const g = split(id);
    if (!g.home.n && !g.away.n) {
      goals.push(`${name} : pas de match de ce championnat en base`);
      continue;
    }
    goals.push(`${name} à domicile : ${g.home.n} matchs, ${g.home.gf} marqués, ${g.home.ga} encaissés ; à l'extérieur : ${g.away.n} matchs, ${g.away.gf} marqués, ${g.away.ga} encaissés`);
    // contrôle : si tous les matchs du classement sont en base, les buts doivent correspondre exactement
    if (s && g.home.n + g.away.n === s.played && (g.home.gf + g.away.gf !== s.goalsFor || g.home.ga + g.away.ga !== s.goalsAgainst))
      dataIssue = `buts de ${name} incohérents entre le classement (${s.goalsFor}-${s.goalsAgainst}) et les matchs en base (${g.home.gf + g.away.gf}-${g.home.ga + g.away.ga})`;
  }
  data.push({ title: "Buts dans ce championnat, domicile / extérieur", lines: goals });
  // xG (Flashscore) : moyenne sur les derniers matchs de chaque équipe qui en ont un
  const xg = await Promise.all([xgLine(match.homeTeamId, H, match.kickoff), xgLine(match.awayTeamId, A, match.kickoff)]);
  const hasXg = xg.some((l) => l.ok);
  data.push({ title: "xG", lines: hasXg ? xg.map((l) => l.text) : ["Non disponible : Flashscore n'a pas encore fourni de xG pour les derniers matchs de ces équipes."] });

  // calendrier et fatigue
  const rest = (games: Res[], name: string) => {
    if (!games.length) return `${name} : calendrier non disponible`;
    const days = Math.floor((match.kickoff.getTime() - games[0]!.kickoff.getTime()) / 86400_000);
    const recent = games.filter((g) => match.kickoff.getTime() - g.kickoff.getTime() <= 14 * 86400_000).length;
    return `${name} : dernier match il y a ${days} jours, ${recent} matchs sur les 14 derniers jours`;
  };
  data.push({ title: "Calendrier", lines: [rest(homeAll, H), rest(awayAll, A)] });

  // compositions et absences
  const starters = (side: string) => match.lineups.filter((l) => l.side === side && l.starter).length;
  const compos =
    match.lineups.length > 0
      ? [`Compositions officielles publiées : ${H} ${starters("HOME")} titulaires, ${A} ${starters("AWAY")} titulaires`]
      : ["non publiées (officielles environ 1 h avant le coup d'envoi)"];
  compos.push("absences non vérifiées (aucune source structurée ; voir les actualités)");
  data.push({ title: "Compositions et absences", lines: compos });

  if (facts.length) data.push({ title: "Chiffres clés", lines: facts.slice(0, 5).map((f) => f.text) });
  if (m.model) data.push({ title: "Modèle de buts", lines: [`${H} ${n2(m.model.lambdaHome)} buts attendus, ${A} ${n2(m.model.lambdaAway)}`] });

  // paris évalués
  const fetched = (c: Candidate) => match.odds.find((o) => o.market === c.market && o.selection === c.selection)?.fetchedAt ?? null;
  // texte compact pour l'analyste (le panneau données affiche le détail avec l'heure du relevé)
  const betLines = bets.map((c) => {
    if (opts.table) return `${c.ref} ${plainPick(c)} · cote ${n2(c.odds)} · la cote paie ${pct(1 / c.odds)} · nos chiffres : ${pct(c.pFinal)} de chance`;
    const no = playRefusal(c);
    return `${c.ref} ${plainPick(c)} · cote ${n2(c.odds)}${isFrenchBook(c.bookmaker) ? "" : " (UK)"} · la cote paie ${pct(1 / c.odds)} · chance ${pct(c.pFinal)} (marché ${pct(c.pMarket)}, modèle ${c.pModel !== null ? pct(c.pModel) : "absent"}) · ${no ? `non jouable : ${no.replace(/^cote d'un bookmaker britannique : /, "")}` : "JOUABLE"}`;
  });
  data.push({
    title: "Cotes et probabilités",
    lines: bets.length ? bets.map((c) => `${plainPick(c)} · ${n2(c.odds)} (${c.bookmaker}${fetched(c) ? `, relevée à ${hm(fetched(c)!)}` : ""})`) : ["Aucune cote exploitable pour ce match."],
  });

  const text = [
    `[${m.ref}] ${m.label} · ${match.competition.name} · ${hm(match.kickoff)}${match.venue ? ` · ${match.venue}` : ""}`,
    ...data.filter((d) => d.title !== "Cotes et probabilités" && (d.title !== "xG" || hasXg)).map((d) => `${d.title} : ${d.lines.join(" ; ")}`),
    ...(dataIssue ? [opts.table ? `ALERTE DONNÉES : ${dataIssue}. Baisse ta confiance.` : `ALERTE DONNÉES : ${dataIssue}. Aucun verdict JOUER possible sur ce match.`] : []),
    ...(idea ? [`IDÉE DE L'UTILISATEUR : ${idea}`] : []),
    betLines.length ? `Paris évalués :\n  ${betLines.join("\n  ")}` : "Paris évalués : aucun (pas de cote exploitable).",
  ].join("\n");
  return { text, data, dataIssue };
}

async function lastGames(teamId: string, before: Date): Promise<Res[]> {
  return db.match.findMany({
    where: { status: "FINISHED", isDemo: false, kickoff: { lt: before }, homeScore: { not: null }, awayScore: { not: null }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
    select: { kickoff: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
    orderBy: { kickoff: "desc" },
    take: 8,
  });
}

/** xG moyen créé et concédé sur les 5 derniers matchs terminés de l'équipe qui ont un xG (source Flashscore). */
async function xgLine(teamId: string, name: string, before: Date): Promise<{ ok: boolean; text: string }> {
  const games = await db.match.findMany({
    where: { status: "FINISHED", isDemo: false, kickoff: { lt: before }, stats: { some: { key: "xg" } }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
    select: { homeTeamId: true, stats: { where: { key: "xg" }, select: { home: true, away: true } } },
    orderBy: { kickoff: "desc" },
    take: 5,
  });
  if (!games.length) return { ok: false, text: `${name} : xG non disponible` };
  let made = 0, conceded = 0;
  for (const g of games) {
    const s = g.stats[0]!;
    const home = g.homeTeamId === teamId;
    made += home ? s.home : s.away;
    conceded += home ? s.away : s.home;
  }
  const k = games.length;
  return { ok: true, text: `${name} : ${n2(made / k)} xG créés et ${n2(conceded / k)} concédés par match (moyenne des ${k} derniers matchs avec xG, Flashscore)` };
}
