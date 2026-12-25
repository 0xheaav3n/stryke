import type { ProviderCompetition, ProviderMatch, ProviderTeam } from "@/server/validation/provider";
import { matchKnownTeam, type KnownTeam } from "./api-football";

/**
 * ESPN (site.api.espn.com) : calendrier, résultats et classements publics, sans clé.
 * Sert aux compétitions absentes de l'offre gratuite football-data.org : Belgique, Ligue 2,
 * Ligue Europa, Ligue Conférence, et les coupes nationales des championnats suivis. Une requête donne tout un mois d'une compétition (`dates=AAAAMM`).
 */
export const ESPN_BASE = "https://site.api.espn.com/apis";

/**
 * Coupes nationales des championnats suivis : pas de classement ; les clubs déjà suivis gardent leur fiche,
 * mais seulement ceux du même pays (nom de pays football-data.org), pour ne pas confondre Atlético CP et Atlético Madrid.
 */
const DOMESTIC_CUPS: Record<string, string> = {
  "fra.coupe_de_france": "France",
  "eng.league_cup": "England",
  "eng.fa": "England",
  "esp.copa_del_rey": "Spain",
  "ita.coppa_italia": "Italy",
  "ger.dfb_pokal": "Germany",
  "ned.cup": "Netherlands",
  "por.taca.portugal": "Portugal",
};

/** Compétitions suivies via ESPN : code interne → identifiant de ligue ESPN. */
export function espnLeagues(spec = process.env.ESPN_LEAGUES?.trim() || "FL2:fra.2,BE1:bel.1,DSL:den.1,SPFL:sco.1,SAU:ksa.1,EL:uefa.europa,ECL:uefa.europa.conf,CDF:fra.coupe_de_france,EFL:eng.league_cup,FAC:eng.fa,CDR:esp.copa_del_rey,CIT:ita.coppa_italia,DFB:ger.dfb_pokal,KNVB:ned.cup,TCP:por.taca.portugal") {
  return spec
    .split(",")
    .map((p) => p.trim().split(":"))
    .filter((p) => p.length === 2 && /^[A-Z0-9]{2,5}$/.test(p[0]!.toUpperCase()) && /^[a-z0-9._]+$/.test(p[1]!))
    .map(([code, slug]) => ({ code: code!.toUpperCase(), slug: slug!, cup: slug!.startsWith("uefa.") || slug! in DOMESTIC_CUPS, table: !(slug! in DOMESTIC_CUPS), area: DOMESTIC_CUPS[slug!] ?? null }));
}

export interface EspnTeam {
  id: string;
  displayName?: string;
  shortDisplayName?: string;
  abbreviation?: string;
  logo?: string;
  logos?: { href?: string }[];
}
export interface EspnEvent {
  id: string;
  date: string;
  week?: { number?: number } | null;
  status: { displayClock?: string; period?: number; type: { name: string; state: string; completed?: boolean } };
  competitions: {
    venue?: { fullName?: string } | null;
    competitors: { homeAway: "home" | "away"; score?: string | null; team: EspnTeam }[];
  }[];
}
export interface EspnScoreboard {
  leagues?: { name?: string; abbreviation?: string }[];
  events?: EspnEvent[];
}
export interface EspnStandings {
  children?: { name?: string; standings?: { entries?: EspnStandingEntry[] } }[];
  standings?: { entries?: EspnStandingEntry[] };
}
export interface EspnStandingEntry {
  team: EspnTeam;
  stats: { name: string; value?: number | null }[];
}

export const espnTeamRef = (id: string) => `es-t-${id}`;
export const espnMatchRef = (id: string) => `es-${id}`;

/** Nom en français des compétitions suivies via ESPN. */
const NAMES: Record<string, string> = {
  FL2: "Ligue 2",
  BE1: "Pro League",
  DSL: "Superliga",
  SPFL: "Premiership",
  SAU: "Saudi Pro League",
  EL: "Ligue Europa",
  ECL: "Ligue Conférence",
  CDF: "Coupe de France",
  EFL: "Coupe de la Ligue anglaise",
  FAC: "FA Cup",
  CDR: "Coupe du Roi",
  CIT: "Coupe d'Italie",
  DFB: "Coupe d'Allemagne",
  KNVB: "Coupe des Pays-Bas",
  TCP: "Coupe du Portugal",
};
/** Nom affiché d'une ligue suivie par ESPN (null si inconnue). */
export const espnLeagueName = (code: string): string | null => NAMES[code] ?? null;

const COUNTRY: Record<string, string | null> = {
  FL2: "France",
  BE1: "Belgique",
  DSL: "Danemark",
  SPFL: "Écosse",
  SAU: "Arabie saoudite",
  EL: null,
  ECL: null,
  CDF: "France",
  EFL: "Angleterre",
  FAC: "Angleterre",
  CDR: "Espagne",
  CIT: "Italie",
  DFB: "Allemagne",
  KNVB: "Pays-Bas",
  TCP: "Portugal",
};

export function espnCompetition(code: string): ProviderCompetition {
  return { ref: `fd-c-${code}`, name: NAMES[code] ?? code, country: COUNTRY[code] ?? "Europe" };
}

export function espnTeam(t: EspnTeam, country: string | null): ProviderTeam | null {
  if (!t?.id || !t.displayName) return null;
  const short = (t.abbreviation || t.displayName.replace(/[^A-Za-z0-9]/g, "").slice(0, 3)).toUpperCase().slice(0, 5) || "???";
  const logo = t.logo ?? t.logos?.[0]?.href;
  const crest = logo && /^https:\/\/\S+$/.test(logo) && logo.length <= 300 ? logo : null;
  const aliases = [...new Set([t.displayName, t.shortDisplayName].filter((x): x is string => !!x))];
  return { ref: espnTeamRef(t.id), name: t.displayName, shortName: short, country, aliases, crest };
}

