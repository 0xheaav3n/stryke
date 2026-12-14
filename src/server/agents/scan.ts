/**
 * Scan d'un match : comme un analyste, on regarde l'équipe qui reçoit sur ses derniers matchs À DOMICILE
 * et le visiteur sur ses derniers matchs À L'EXTÉRIEUR, plus les séries en cours, et on en tire :
 *  - un chiffre fort (« 15 buts marqués en 7 matchs à domicile ») ;
 *  - 2 ou 3 stats qui l'appuient ;
 *  - un avis simple et vérifiable au coup de sifflet final (« Juventus 2 buts ou + », « Hull ne perd pas »).
 * Tout vient des résultats réels en base ; les chances sont des fréquences observées, ramenées vers le marché
 * (ou vers 50 %) quand l'échantillon est petit. Aucune cote n'est inventée.
 */

export interface ScanGame {
  kickoff: Date;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
}

export interface ScanQuote {
  market: string;
  selection: string;
  price: number;
  bookmaker: string;
  avgPrice?: number | null;
}

export interface ScanInput {
  matchId: string;
  home: { id: string; name: string };
  away: { id: string; name: string };
  /** derniers matchs terminés de l'équipe qui reçoit (toutes compétitions, du plus récent au plus ancien) */
  homeGames: ScanGame[];
  /** idem pour le visiteur */
  awayGames: ScanGame[];
  odds: ScanQuote[];
}

export type PickKind = "HOME_WIN" | "AWAY_WIN" | "HOME_NOT_LOSE" | "AWAY_NOT_LOSE" | "HOME_2PLUS" | "AWAY_2PLUS" | "BTTS" | "OVER_2_5" | "UNDER_2_5";

export interface ScanPick {
  kind: PickKind;
  /** « Juventus 2 buts ou + » */
  label: string;
  /** chance estimée (fréquences observées, lissées) */
  p: number;
  /** meilleure cote disponible pour ce pari, s'il est proposé par nos bookmakers */
  odds: number | null;
  bookmaker: string | null;
  /** chance implicite du marché (moyenne des bookmakers, marge retirée quand le marché est complet) */
  pMarket: number | null;
  /** l'avis va contre le favori des bookmakers */
  contrarian: boolean;
}

export interface ScanStat {
  /** « 15 » */
  value: string;
  /** « Juve à domicile » */
  context: string;
  /** « buts marqués en 7 matchs » */
  label: string;
}

export interface ScanResult {
  matchId: string;
  headline: ScanStat;
  /** 2 ou 3 lignes courtes : « Monza · 20 encaissés en 7 matchs » */
  lines: string[];
  pick: ScanPick;
}

export const VENUE_GAMES = 7;

/** Taux habituels de chaque pari dans les grands championnats (ordre de grandeur), pour juger ce qui sort de l'ordinaire. */
const BASE: Record<PickKind, number> = {
  HOME_WIN: 0.45,
  AWAY_WIN: 0.3,
  HOME_NOT_LOSE: 0.7,
  AWAY_NOT_LOSE: 0.55,
  HOME_2PLUS: 0.4,
  AWAY_2PLUS: 0.3,
  BTTS: 0.52,
  OVER_2_5: 0.5,
  UNDER_2_5: 0.5,
};
const MIN_GAMES = 4;

interface Split {
  n: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  scored2: number;
  scored1: number;
  conceded1: number;
  conceded2: number;
  clean: number;
  blank: number;
  btts: number;
  over25: number;
}

function split(teamId: string, games: ScanGame[]): Split {
  const s: Split = { n: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, scored2: 0, scored1: 0, conceded1: 0, conceded2: 0, clean: 0, blank: 0, btts: 0, over25: 0 };
  for (const g of games) {
    const home = g.homeTeamId === teamId;
    const gf = home ? g.homeScore : g.awayScore;
    const ga = home ? g.awayScore : g.homeScore;
    s.n++;
    if (gf > ga) s.w++;
    else if (gf === ga) s.d++;
    else s.l++;
    s.gf += gf;
    s.ga += ga;
    if (gf >= 1) s.scored1++;
    if (gf >= 2) s.scored2++;
    if (ga >= 1) s.conceded1++;
    if (ga >= 2) s.conceded2++;
    if (ga === 0) s.clean++;
    if (gf === 0) s.blank++;
    if (gf >= 1 && ga >= 1) s.btts++;
    if (gf + ga >= 3) s.over25++;
  }
  return s;
}

