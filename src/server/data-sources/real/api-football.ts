import type { ProviderCompetition, ProviderMatch, ProviderTeam } from "@/server/validation/provider";
import { bestSimilarity } from "./names";

/**
 * API-Football (api-sports.io, API v3), offre gratuite : 100 requêtes par jour, 10 par minute.
 * Sert uniquement aux compétitions absentes de l'offre gratuite football-data.org (Ligue 2, Europa League).
 * Limite de l'offre gratuite : une requête « tous les matchs d'une date » n'est acceptée que pour hier,
 * aujourd'hui et demain ; pas d'accès par saison ni aux classements de la saison en cours.
 * https://www.api-football.com/documentation-v3
 */
export const AF_BASE = "https://v3.football.api-sports.io";

export interface AfTeam {
  id: number | null;
  name: string | null;
  logo?: string | null;
}
export interface AfFixture {
  fixture: {
    id: number;
    date: string;
    venue?: { name?: string | null; city?: string | null } | null;
    status: { short: string; elapsed?: number | null; extra?: number | null };
  };
  league: { id: number; name: string; country?: string | null; round?: string | null };
  teams: { home: AfTeam; away: AfTeam };
  goals: { home: number | null; away: number | null };
  score?: { halftime?: { home: number | null; away: number | null } | null } | null;
}
export interface AfResponse {
  errors: unknown;
  results?: number;
  response?: AfFixture[];
}

/** Compétitions suivies via API-Football : code interne → identifiant de ligue API-Football. */
export function afLeagues(spec = process.env.API_FOOTBALL_LEAGUES?.trim() || "FL2:62,EL:3") {
  return spec
    .split(",")
    .map((p) => p.trim().split(":"))
    .filter((p) => p.length === 2 && /^[A-Z0-9]{2,5}$/.test(p[0]!.toUpperCase()) && /^\d+$/.test(p[1]!))
    .map(([code, id]) => ({ code: code!.toUpperCase(), id: Number(id) }));
}

const STATUS: Record<string, ProviderMatch["status"]> = {
  TBD: "SCHEDULED",
  NS: "SCHEDULED",
  "1H": "LIVE",
  HT: "LIVE",
  "2H": "LIVE",
  ET: "LIVE",
  BT: "LIVE",
  P: "LIVE",
  LIVE: "LIVE",
  SUSP: "LIVE",
  INT: "LIVE",
  FT: "FINISHED",
  AET: "FINISHED",
  PEN: "FINISHED",
  AWD: "FINISHED",
  WO: "FINISHED",
  PST: "POSTPONED",
  CANC: "CANCELLED",
  ABD: "CANCELLED",
};
const PHASE: Record<string, NonNullable<ProviderMatch["live"]>["phase"]> = {
  "1H": "IN_PLAY",
  "2H": "IN_PLAY",
  LIVE: "IN_PLAY",
  HT: "PAUSED",
  BT: "PAUSED",
  SUSP: "PAUSED",
  INT: "PAUSED",
  ET: "EXTRA_TIME",
  P: "PENALTY_SHOOTOUT",
};

export const afTeamRef = (id: number) => `af-t-${id}`;
export const afMatchRef = (id: number) => `af-${id}`;

/** Message d'erreur renvoyé dans le corps (API-Football répond 200 même en cas de refus). */
export function afError(errors: unknown): { message: string; kind: "daily" | "minute" | "other" } | null {
  if (!errors || (Array.isArray(errors) && !errors.length) || (typeof errors === "object" && !Object.keys(errors).length)) return null;
  const entries = Object.entries(errors as Record<string, unknown>);
  const message = entries.map(([, v]) => String(v)).join(" ; ") || "erreur inconnue";
  const keys = entries.map(([k]) => k.toLowerCase());
  if (keys.includes("ratelimit")) return { message, kind: "minute" };
  if (keys.includes("requests")) return { message, kind: "daily" };
  return { message, kind: "other" };
}

