import type { ProviderCompetition, ProviderMatch, ProviderTeam } from "@/server/validation/provider";

/**
 * football-data.org (API v4). Offre gratuite : 12 compétitions, 10 requêtes/minute, clé gratuite.
 * Fournit calendrier, scores (direct compris, selon l'offre) et classements. Pas de cotes, pas de compositions.
 * https://www.football-data.org/documentation/api
 */
export const FD_BASE = "https://api.football-data.org/v4";

export interface FdTeam {
  id: number | null;
  name: string | null;
  shortName?: string | null;
  tla?: string | null;
  crest?: string | null;
}
export interface FdMatch {
  id: number;
  utcDate: string;
  status: string;
  matchday?: number | null;
  stage?: string | null;
  venue?: string | null;
  area?: { name?: string | null } | null;
  competition: { id: number; name: string; code: string };
  homeTeam: FdTeam;
  awayTeam: FdTeam;
  score: {
    fullTime: { home: number | null; away: number | null };
    halfTime?: { home: number | null; away: number | null } | null;
    duration?: string | null;
  };
  /** Présents seulement pendant le direct, selon l'offre : lus s'ils existent, jamais estimés. */
  minute?: number | string | null;
  injuryTime?: number | string | null;
  lastUpdated?: string | null;
}
export interface FdStandings {
  competition: { code: string; name: string };
  area?: { name?: string | null };
  standings: { type: string; table: { position: number; team: FdTeam; playedGames: number; form?: string | null; won: number; draw: number; lost: number; points: number; goalsFor: number; goalsAgainst: number }[] }[];
}

const STATUS: Record<string, ProviderMatch["status"]> = {
  SCHEDULED: "SCHEDULED",
  TIMED: "SCHEDULED",
  IN_PLAY: "LIVE",
  PAUSED: "LIVE",
  LIVE: "LIVE",
  FINISHED: "FINISHED",
  AWARDED: "FINISHED",
  POSTPONED: "POSTPONED",
  SUSPENDED: "POSTPONED",
  CANCELLED: "CANCELLED",
};

/** Référence interne d'une compétition par son code (aussi pour celles fournies par API-Football : FL2, EL). */
export const fdCompRef = (code: string) => `fd-c-${code}`;
export const fdTeamRef = (id: number) => `fd-t-${id}`;
export const fdMatchRef = (id: number) => `fd-${id}`;

export function fdTeam(t: FdTeam, country: string | null): ProviderTeam | null {
  if (t.id == null || !t.name) return null; // équipe encore inconnue (phase finale) : ignorée
  const short = (t.tla || t.shortName || t.name).replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "???";
  const aliases = [t.name, t.shortName, t.tla].filter((x): x is string => !!x && x.trim().length > 0);
  const crest = t.crest && /^https:\/\/\S+$/.test(t.crest) ? t.crest : null;
  return { ref: fdTeamRef(t.id), name: t.shortName || t.name, shortName: short, country, aliases, crest };
}

const STAGE: Record<string, string> = {
  LEAGUE_STAGE: "Phase de ligue",
  PLAYOFFS: "Barrages",
  LAST_16: "Huitièmes de finale",
  QUARTER_FINALS: "Quarts de finale",
  SEMI_FINALS: "Demi-finales",
  FINAL: "Finale",
};

const int = (v: unknown, max: number) => {
  const n = typeof v === "string" ? Number.parseInt(v, 10) : typeof v === "number" ? Math.trunc(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
};

/** Informations de direct fournies par football-data (aucune valeur déduite). */
export function fdLive(m: FdMatch): NonNullable<ProviderMatch["live"]> {
  const inPlay = m.status === "IN_PLAY" || m.status === "LIVE";
  const paused = m.status === "PAUSED";
  const duration = m.score?.duration ?? "REGULAR";
  const phase = paused ? "PAUSED" : inPlay ? (duration === "PENALTY_SHOOTOUT" ? "PENALTY_SHOOTOUT" : duration === "EXTRA_TIME" ? "EXTRA_TIME" : "IN_PLAY") : null;
  const updated = m.lastUpdated ? new Date(m.lastUpdated) : null;
  return {
    phase,
    minute: phase ? int(m.minute, 130) : null,
    injuryTime: phase ? int(m.injuryTime, 30) : null,
    htHome: m.score?.halfTime?.home ?? null,
    htAway: m.score?.halfTime?.away ?? null,
    sourceUpdatedAt: updated && !Number.isNaN(updated.getTime()) ? updated : null,
  };
}

/** Convertit un match football-data en match du contrat interne. Renvoie null si incomplet. */
export function fdMatch(m: FdMatch): { match: Omit<ProviderMatch, "odds">; teams: ProviderTeam[]; competition: ProviderCompetition } | null {
  const country = m.area?.name ?? null;
  const home = fdTeam(m.homeTeam, country);
  const away = fdTeam(m.awayTeam, country);
  const status = STATUS[m.status];
  if (!home || !away || !status) return null;
  const hs = m.score?.fullTime?.home ?? null;
  const as = m.score?.fullTime?.away ?? null;
  if (status === "FINISHED" && (hs === null || as === null)) return null;
  const round = m.stage && m.stage !== "REGULAR_SEASON" && STAGE[m.stage] ? STAGE[m.stage] + (m.matchday ? ` · J${m.matchday}` : "") : m.matchday ? `Journée ${m.matchday}` : null;
  return {
    competition: { ref: fdCompRef(m.competition.code), name: m.competition.name, country },
    teams: [home, away],
    match: {
      ref: fdMatchRef(m.id),
      competitionRef: fdCompRef(m.competition.code),
      homeTeamRef: home.ref,
      awayTeamRef: away.ref,
      kickoff: new Date(m.utcDate),
      status,
      round,
      venue: m.venue ?? null,
      homeScore: status === "SCHEDULED" ? null : hs,
      awayScore: status === "SCHEDULED" ? null : as,
      live: fdLive(m),
      stats: [],
      events: [],
      lineups: [],
    },
  };
}

/** Découpe une fenêtre en tranches de 10 jours maximum (limite de l'API). */
export function dateChunks(from: Date, to: Date, maxDays = 10) {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const out: { from: string; to: string }[] = [];
  let start = new Date(from);
  while (start <= to) {
    const end = new Date(Math.min(to.getTime(), start.getTime() + (maxDays - 1) * 86400_000));
    out.push({ from: day(start), to: day(end) });
    start = new Date(end.getTime() + 86400_000);
  }
  return out;
}