/** Série en cours (toutes compétitions) : victoires, matchs sans défaite, défaites, matchs sans victoire. */
function streak(teamId: string, games: ScanGame[]) {
  const res = games.map((g) => {
    const home = g.homeTeamId === teamId;
    const gf = home ? g.homeScore : g.awayScore;
    const ga = home ? g.awayScore : g.homeScore;
    return gf > ga ? "W" : gf === ga ? "D" : "L";
  });
  const run = (ok: (r: string) => boolean) => {
    let n = 0;
    while (n < res.length && ok(res[n]!)) n++;
    return n;
  };
  return { wins: run((r) => r === "W"), unbeaten: run((r) => r !== "L"), losses: run((r) => r === "L"), winless: run((r) => r !== "W") };
}

const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/** Fréquence lissée : k réussites sur n, ramenées vers `prior` avec le poids de 3 matchs. */
const smooth = (k: number, n: number, prior: number) => (k + 3 * prior) / (n + 3);

function quote(odds: ScanQuote[], market: string, selection: string) {
  return odds.find((q) => q.market === market && q.selection === selection) ?? null;
}

/** Chance implicite d'une issue : marge retirée si toutes les issues du marché sont là, sinon 1 / cote moyenne. */
function marketProb(odds: ScanQuote[], market: string, selection: string): number | null {
  const all = odds.filter((q) => q.market === market);
  const q = all.find((x) => x.selection === selection);
  if (!q) return null;
  const inv = (x: ScanQuote) => 1 / (x.avgPrice ?? x.price);
  const complete = market === "1X2" ? all.length === 3 : market.startsWith("Plus/Moins") || market === "Les deux équipes marquent" ? all.length === 2 : false;
  return complete ? inv(q) / all.reduce((a, x) => a + inv(x), 0) : inv(q);
}

/** Chance du marché pour les paris dérivés du 1X2 (double chance), à défaut de cote propre. */
function market1x2(odds: ScanQuote[]) {
  const p1 = marketProb(odds, "1X2", "1");
  const px = marketProb(odds, "1X2", "X");
  const p2 = marketProb(odds, "1X2", "2");
  return p1 !== null && px !== null && p2 !== null ? { p1, px, p2 } : null;
}

interface Candidate {
  kind: PickKind;
  label: string;
  p: number;
  /** fréquence observée de chaque côté (équipe qui reçoit à domicile, visiteur à l'extérieur) */
  rates: [number, number];
  headline: ScanStat;
  /** chiffre fort vu du côté adverse, mis en avant quand c'est ce côté qui porte le plus l'avis ; `dup` : ligne qui le répète */
  alt?: { stat: ScanStat; dup?: number };
  lines: string[];
  market: { market: string; selection: string } | null;
  pMarket: number | null;
  contrarian: boolean;
}