function round(r: string | null | undefined) {
  if (!r) return null;
  const day = /^Regular Season - (\d+)$/.exec(r);
  if (day) return `Journée ${day[1]}`;
  const ko: Record<string, string> = {
    "Round of 16": "Huitièmes de finale",
    "Quarter-finals": "Quarts de finale",
    "Semi-finals": "Demi-finales",
    Final: "Finale",
    "Knockout Round Play-offs": "Barrages",
  };
  if (ko[r]) return ko[r];
  const league = /^League Stage - (\d+)$/.exec(r);
  if (league) return `Phase de ligue · J${league[1]}`;
  return r.slice(0, 60);
}

/** Équipe API-Football au format interne (écusson https uniquement). */
export function afTeam(t: AfTeam, country: string | null): ProviderTeam | null {
  if (t.id == null || !t.name) return null;
  const short = t.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "???";
  const crest = t.logo && /^https:\/\/\S+$/.test(t.logo) && t.logo.length <= 300 ? t.logo : null;
  return { ref: afTeamRef(t.id), name: t.name, shortName: short, country, aliases: [t.name], crest };
}

export interface KnownTeam {
  ref: string;
  name: string;
  shortName: string;
  country: string | null;
  aliases: string[];
  crest: string | null;
}

/**
 * Équipe déjà connue par football-data.org (ex. Lyon en Europa League) : même fiche, pour garder son historique.
 * Appariement seulement s'il est net (similarité ≥ 0,9 et nettement devant le deuxième candidat) ; sinon nouvelle équipe.
 */
export function matchKnownTeam(name: string, known: KnownTeam[]): KnownTeam | null {
  const scored = known.map((k) => ({ k, s: bestSimilarity(name, [k.name, ...k.aliases]) })).sort((a, b) => b.s - a.s);
  const [best, second] = scored;
  if (!best || best.s < 0.9) return null;
  if (second && second.s > best.s - 0.15) return null; // ambigu (ex. « Paris ») : pas d'appariement
  return best.k;
}

/**
 * Convertit un match API-Football. `compRef` : référence interne de la compétition ;
 * `known` : équipes football-data auxquelles rattacher les clubs déjà suivis (coupes d'Europe), vide sinon.
 */
export function afMatch(f: AfFixture, compRef: string, known: KnownTeam[]): { match: Omit<ProviderMatch, "odds">; teams: ProviderTeam[]; competition: ProviderCompetition } | null {
  const country = f.league.country && f.league.country !== "World" ? f.league.country : "Europe";
  const status = STATUS[f.fixture.status.short];
  const side = (t: AfTeam): ProviderTeam | null => {
    const own = afTeam(t, country === "Europe" ? null : country);
    if (!own) return null;
    const k = known.length ? matchKnownTeam(own.name, known) : null;
    return k ? { ref: k.ref, name: k.name, shortName: k.shortName, country: k.country, aliases: [...new Set([...k.aliases, own.name])], crest: k.crest } : own;
  };
  const home = side(f.teams.home);
  const away = side(f.teams.away);
  if (!status || !home || !away || home.ref === away.ref) return null;
  const hs = f.goals.home;
  const as = f.goals.away;
  if (status === "FINISHED" && (hs === null || as === null)) return null;
  const kickoff = new Date(f.fixture.date);
  if (Number.isNaN(kickoff.getTime())) return null;
  const phase = PHASE[f.fixture.status.short] ?? null;
  const elapsed = f.fixture.status.elapsed;
  const extra = f.fixture.status.extra;
  const int = (v: unknown, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);
  return {
    competition: { ref: compRef, name: f.league.name, country },
    teams: [home, away],
    match: {
      ref: afMatchRef(f.fixture.id),
      competitionRef: compRef,
      homeTeamRef: home.ref,
      awayTeamRef: away.ref,
      kickoff,
      status,
      round: round(f.league.round),
      venue: f.fixture.venue?.name ?? null,
      homeScore: status === "SCHEDULED" ? null : hs,
      awayScore: status === "SCHEDULED" ? null : as,
      live: {
        phase,
        minute: phase ? int(elapsed, 130) : null,
        injuryTime: phase ? int(extra, 30) : null,
        htHome: f.score?.halftime?.home ?? null,
        htAway: f.score?.halftime?.away ?? null,
        sourceUpdatedAt: null,
      },
      stats: [],
      events: [],
      lineups: [],
    },
  };
}
