import type { ProviderMatch } from "@/server/validation/provider";

/**
 * The Odds API (v4). Offre gratuite : 500 crédits/mois, clé gratuite.
 * Une requête de cotes coûte (nombre de marchés × nombre de régions) crédits.
 * https://the-odds-api.com/liveapi/guides/v4/
 */
export const ODDS_BASE = "https://api.the-odds-api.com/v4";

/** Code de compétition football-data → clé de sport The Odds API. */
export const SPORT_KEYS: Record<string, string> = {
  PL: "soccer_epl",
  ELC: "soccer_efl_champ",
  FL1: "soccer_france_ligue_one",
  FL2: "soccer_france_ligue_two",
  PD: "soccer_spain_la_liga",
  SA: "soccer_italy_serie_a",
  BL1: "soccer_germany_bundesliga",
  DED: "soccer_netherlands_eredivisie",
  PPL: "soccer_portugal_primeira_liga",
  CL: "soccer_uefa_champs_league",
  EL: "soccer_uefa_europa_league",
  ECL: "soccer_uefa_europa_conference_league",
  BE1: "soccer_belgium_first_div",
  DSL: "soccer_denmark_superliga",
  SPFL: "soccer_spl",
  SAU: "soccer_saudi_arabia_pro_league",
  BSA: "soccer_brazil_campeonato",
  CDF: "soccer_france_coupe_de_france",
  EFL: "soccer_england_efl_cup",
  FAC: "soccer_fa_cup",
  CDR: "soccer_spain_copa_del_rey",
  CIT: "soccer_italy_coppa_italia",
  DFB: "soccer_germany_dfb_pokal",
};

export interface OddsEvent {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: {
    key: string;
    title: string;
    last_update?: string;
    markets: { key: string; outcomes: { name: string; price: number; point?: number }[] }[];
  }[];
}

/** Bourses d'échange : leurs prix (hors commission) ne sont pas comparables aux bookmakers. */
const EXCHANGE = /(_ex_|^betfair|^matchbook|^smarkets)/;

const fmtLine = (p: number) => String(p).replace(".", ",");

type Quote = NonNullable<ProviderMatch["odds"]>[number];

/**
 * Agrège les cotes de tous les bookmakers d'un événement :
 * pour chaque sélection, meilleure cote (avec son bookmaker), cote moyenne et nombre de bookmakers.
 * Marchés retenus : 1X2 et Plus/Moins (lignes en ,5 uniquement, réglables sans remboursement).
 */
export function aggregateOdds(ev: OddsEvent): Quote[] {
  const acc = new Map<string, { market: string; selection: string; best: number; bookmaker: string; sum: number; n: number; winamax: number | null; betclic: number | null }>();
  const add = (market: string, selection: string, price: number, bookmaker: string, key: string) => {
    if (!(price > 1 && price < 1000)) return;
    const k = `${market}|${selection}`;
    const cur = acc.get(k);
    const wmx = key.startsWith("winamax") ? price : null;
    const bcl = key.startsWith("betclic") ? price : null;
    if (!cur) acc.set(k, { market, selection, best: price, bookmaker, sum: price, n: 1, winamax: wmx, betclic: bcl });
    else {
      if (wmx !== null) cur.winamax = wmx;
      if (bcl !== null) cur.betclic = bcl;
      cur.sum += price;
      cur.n++;
      if (price > cur.best) {
        cur.best = price;
        cur.bookmaker = bookmaker;
      }
    }
  };
  for (const b of ev.bookmakers) {
    if (EXCHANGE.test(b.key)) continue;
    for (const m of b.markets) {
      if (m.key === "h2h") {
        for (const o of m.outcomes) {
          const sel = o.name === ev.home_team ? "1" : o.name === ev.away_team ? "2" : o.name === "Draw" ? "X" : null;
          if (sel) add("1X2", sel, o.price, b.title, b.key);
        }
      } else if (m.key === "totals") {
        for (const o of m.outcomes) {
          if (o.point == null || Math.abs((o.point % 1) - 0.5) > 1e-9) continue;
          const line = fmtLine(o.point);
          const sel = o.name === "Over" ? `Plus de ${line}` : o.name === "Under" ? `Moins de ${line}` : null;
          if (sel) add(`Plus/Moins ${line}`, sel, o.price, b.title, b.key);
        }
      }
    }
  }
  const out: Quote[] = [];
  for (const q of acc.values()) {
    // un marché n'est gardé que s'il est coté par au moins 2 bookmakers
    if (q.n < 2) continue;
    out.push({ market: q.market, selection: q.selection, price: q.best, bookmaker: q.bookmaker, avgPrice: Math.round((q.sum / q.n) * 100 + 1e-6) / 100, books: q.n, winamax: q.winamax, betclic: q.betclic });
  }
  // ne garder que les marchés complets (toutes les issues présentes)
  const byMarket = new Map<string, Quote[]>();
  for (const q of out) byMarket.set(q.market, [...(byMarket.get(q.market) ?? []), q]);
  return [...byMarket.entries()].filter(([m, qs]) => (m === "1X2" ? qs.length === 3 : qs.length === 2)).flatMap(([, qs]) => qs);
}