export function scanMatch(i: ScanInput): ScanResult | null {
  const H = i.home.name;
  const A = i.away.name;
  const hVenue = i.homeGames.filter((g) => g.homeTeamId === i.home.id).slice(0, VENUE_GAMES);
  const aVenue = i.awayGames.filter((g) => g.awayTeamId === i.away.id).slice(0, VENUE_GAMES);
  if (hVenue.length < MIN_GAMES || aVenue.length < MIN_GAMES) return null;
  const h = split(i.home.id, hVenue);
  const a = split(i.away.id, aVenue);
  const hs = streak(i.home.id, i.homeGames);
  const as = streak(i.away.id, i.awayGames);
  const m = market1x2(i.odds);
  const favHome = m ? m.p1 > m.p2 : null;
  const hHome = `${H} à domicile`;
  const aAway = `${A} à l'extérieur`;
  const inH = `en ${h.n} matchs`;
  const inA = `en ${a.n} dépl.`;
  const c: Candidate[] = [];

  // 1. Victoire de l'équipe qui reçoit : forte à domicile, visiteur qui gagne peu dehors
  {
    const p = (smooth(h.w, h.n, m?.p1 ?? 0.45) + smooth(a.l, a.n, m?.p1 ?? 0.45)) / 2;
    c.push({
      kind: "HOME_WIN",
      label: `Victoire de ${H}`,
      p,
      rates: [h.w / h.n, a.l / a.n],
      headline: hs.wins >= 3 ? { value: String(hs.wins), context: H, label: "victoires de suite" } : { value: String(h.w), context: hHome, label: `victoires ${inH}` },
      alt: { stat: { value: String(a.l), context: aAway, label: `défaite${a.l > 1 ? "s" : ""} ${inA}` } },
      lines: [`${hHome} · ${h.w} V, ${h.d} N, ${h.l} D`, `${H} · ${h.gf} marqués, ${h.ga} encaissés à domicile`, `${A} · ${plural(a.w, "victoire")} ${inA}`],
      market: { market: "1X2", selection: "1" },
      pMarket: m?.p1 ?? null,
      contrarian: favHome === false,
    });
  }
  // 2. Victoire du visiteur
  {
    const p = (smooth(a.w, a.n, m?.p2 ?? 0.3) + smooth(h.l, h.n, m?.p2 ?? 0.3)) / 2;
    c.push({
      kind: "AWAY_WIN",
      label: `Victoire de ${A}`,
      p,
      rates: [a.w / a.n, h.l / h.n],
      headline: as.wins >= 3 ? { value: String(as.wins), context: A, label: "victoires de suite" } : { value: String(a.w), context: aAway, label: `victoires ${inA}` },
      alt: { stat: { value: String(h.l), context: hHome, label: `défaite${h.l > 1 ? "s" : ""} ${inH}` }, dup: 2 },
      lines: [`${aAway} · ${a.w} V, ${a.d} N, ${a.l} D`, `${A} · ${a.gf} marqués, ${a.ga} encaissés en déplacement`, `${H} · ${plural(h.l, "défaite")} à domicile ${inH}`],
      market: { market: "1X2", selection: "2" },
      pMarket: m?.p2 ?? null,
      contrarian: favHome === true,
    });
  }
  // 3. L'équipe qui reçoit ne perd pas : invaincue ou presque chez elle, visiteur peu victorieux dehors
  {
    const prior = m ? m.p1 + m.px : 0.7;
    const p = (smooth(h.w + h.d, h.n, prior) + smooth(a.d + a.l, a.n, prior)) / 2;
    c.push({
      kind: "HOME_NOT_LOSE",
      label: `${H} ne perd pas`,
      p,
      rates: [(h.w + h.d) / h.n, (a.d + a.l) / a.n],
      headline: { value: String(h.l), context: hHome, label: `défaite${h.l > 1 ? "s" : ""} ${inH}` },
      alt: { stat: { value: String(a.w), context: aAway, label: `victoire${a.w > 1 ? "s" : ""} ${inA}` }, dup: 1 },
      lines: [`${hHome} · ${h.gf} marqués, ${h.ga} encaissés`, `${A} · ${plural(a.w, "victoire")} ${inA}`, `${A} · ${plural(a.gf, "but")} ${inA}`],
      market: { market: "Double chance", selection: "1X" },
      pMarket: m ? m.p1 + m.px : null,
      contrarian: favHome === false,
    });
  }
  // 4. Le visiteur ne perd pas
  {
    const prior = m ? m.p2 + m.px : 0.55;
    const p = (smooth(a.w + a.d, a.n, prior) + smooth(h.d + h.l, h.n, prior)) / 2;
    c.push({
      kind: "AWAY_NOT_LOSE",
      label: `${A} ne perd pas`,
      p,
      rates: [(a.w + a.d) / a.n, (h.d + h.l) / h.n],
      headline: { value: String(a.l), context: aAway, label: `défaite${a.l > 1 ? "s" : ""} ${inA}` },
      alt: { stat: { value: String(h.w), context: hHome, label: `victoire${h.w > 1 ? "s" : ""} ${inH}` }, dup: 1 },
      lines: [`${aAway} · ${a.w} V, ${a.d} N, ${a.l} D`, `${H} · ${plural(h.w, "victoire")} à domicile ${inH}`],
      market: { market: "Double chance", selection: "X2" },
      pMarket: m ? m.p2 + m.px : null,
      contrarian: favHome === true,
    });
  }
  // 5. L'équipe qui reçoit marque 2 buts ou plus : attaque chez elle, défense du visiteur qui prend l'eau
  {
    const p = (smooth(h.scored2, h.n, 0.4) + smooth(a.conceded2, a.n, 0.4)) / 2;
    c.push({
      kind: "HOME_2PLUS",
      label: `${H} 2 buts ou +`,
      p,
      rates: [h.scored2 / h.n, a.conceded2 / a.n],
      headline: { value: String(h.gf), context: hHome, label: `buts marqués ${inH}` },
      lines: [`${plural(h.scored2, "match")} sur ${h.n} à 2 buts ou + à domicile`, `${A} · ${a.ga} encaissés ${inA}`, `${a.conceded2} sur ${a.n} · ${A} encaisse au moins 2 buts`],
      market: null,
      pMarket: null,
      contrarian: false,
    });
  }
  // 6. Le visiteur marque 2 buts ou plus
  {
    const p = (smooth(a.scored2, a.n, 0.3) + smooth(h.conceded2, h.n, 0.3)) / 2;
    c.push({
      kind: "AWAY_2PLUS",
      label: `${A} 2 buts ou +`,
      p,
      rates: [a.scored2 / a.n, h.conceded2 / h.n],
      headline: { value: String(a.gf), context: aAway, label: `buts marqués ${inA}` },
      lines: [`${a.scored2} sur ${a.n} · ${A} marque au moins 2 buts dehors`, `${H} · ${h.ga} encaissés à domicile ${inH}`],
      market: null,
      pMarket: null,
      contrarian: false,
    });
  }
  // 7. Les deux équipes marquent
  {
    const pm = marketProb(i.odds, "Les deux équipes marquent", "Oui");
    const prior = pm ?? 0.52;
    const p = (smooth(h.btts, h.n, prior) + smooth(a.btts, a.n, prior)) / 2;
    c.push({
      kind: "BTTS",
      label: "Les deux équipes marquent",
      p,
      rates: [h.btts / h.n, a.btts / a.n],
      headline: { value: `${h.btts + a.btts}/${h.n + a.n}`, context: "Les deux équipes marquent", label: `dans leurs ${h.n + a.n} derniers matchs (dom./ext.)` },
      lines: [`${H} · a marqué dans ${h.scored1} de ses ${h.n} matchs à domicile`, `${A} · a marqué dans ${a.scored1} de ses ${a.n} déplacements`, `${A} · ${plural(a.clean, "match")} sans encaisser ${inA}`],
      market: { market: "Les deux équipes marquent", selection: "Oui" },
      pMarket: pm,
      contrarian: false,
    });
  }
  // 8. Plus / moins de 2,5 buts
  {
    const pm = marketProb(i.odds, "Plus/Moins 2,5", "Plus de 2,5");
    const prior = pm ?? 0.5;
    const pOver = (smooth(h.over25, h.n, prior) + smooth(a.over25, a.n, prior)) / 2;
    const goals = (h.gf + h.ga) / h.n / 2 + (a.gf + a.ga) / a.n / 2;
    c.push({
      kind: "OVER_2_5",
      label: "Plus de 2,5 buts",
      p: pOver,
      rates: [h.over25 / h.n, a.over25 / a.n],
      headline: { value: `${h.over25 + a.over25}/${h.n + a.n}`, context: "3 buts ou plus", label: `dans leurs ${h.n + a.n} derniers matchs (dom./ext.)` },
      lines: [`Moyenne de ${goals.toFixed(1).replace(".", ",")} buts par match`, `${H} · ${h.gf + h.ga} buts dans ses ${h.n} matchs à domicile`, `${A} · ${a.gf + a.ga} buts dans ses ${a.n} déplacements`],
      market: { market: "Plus/Moins 2,5", selection: "Plus de 2,5" },
      pMarket: pm,
      contrarian: false,
    });
    const pmU = marketProb(i.odds, "Plus/Moins 2,5", "Moins de 2,5");
    c.push({
      kind: "UNDER_2_5",
      label: "Moins de 2,5 buts",
      p: 1 - pOver,
      rates: [1 - h.over25 / h.n, 1 - a.over25 / a.n],
      headline: { value: `${h.n + a.n - h.over25 - a.over25}/${h.n + a.n}`, context: "2 buts ou moins", label: `dans leurs ${h.n + a.n} derniers matchs (dom./ext.)` },
      lines: [`Moyenne de ${goals.toFixed(1).replace(".", ",")} buts par match`, `${H} · ${plural(h.clean, "match")} sans encaisser à domicile`, `${A} · ${plural(a.blank, "match")} sans marquer ${inA}`],
      market: { market: "Plus/Moins 2,5", selection: "Moins de 2,5" },
      pMarket: pmU,
      contrarian: false,
    });
  }

  // Ce qui sort de l'ordinaire : les deux côtés au-dessus du taux habituel de ce pari, l'écart moyen faisant le score.
  // Quand une cote existe, l'écart entre nos chiffres et les bookmakers compte aussi : c'est là qu'un avis a de la valeur.
  const ranked = c
    .filter((x) => x.p >= 0.6 && x.rates[0] >= BASE[x.kind] && x.rates[1] >= BASE[x.kind])
    .map((x) => ({ x, score: (x.rates[0] + x.rates[1]) / 2 - BASE[x.kind] + (x.pMarket !== null ? Math.max(-0.1, x.p - x.pMarket) : 0) }))
    .filter((r) => r.score >= 0.15)
    .sort((u, v) => v.score - u.score);
  const best = ranked[0]?.x;
  if (!best) return null;
  const q = best.market ? quote(i.odds, best.market.market, best.market.selection) : null;
  // le chiffre fort vient du côté qui porte le plus l'avis
  const flip = best.alt && best.rates[1] > best.rates[0];
  const headline = flip ? best.alt!.stat : best.headline;
  const lines = flip ? best.lines.filter((_, k) => k !== best.alt!.dup) : best.lines;
  return {
    matchId: i.matchId,
    headline,
    lines: lines.slice(0, 3),
    pick: { kind: best.kind, label: best.label, p: best.p, odds: q?.price ?? null, bookmaker: q?.bookmaker ?? null, pMarket: best.pMarket, contrarian: best.contrarian },
  };
}

