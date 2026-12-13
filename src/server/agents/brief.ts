import { APP_TIMEZONE } from "@/lib/config";
import { fairProbabilities, poissonModel } from "./poisson";

/** Données d'un match pour le dossier des agents (toutes issues de la base). */
export interface BriefMatch {
  ref: string; // M1, M2…
  competition: string;
  kickoff: Date;
  home: string;
  away: string;
  isDemo: boolean;
  homeStanding: StandingRow | null;
  awayStanding: StandingRow | null;
  leagueGoalsPerTeamGame: number | null;
  homeRecent: RecentResult[];
  awayRecent: RecentResult[];
  odds: { market: string; selection: string; price: number; bookmaker: string; avgPrice: number | null; books: number | null; winamax?: number | null }[];
  oddsFetchedAt: Date | null;
}
export interface StandingRow {
  position: number;
  played: number;
  won: number;
  draw: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
  form: string | null;
}
export interface RecentResult {
  date: Date;
  opponent: string;
  venue: "dom." | "ext.";
  goalsFor: number;
  goalsAgainst: number;
}

const pct = (p: number) => `${(p * 100).toFixed(1).replace(".", ",")} %`;
const num = (n: number) => n.toFixed(2).replace(".", ",");
const when = (d: Date) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: APP_TIMEZONE, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(d);

function standingLine(name: string, s: StandingRow | null) {
  if (!s) return `${name} : classement indisponible.`;
  const avg = s.played ? ` (moyennes calculées : ${num(s.goalsFor / s.played)} marqués et ${num(s.goalsAgainst / s.played)} encaissés par match)` : "";
  return `${name} : ${s.position}e, ${s.points} pts en ${s.played} matchs (${s.won}V ${s.draw}N ${s.lost}D), buts ${s.goalsFor}-${s.goalsAgainst}${avg}${s.form ? `, forme récente ${s.form}` : ""}.`;
}

function recentLine(name: string, r: RecentResult[]) {
  if (!r.length) return `${name} : aucun résultat récent en base.`;
  return `${name} (5 derniers en base) : ${r.map((x) => `${x.goalsFor}-${x.goalsAgainst} ${x.venue} vs ${x.opponent}`).join(" ; ")}.`;
}

/** Dossier factuel transmis aux agents. Aucun chiffre n'y est inventé : tout vient de la base ou d'un calcul explicite. */
export function buildBrief(matches: BriefMatch[], now: Date, opts: { withOdds?: boolean } = {}) {
  const withOdds = opts.withOdds ?? true;
  const out: string[] = [];
  out.push(`DOSSIER FACTUEL (généré le ${when(now)}, heure de Paris).`);
  if (matches.some((m) => m.isDemo)) out.push("ATTENTION : données DEMO fictives.");
  out.push("Sources : calendrier, scores et classements football-data.org ; cotes des bookmakers agréés en France via The Odds API (meilleure cote, Winamax, moyenne).");
  out.push("Données NON disponibles dans ce bloc : xG, statistiques de match. Compositions, blessures, suspensions et contexte : uniquement via la section ACTUALITÉS (si elle est vide, tu ne sais rien). Ne les invente jamais.");
  for (const m of matches) {
    out.push("");
    out.push(`[${m.ref}] ${m.home} – ${m.away} · ${m.competition} · ${when(m.kickoff)}`);
    out.push(standingLine(m.home, m.homeStanding));
    out.push(standingLine(m.away, m.awayStanding));
    out.push(recentLine(m.home, m.homeRecent));
    out.push(recentLine(m.away, m.awayRecent));
    const model =
      m.homeStanding && m.awayStanding && m.leagueGoalsPerTeamGame
        ? poissonModel(m.homeStanding, m.awayStanding, m.leagueGoalsPerTeamGame)
        : null;
    const modelProb = (market: string, selection: string) => {
      if (!model) return null;
      if (market === "1X2") return selection === "1" ? model.p1 : selection === "X" ? model.px : selection === "2" ? model.p2 : null;
      if (market === "Plus/Moins 2,5") return selection === "Plus de 2,5" ? model.over25 : selection === "Moins de 2,5" ? 1 - model.over25 : null;
      return null;
    };
    if (!withOdds) continue; // cotes et probabilités : table des candidats calculée par l'application (Lab v2)
    if (!m.odds.length) {
      out.push("Cotes : aucune cote disponible. Aucun pari ne peut être proposé sur ce match.");
    } else {
      out.push(`Cotes (récupérées ${m.oddsFetchedAt ? when(m.oddsFetchedAt) : "date inconnue"}) — seules sélections autorisées :`);
      const markets = new Map<string, BriefMatch["odds"]>();
      for (const o of m.odds) markets.set(o.market, [...(markets.get(o.market) ?? []), o]);
      for (const [market, qs] of markets) {
        const ref = qs.map((q) => q.avgPrice ?? q.price);
        const { margin, probs } = fairProbabilities(ref);
        out.push(`  Marché "${market}" (marge moyenne ${pct(margin)}) :`);
        qs.forEach((q, i) => {
          const mp = modelProb(market, q.selection);
          const cmp =
            mp === null
              ? ""
              : ` ; modèle de Poisson ${pct(mp)} (écart ${mp - probs[i] >= 0 ? "+" : ""}${((mp - probs[i]) * 100).toFixed(1).replace(".", ",")} pts ; espérance à la meilleure cote ${mp * q.price - 1 >= 0 ? "+" : ""}${((mp * q.price - 1) * 100).toFixed(1).replace(".", ",")} %)`;
          out.push(`    - sélection "${q.selection}" : meilleure cote ${num(q.price)} (${q.bookmaker})${q.winamax ? `, Winamax ${num(q.winamax)}` : ""}${q.avgPrice ? `, moyenne ${num(q.avgPrice)} sur ${q.books} bookmakers` : ""} ; probabilité sans marge ${pct(probs[i])}${cmp}`);
        });
      }
    }
    if (model) {
      out.push(
        `Modèle de Poisson calculé par l'application (indicatif, avantage du terrain supposé) : buts attendus ${num(model.lambdaHome)} – ${num(model.lambdaAway)} ; 1 ${pct(model.p1)}, X ${pct(model.px)}, 2 ${pct(model.p2)} ; plus de 2,5 buts ${pct(model.over25)}.`,
      );
    } else {
      out.push("Modèle de Poisson : non calculable (classement insuffisant).");
    }
  }
  return out.join("\n");
}
