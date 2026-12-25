import "server-only";
import type { FootballDataProvider, FetchContext } from "../types";
import type { ProviderCompetition, ProviderMatch, ProviderSnapshot, ProviderTeam } from "@/server/validation/provider";
import { FD_BASE, dateChunks, fdCompRef, fdMatch, fdTeam, fdTeamRef, type FdMatch, type FdStandings } from "./football-data";
import { EXTENDED_KEYS, ODDS_BASE, SPORT_KEYS, aggregateExtended, aggregateOdds, type OddsEvent } from "./odds-api";
import { matchEvent, type Candidate } from "./names";
import { RateLimitError, SourceError, getJson } from "./http";
import { AF_BASE, afError, afLeagues, afMatch, type AfResponse, type KnownTeam } from "./api-football";
import { ESPN_BASE, espnLeagues, espnMatch, espnStandingRows, type EspnScoreboard, type EspnStandings } from "./espn";

const env = (k: string) => process.env[k]?.trim() || undefined;

export function realConfig() {
  return {
    fdToken: env("FOOTBALL_DATA_TOKEN"),
    oddsKey: env("ODDS_API_KEY"),
    competitions: (env("FOOTBALL_COMPETITIONS") ?? "PL,ELC,PD,SA,BL1,FL1,DED,PPL,CL").split(",").map((c) => c.trim().toUpperCase()).filter(Boolean),
    // bookmakers agréés en France (Winamax, Betclic, Unibet, PMU, NetBet)
    oddsRegions: env("ODDS_REGIONS") ?? "fr",
    oddsRefreshMinutes: Number(env("ODDS_REFRESH_MINUTES") ?? 360),
    pastDays: Number(env("REAL_PAST_DAYS") ?? 56),
    /** API-Football : compétitions absentes de l'offre gratuite football-data.org (Ligue 2, Europa League) */
    afKey: env("API_FOOTBALL_KEY"),
    // API-Football seulement pour ce qu'ESPN ne couvre pas
    afLeagues: env("API_FOOTBALL_KEY") ? afLeagues().filter((l) => !espnLeagues().some((e) => e.code === l.code)) : [],
    espnLeagues: env("ESPN_DISABLED") ? [] : espnLeagues(),
  };
}

/** Codes de toutes les compétitions suivies, toutes sources confondues. */
export const followedCodes = (cfg = realConfig()) => [
  ...new Set([...cfg.competitions, ...cfg.espnLeagues.map((l) => l.code), ...cfg.afLeagues.map((l) => l.code)]),
];

type RealConfig = ReturnType<typeof realConfig>;
const FD_SOURCE = { source: "football-data.org", retryAfterHeader: "x-requestcounter-reset" } as const;