/** Avis gagné, perdu, ou en attente, d'après le score final. */
export function settlePick(kind: PickKind, homeScore: number | null, awayScore: number | null): "WON" | "LOST" | null {
  if (homeScore === null || awayScore === null) return null;
  const hg = homeScore;
  const ag = awayScore;
  const ok: Record<PickKind, boolean> = {
    HOME_WIN: hg > ag,
    AWAY_WIN: ag > hg,
    HOME_NOT_LOSE: hg >= ag,
    AWAY_NOT_LOSE: ag >= hg,
    HOME_2PLUS: hg >= 2,
    AWAY_2PLUS: ag >= 2,
    BTTS: hg >= 1 && ag >= 1,
    OVER_2_5: hg + ag >= 3,
    UNDER_2_5: hg + ag <= 2,
  };
  return ok[kind] ? "WON" : "LOST";
}

/** Fiche d'analyse postée dans la discussion du Lab par un consultant (message `SCAN_PREFIX` + JSON). */
export const SCAN_PREFIX = "[[scan]]";
export interface ScanPost {
  matchId: string;
  competition: string;
  kickoff: string;
  home: { name: string; shortName: string; crest: string | null };
  away: { name: string; shortName: string; crest: string | null };
  headline: ScanStat;
  lines: string[];
  pick: ScanPick;
  /** référence du pari correspondant dans la table des candidats (C#), s'il est coté */
  candidate: string | null;
}