function status(s: EspnEvent["status"]): { status: ProviderMatch["status"]; phase: NonNullable<ProviderMatch["live"]>["phase"] } | null {
  const name = s.type.name;
  if (/POSTPONED|DELAYED/.test(name)) return { status: "POSTPONED", phase: null };
  if (/CANCEL|ABANDON|FORFEIT/.test(name)) return { status: "CANCELLED", phase: null };
  if (s.type.state === "pre") return { status: "SCHEDULED", phase: null };
  if (s.type.state === "post") return s.type.completed === false ? null : { status: "FINISHED", phase: null };
  if (s.type.state === "in") {
    if (/HALFTIME|END_OF/.test(name)) return { status: "LIVE", phase: "PAUSED" };
    if (/SHOOTOUT/.test(name)) return { status: "LIVE", phase: "PENALTY_SHOOTOUT" };
    if (/EXTRA|OVERTIME/.test(name)) return { status: "LIVE", phase: "EXTRA_TIME" };
    return { status: "LIVE", phase: "IN_PLAY" };
  }
  return null;
}

/** « 67' » → 67 ; « 90'+5' » → 90 et 5 de temps additionnel. */
function clock(c: string | undefined) {
  const m = /^(\d{1,3})'(?:\+(\d{1,2})')?$/.exec((c ?? "").trim());
  if (!m) return { minute: null, extra: null };
  const minute = Number(m[1]);
  const extra = m[2] ? Number(m[2]) : null;
  return { minute: minute <= 130 ? minute : null, extra: extra !== null && extra <= 30 ? extra : null };
}

function goals(v: string | null | undefined) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n < 40 ? n : null;
}

/**
 * Convertit un match ESPN. En coupe d'Europe, les clubs déjà suivis par football-data.org (ex. Lyon)
 * gardent leur fiche, pour ne pas couper leur historique.
 */
export function espnMatch(e: EspnEvent, code: string, known: KnownTeam[]): { match: Omit<ProviderMatch, "odds">; teams: ProviderTeam[]; competition: ProviderCompetition } | null {
  const comp = espnCompetition(code);
  const c = e.competitions?.[0];
  if (!c) return null;
  const st = status(e.status);
  const home = c.competitors.find((x) => x.homeAway === "home");
  const away = c.competitors.find((x) => x.homeAway === "away");
  if (!st || !home || !away) return null;
  const side = (t: EspnTeam): ProviderTeam | null => {
    const own = espnTeam(t, comp.country === "Europe" ? null : comp.country);
    if (!own) return null;
    const k = known.length ? matchKnownTeam(own.name, known) : null;
    return k ? { ref: k.ref, name: k.name, shortName: k.shortName, country: k.country, aliases: [...new Set([...k.aliases, ...(own.aliases ?? [])])], crest: k.crest } : own;
  };
  const h = side(home.team);
  const a = side(away.team);
  if (!h || !a || h.ref === a.ref) return null;
  const hs = goals(home.score);
  const as = goals(away.score);
  if (st.status === "FINISHED" && (hs === null || as === null)) return null;
  const kickoff = new Date(e.date);
  if (Number.isNaN(kickoff.getTime())) return null;
  const { minute, extra } = st.phase ? clock(e.status.displayClock) : { minute: null, extra: null };
  return {
    competition: comp,
    teams: [h, a],
    match: {
      ref: espnMatchRef(e.id),
      competitionRef: comp.ref,
      homeTeamRef: h.ref,
      awayTeamRef: a.ref,
      kickoff,
      status: st.status,
      round: e.week?.number ? `Journée ${e.week.number}` : null,
      venue: c.venue?.fullName ?? null,
      homeScore: st.status === "SCHEDULED" ? null : hs,
      awayScore: st.status === "SCHEDULED" ? null : as,
      live: { phase: st.phase, minute, injuryTime: extra, htHome: null, htAway: null, sourceUpdatedAt: null },
      stats: [],
      events: [],
      lineups: [],
    },
  };
}

/** Classement ESPN au format interne (championnats et phase de ligue des coupes d'Europe ; pas les coupes nationales). */
export function espnStandingRows(data: EspnStandings, code: string) {
  const comp = espnCompetition(code);
  const entries = data.children?.[0]?.standings?.entries ?? data.standings?.entries ?? [];
  const teams: ProviderTeam[] = [];
  const rows: { competitionRef: string; teamRef: string; position: number; played: number; won: number; draw: number; lost: number; goalsFor: number; goalsAgainst: number; points: number; form: string | null }[] = [];
  for (const e of entries) {
    const t = espnTeam(e.team, comp.country);
    if (!t) continue;
    const v = (n: string) => {
      const x = e.stats.find((s) => s.name === n)?.value;
      return typeof x === "number" && Number.isFinite(x) ? Math.round(x) : null;
    };
    const [position, played, won, draw, lost, gf, ga, points] = [v("rank"), v("gamesPlayed"), v("wins"), v("ties"), v("losses"), v("pointsFor"), v("pointsAgainst"), v("points")];
    if (position === null || played === null || won === null || draw === null || lost === null || gf === null || ga === null || points === null) continue;
    teams.push(t);
    rows.push({ competitionRef: comp.ref, teamRef: t.ref, position, played, won, draw, lost, goalsFor: gf, goalsAgainst: ga, points, form: null });
  }
  return { competition: comp, teams, rows };
}