/** Marchés étendus demandés par match (3 crédits par match, région uk : seuls les bookmakers britanniques les publient). */
export const EXTENDED_KEYS = "btts,double_chance,player_goal_scorer_anytime";
/** Buteurs gardés par match : les plus probables selon les bookmakers. */
const MAX_SCORERS = 10;

/**
 * Cotes étendues d'un événement : « Les deux équipes marquent », « Double chance », « Buteur » (à tout moment).
 * Mêmes règles que les marchés principaux : au moins 2 bookmakers, bourses exclues ; le nom du bookmaker
 * porte « (UK) » car ces cotes ne viennent pas des opérateurs agréés en France (à vérifier chez eux avant de jouer).
 */
export function aggregateExtended(ev: OddsEvent & { bookmakers: { markets: { outcomes: { description?: string }[] }[] }[] }): Quote[] {
  const acc = new Map<string, { market: string; selection: string; best: number; bookmaker: string; sum: number; n: number }>();
  const add = (market: string, selection: string, price: number, bookmaker: string) => {
    if (!(price > 1 && price < 1000)) return;
    const k = `${market}|${selection}`;
    const cur = acc.get(k);
    if (!cur) acc.set(k, { market, selection, best: price, bookmaker, sum: price, n: 1 });
    else {
      cur.sum += price;
      cur.n++;
      if (price > cur.best) {
        cur.best = price;
        cur.bookmaker = bookmaker;
      }
    }
  };
  const dc = (name: string) => {
    const [a, b] = name.split(" or ").map((s) => s.trim());
    const side = (t: string | undefined) => (t === ev.home_team ? "1" : t === ev.away_team ? "2" : t === "Draw" ? "X" : null);
    const s = [side(a), side(b)].sort().join("");
    return s === "1X" ? "1X" : s === "2X" ? "X2" : s === "12" ? "12" : null;
  };
  for (const b of ev.bookmakers) {
    if (EXCHANGE.test(b.key)) continue;
    const title = /\(UK\)$/.test(b.title) ? b.title : `${b.title} (UK)`;
    for (const m of b.markets) {
      for (const o of m.outcomes as { name: string; price: number; description?: string }[]) {
        if (m.key === "btts") {
          if (o.name === "Yes" || o.name === "No") add("Les deux équipes marquent", o.name === "Yes" ? "Oui" : "Non", o.price, title);
        } else if (m.key === "double_chance") {
          const sel = dc(o.name);
          if (sel) add("Double chance", sel, o.price, title);
        } else if (m.key === "player_goal_scorer_anytime") {
          const player = o.description?.trim();
          if (o.name === "Yes" && player && player.length <= 60) add("Buteur", player, o.price, title);
        }
      }
    }
  }
  const all = [...acc.values()].filter((q) => q.n >= 2).map((q) => ({ market: q.market, selection: q.selection, price: q.best, bookmaker: q.bookmaker, avgPrice: Math.round((q.sum / q.n) * 100 + 1e-6) / 100, books: q.n, winamax: null, betclic: null }));
  const complete = (market: string, n: number) => {
    const qs = all.filter((q) => q.market === market);
    return qs.length === n ? qs : [];
  };
  const scorers = all.filter((q) => q.market === "Buteur").sort((a, b) => a.avgPrice - b.avgPrice).slice(0, MAX_SCORERS);
  return [...complete("Les deux équipes marquent", 2), ...complete("Double chance", 3), ...scorers];
}