/** Pari de la table des candidats qui correspond à l'avis (même match), s'il existe. */
export function pickMarket(kind: PickKind): { market: string; selection: string } | null {
  switch (kind) {
    case "HOME_WIN":
      return { market: "1X2", selection: "1" };
    case "AWAY_WIN":
      return { market: "1X2", selection: "2" };
    case "HOME_NOT_LOSE":
      return { market: "Double chance", selection: "1X" };
    case "AWAY_NOT_LOSE":
      return { market: "Double chance", selection: "X2" };
    case "BTTS":
      return { market: "Les deux équipes marquent", selection: "Oui" };
    case "OVER_2_5":
      return { market: "Plus/Moins 2,5", selection: "Plus de 2,5" };
    case "UNDER_2_5":
      return { market: "Plus/Moins 2,5", selection: "Moins de 2,5" };
    default:
      return null;
  }
}

/** Consultant qui présente la fiche : le Contrarian pour un avis à contre-courant, le Quant quand la cote paie plus que nos chiffres, le Data Scientist pour les buts, le Scout pour le résultat. */
export function scanAuthor(p: ScanPick): "CONTRARIAN" | "QUANT" | "DATA_SCIENTIST" | "SCOUT" {
  if (p.contrarian) return "CONTRARIAN";
  if (p.pMarket !== null && p.odds !== null && p.p - p.pMarket >= 0.05) return "QUANT";
  if (p.kind === "OVER_2_5" || p.kind === "UNDER_2_5" || p.kind === "BTTS" || p.kind === "HOME_2PLUS" || p.kind === "AWAY_2PLUS") return "DATA_SCIENTIST";
  return "SCOUT";
}