/** Calendrier et résultats d'une tranche de dates, toutes compétitions suivies (une requête). */
export async function fetchMatchesChunk(cfg: RealConfig, chunk: { from: string; to: string }, opts: { noWait?: boolean } = {}) {
  // football-data.org exclut le jour dateTo : on demande jusqu'au lendemain pour inclure chunk.to
  const dayAfter = new Date(Date.parse(`${chunk.to}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  const url = `${FD_BASE}/matches?competitions=${cfg.competitions.join(",")}&dateFrom=${chunk.from}&dateTo=${dayAfter}`;
  const { data, headers } = await getJson<{ matches: FdMatch[] }>(url, { headers: { "X-Auth-Token": cfg.fdToken! }, ...FD_SOURCE, noWait: opts.noWait });
  const competitions = new Map<string, ProviderCompetition>();
  const teams = new Map<string, ProviderTeam>();
  const matches = new Map<string, Omit<ProviderMatch, "odds">>();
  const raws = new Map<string, FdMatch>();
  for (const raw of data.matches ?? []) {
    const conv = fdMatch(raw);
    if (!conv) continue;
    competitions.set(conv.competition.ref, conv.competition);
    for (const t of conv.teams) teams.set(t.ref, t);
    matches.set(conv.match.ref, conv.match);
    raws.set(conv.match.ref, raw);
  }
  return { competitions, teams, matches, raws, headers };
}

/**
 * Tous les matchs d'une date des compétitions API-Football suivies (une requête).
 * `known` : équipes football-data déjà en base, pour rattacher les clubs des coupes d'Europe.
 */
export async function fetchAfDay(cfg: RealConfig, date: string, known: KnownTeam[]) {
  const { data, headers } = await getJson<AfResponse>(`${AF_BASE}/fixtures?date=${date}`, { headers: { "x-apisports-key": cfg.afKey! }, source: "API-Football", noWait: true });
  const err = afError(data.errors);
  if (err?.kind === "minute") throw new RateLimitError("API-Football", 60);
  if (err) throw new SourceError(`API-Football : ${err.message}`);
  const competitions = new Map<string, ProviderCompetition>();
  const teams = new Map<string, ProviderTeam>();
  const matches = new Map<string, Omit<ProviderMatch, "odds">>();
  for (const f of data.response ?? []) {
    const league = cfg.afLeagues.find((l) => l.id === f.league.id);
    if (!league) continue;
    // rattachement aux clubs déjà suivis seulement en coupe d'Europe (les clubs de Ligue 2 n'y sont pas)
    const conv = afMatch(f, fdCompRef(league.code), f.league.country === "World" ? known : []);
    if (!conv) continue;
    competitions.set(conv.competition.ref, conv.competition);
    for (const t of conv.teams) teams.set(t.ref, t);
    matches.set(conv.match.ref, conv.match);
  }
  const left = Number(headers.get("x-ratelimit-requests-remaining"));
  return { competitions, teams, matches, remaining: Number.isFinite(left) ? left : null };
}

/** Tous les matchs d'un mois d'une compétition suivie via ESPN (`month` : AAAA-MM). */
export async function fetchEspnMonth(cfg: RealConfig, code: string, month: string, known: KnownTeam[]) {
  const league = cfg.espnLeagues.find((l) => l.code === code);
  if (!league) throw new SourceError(`Compétition ${code} non suivie via ESPN.`);
  const { data } = await getJson<EspnScoreboard>(`${ESPN_BASE}/site/v2/sports/soccer/${league.slug}/scoreboard?dates=${month.replace("-", "")}`, { source: "ESPN", noWait: true });
  const competitions = new Map<string, ProviderCompetition>();
  const teams = new Map<string, ProviderTeam>();
  const matches = new Map<string, Omit<ProviderMatch, "odds">>();
  for (const e of data.events ?? []) {
    // rattachement aux clubs déjà suivis seulement en coupe (coupe nationale : clubs du même pays)
    const conv = espnMatch(e, code, league.cup ? (league.area ? known.filter((k) => k.country === league.area) : known) : []);
    if (!conv) continue;
    competitions.set(conv.competition.ref, conv.competition);
    for (const t of conv.teams) teams.set(t.ref, t);
    matches.set(conv.match.ref, conv.match);
  }
  return { competitions, teams, matches };
}

/** Classement d'un championnat suivi via ESPN. */
export async function fetchEspnStandings(cfg: RealConfig, code: string) {
  const league = cfg.espnLeagues.find((l) => l.code === code);
  if (!league || !league.table) throw new SourceError(`Pas de classement ESPN pour ${code}.`);
  const { data } = await getJson<EspnStandings>(`${ESPN_BASE}/v2/sports/soccer/${league.slug}/standings`, { source: "ESPN", noWait: true });
  return espnStandingRows(data, code);
}

/** Classement d'une compétition (une requête). */
export async function fetchStandingsPart(cfg: RealConfig, code: string, opts: { noWait?: boolean } = {}) {
  const { data, headers } = await getJson<FdStandings>(`${FD_BASE}/competitions/${code}/standings`, { headers: { "X-Auth-Token": cfg.fdToken! }, ...FD_SOURCE, noWait: opts.noWait });
  const country = data.area?.name ?? null;
  const competition: ProviderCompetition = { ref: fdCompRef(code), name: data.competition.name, country };
  const teams = new Map<string, ProviderTeam>();
  const standings: NonNullable<ProviderSnapshot["standings"]> = [];
  for (const table of data.standings.filter((s) => s.type === "TOTAL")) {
    for (const row of table.table) {
      const t = fdTeam(row.team, country);
      if (!t || teams.has(t.ref)) continue;
      teams.set(t.ref, t);
      standings.push({
        competitionRef: fdCompRef(code),
        teamRef: fdTeamRef(row.team.id!),
        position: row.position,
        played: row.playedGames,
        won: row.won,
        draw: row.draw,
        lost: row.lost,
        goalsFor: row.goalsFor,
        goalsAgainst: row.goalsAgainst,
        points: row.points,
        form: row.form ?? null,
      });
    }
  }
  return { competition, teams, standings, headers };
}

/** Cotes d'une compétition, appariées aux matchs à venir fournis (une requête The Odds API). */
export async function fetchOddsPart(cfg: RealConfig, code: string, candidates: Candidate[], opts: { noWait?: boolean } = {}) {
  const sport = SPORT_KEYS[code];
  const odds = new Map<string, NonNullable<ProviderMatch["odds"]>>();
  if (!sport || !candidates.length || !cfg.oddsKey) return { odds, matched: 0, unmatched: 0, remaining: null as string | null };
  const url = `${ODDS_BASE}/sports/${sport}/odds?apiKey=${encodeURIComponent(cfg.oddsKey)}&regions=${cfg.oddsRegions}&markets=h2h,totals&oddsFormat=decimal&dateFormat=iso`;
  const { data, headers: h } = await getJson<OddsEvent[]>(url, { source: "The Odds API", noWait: opts.noWait });
  let matched = 0;
  let unmatched = 0;
  for (const ev of data) {
    const key = matchEvent({ home: ev.home_team, away: ev.away_team, kickoff: new Date(ev.commence_time) }, candidates);
    if (!key) {
      unmatched++;
      continue;
    }
    const q = aggregateOdds(ev);
    if (q.length) {
      odds.set(key, q);
      matched++;
    }
  }
  return { odds, matched, unmatched, remaining: h.get("x-requests-remaining") };
}

/** Événements à venir d'une compétition chez The Odds API (gratuit : aucun crédit). */
export async function fetchOddsEvents(cfg: RealConfig, code: string) {
  const sport = SPORT_KEYS[code];
  if (!sport || !cfg.oddsKey) return [];
  const { data } = await getJson<{ id: string; commence_time: string; home_team: string; away_team: string }[]>(
    `${ODDS_BASE}/sports/${sport}/events?apiKey=${encodeURIComponent(cfg.oddsKey)}&dateFormat=iso`,
    { source: "The Odds API", noWait: true },
  );
  return data;
}

/** Cotes étendues d'un match (buteur, les deux équipes marquent, double chance) : 3 crédits. */
export async function fetchExtendedOdds(cfg: RealConfig, code: string, eventId: string) {
  const sport = SPORT_KEYS[code]!;
  const { data, headers } = await getJson<OddsEvent>(
    `${ODDS_BASE}/sports/${sport}/events/${encodeURIComponent(eventId)}/odds?apiKey=${encodeURIComponent(cfg.oddsKey!)}&regions=uk&markets=${EXTENDED_KEYS}&oddsFormat=decimal&dateFormat=iso`,
    { source: "The Odds API", noWait: true },
  );
  const left = Number(headers.get("x-requests-remaining"));
  return { quotes: aggregateExtended(data), remaining: Number.isFinite(left) ? left : null };
}

export interface ScorerRow {
  name: string;
  teamRef: string;
  goals: number;
  penalties: number;
  assists: number;
  played: number;
}

/** Meilleurs buteurs d'une compétition (football-data.org, une requête). */
export async function fetchScorersPart(cfg: RealConfig, code: string, opts: { noWait?: boolean } = {}) {
  const { data, headers } = await getJson<{ scorers?: { player: { name: string }; team: { id: number | null }; goals: number | null; assists: number | null; penalties: number | null; playedMatches: number | null }[] }>(
    `${FD_BASE}/competitions/${code}/scorers?limit=60`,
    { headers: { "X-Auth-Token": cfg.fdToken! }, ...FD_SOURCE, noWait: opts.noWait },
  );
  const rows: ScorerRow[] = (data.scorers ?? [])
    .filter((r) => r.team?.id != null && r.player?.name && (r.goals ?? 0) > 0)
    .map((r) => ({ name: r.player.name, teamRef: fdTeamRef(r.team.id!), goals: r.goals ?? 0, penalties: r.penalties ?? 0, assists: r.assists ?? 0, played: r.playedMatches ?? 0 }));
  return { rows, headers };
}

/**
 * Fournisseur RÉEL : football-data.org (calendrier, scores, classements) + The Odds API (cotes).
 * Les clés restent côté serveur (.env), elles ne sont jamais envoyées au navigateur.
 */
export const realProvider: FootballDataProvider = {
  info: {
    id: "real",
    name: "football-data.org + The Odds API",
    isFictional: false,
    description: "Matchs, scores finaux et classements réels (football-data.org) ; cotes réelles de plusieurs bookmakers (The Odds API).",
    capabilities: { liveScores: true, lineups: false, events: false, stats: false, odds: true },
  },

  async fetchSnapshot(window, now, ctx?: FetchContext): Promise<ProviderSnapshot> {
    const cfg = realConfig();
    if (!cfg.fdToken) throw new SourceError("Clé football-data.org manquante : renseignez FOOTBALL_DATA_TOKEN dans le fichier .env.");
    const notes: string[] = [];

    const competitions = new Map<string, ProviderCompetition>();
    const teams = new Map<string, ProviderTeam>();
    const matches = new Map<string, Omit<ProviderMatch, "odds">>();
    const compOfMatch = new Map<string, string>();
    const fdTeamsOfMatch = new Map<string, FdMatch>();

    // 1) Calendrier et résultats
    const from = new Date(Math.min(window.from.getTime(), now.getTime() - cfg.pastDays * 86400_000));
    for (const chunk of dateChunks(from, window.to)) {
      const part = await fetchMatchesChunk(cfg, chunk);
      for (const [k, v] of part.competitions) competitions.set(k, v);
      for (const [k, v] of part.teams) teams.set(k, v);
      for (const [k, v] of part.matches) matches.set(k, v);
      for (const [k, raw] of part.raws) {
        compOfMatch.set(k, raw.competition.code);
        fdTeamsOfMatch.set(k, raw);
      }
    }

    // 2) Classements
    const standings: NonNullable<ProviderSnapshot["standings"]> = [];
    for (const code of cfg.competitions) {
      try {
        const part = await fetchStandingsPart(cfg, code);
        competitions.set(part.competition.ref, competitions.get(part.competition.ref) ?? part.competition);
        for (const [k, t] of part.teams) if (!teams.has(k)) teams.set(k, t);
        standings.push(...part.standings);
      } catch (e) {
        notes.push(`Classement ${code} indisponible : ${e instanceof Error ? e.message : e}`);
      }
    }

    // 3) Cotes réelles (économie de crédits : rafraîchies au plus toutes les ODDS_REFRESH_MINUTES)
    const odds = new Map<string, NonNullable<ProviderMatch["odds"]>>();
    let oddsFetched = false;
    const fresh = ctx?.lastOddsFetch && now.getTime() - ctx.lastOddsFetch.getTime() < cfg.oddsRefreshMinutes * 60_000;
    if (!cfg.oddsKey) {
      notes.push("Cotes non récupérées : ODDS_API_KEY absente du fichier .env.");
    } else if (fresh && !ctx?.forceOdds) {
      notes.push(`Cotes conservées (dernière récupération il y a moins de ${cfg.oddsRefreshMinutes} min).`);
    } else {
      oddsFetched = true;
      let matched = 0;
      let unmatched = 0;
      let remaining: string | null = null;
      for (const code of cfg.competitions) {
        if (!SPORT_KEYS[code]) continue;
        const candidates: Candidate[] = [...matches.values()]
          .filter((m) => compOfMatch.get(m.ref) === code && m.status === "SCHEDULED")
          .map((m) => {
            const raw = fdTeamsOfMatch.get(m.ref)!;
            return { key: m.ref, kickoff: m.kickoff, home: [raw.homeTeam.name, raw.homeTeam.shortName], away: [raw.awayTeam.name, raw.awayTeam.shortName] };
          });
        if (!candidates.length) continue;
        try {
          const part = await fetchOddsPart(cfg, code, candidates);
          for (const [k, q] of part.odds) odds.set(k, q);
          matched += part.matched;
          unmatched += part.unmatched;
          remaining = part.remaining ?? remaining;
        } catch (e) {
          notes.push(`Cotes ${code} indisponibles : ${e instanceof Error ? e.message : e}`);
        }
      }
      notes.push(`Cotes : ${matched} match(s) appariés${unmatched ? `, ${unmatched} événement(s) non appariés` : ""}${remaining ? ` · crédits The Odds API restants : ${remaining}` : ""}.`);
    }

    return {
      competitions: [...competitions.values()],
      teams: [...teams.values()],
      // cotes : remplacées pour les matchs à venir quand elles ont été récupérées ; sinon conservées (null)
      matches: [...matches.values()].map((m) => ({ ...m, odds: oddsFetched && m.status === "SCHEDULED" ? odds.get(m.ref) ?? [] : null })),
      standings,
      notes,
    };
  },
};

/**
 * Instantané « direct » : uniquement les matchs du jour (une seule requête football-data),
 * sans classements ni cotes (les cotes stockées sont conservées).
 */
export const realLiveProvider: FootballDataProvider = {
  info: realProvider.info,
  async fetchSnapshot(): Promise<ProviderSnapshot> {
    const cfg = realConfig();
    if (!cfg.fdToken) throw new SourceError("Clé football-data.org manquante : renseignez FOOTBALL_DATA_TOKEN dans le fichier .env.");
    const { data } = await getJson<{ matches: FdMatch[] }>(`${FD_BASE}/matches?competitions=${cfg.competitions.join(",")}`, {
      headers: { "X-Auth-Token": cfg.fdToken },
      source: "football-data.org",
      retryAfterHeader: "x-requestcounter-reset",
    });
    const competitions = new Map<string, ProviderCompetition>();
    const teams = new Map<string, ProviderTeam>();
    const matches: ProviderMatch[] = [];
    for (const raw of data.matches ?? []) {
      const conv = fdMatch(raw);
      if (!conv) continue;
      competitions.set(conv.competition.ref, conv.competition);
      for (const t of conv.teams) teams.set(t.ref, t);
      matches.push({ ...conv.match, odds: null });
    }
    return { competitions: [...competitions.values()], teams: [...teams.values()], matches };
  },
};

/** Confrontations directes d'un match (football-data.org), toutes saisons et compétitions confondues. */
export async function fetchHead2Head(cfg: RealConfig, fdMatchId: number, limit = 10) {
  const { data } = await getJson<{ matches: FdMatch[] }>(`${FD_BASE}/matches/${fdMatchId}/head2head?limit=${limit}`, {
    headers: { "X-Auth-Token": cfg.fdToken! },
    ...FD_SOURCE,
    noWait: true,
  });
  return (data.matches ?? [])
    .filter((m) => m.status === "FINISHED" && m.score?.fullTime?.home != null && m.score?.fullTime?.away != null)
    .map((m) => ({
      kickoff: m.utcDate,
      homeRef: fdTeamRef(m.homeTeam.id!),
      awayRef: fdTeamRef(m.awayTeam.id!),
      homeName: m.homeTeam.shortName || m.homeTeam.name || "",
      awayName: m.awayTeam.shortName || m.awayTeam.name || "",
      homeScore: m.score.fullTime.home!,
      awayScore: m.score.fullTime.away!,
      competition: m.competition?.name ?? null,
    }));
}
export type H2hRow = Awaited<ReturnType<typeof fetchHead2Head>>[number];
