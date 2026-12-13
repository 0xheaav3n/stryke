import "server-only";
import type { FootballDataProvider, FetchContext } from "../types";
import type { ProviderCompetition, ProviderMatch, ProviderSnapshot, ProviderTeam } from "@/server/validation/provider";
import { FD_BASE, dateChunks, fdCompRef, fdMatch, fdTeam, fdTeamRef, type FdMatch, type FdStandings } from "./football-data";
import { ODDS_BASE, SPORT_KEYS, aggregateOdds, type OddsEvent } from "./odds-api";
import { matchEvent, type Candidate } from "./names";
import { SourceError, getJson } from "./http";

const env = (k: string) => process.env[k]?.trim() || undefined;

export function realConfig() {
  return {
    fdToken: env("FOOTBALL_DATA_TOKEN"),
    oddsKey: env("ODDS_API_KEY"),
    competitions: (env("FOOTBALL_COMPETITIONS") ?? "PL,FL1,PD,SA,BL1,CL,ELC,DED,PPL,BSA").split(",").map((c) => c.trim().toUpperCase()).filter(Boolean),
    oddsRegions: env("ODDS_REGIONS") ?? "eu",
    oddsRefreshMinutes: Number(env("ODDS_REFRESH_MINUTES") ?? 360),
    pastDays: Number(env("REAL_PAST_DAYS") ?? 28),
  };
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
    const headers = { "X-Auth-Token": cfg.fdToken };
    const notes: string[] = [];

    const competitions = new Map<string, ProviderCompetition>();
    const teams = new Map<string, ProviderTeam>();
    const matches = new Map<string, Omit<ProviderMatch, "odds">>();
    const compOfMatch = new Map<string, string>();
    const fdTeamsOfMatch = new Map<string, FdMatch>();

    // 1) Calendrier et résultats
    const from = new Date(Math.min(window.from.getTime(), now.getTime() - cfg.pastDays * 86400_000));
    for (const chunk of dateChunks(from, window.to)) {
      const url = `${FD_BASE}/matches?competitions=${cfg.competitions.join(",")}&dateFrom=${chunk.from}&dateTo=${chunk.to}`;
      const { data } = await getJson<{ matches: FdMatch[] }>(url, { headers, source: "football-data.org", retryAfterHeader: "x-requestcounter-reset" });
      for (const raw of data.matches ?? []) {
        const conv = fdMatch(raw);
        if (!conv) continue;
        competitions.set(conv.competition.ref, conv.competition);
        for (const t of conv.teams) teams.set(t.ref, t);
        matches.set(conv.match.ref, conv.match);
        compOfMatch.set(conv.match.ref, raw.competition.code);
        fdTeamsOfMatch.set(conv.match.ref, raw);
      }
    }

    // 2) Classements
    const standings: NonNullable<ProviderSnapshot["standings"]> = [];
    for (const code of cfg.competitions) {
      try {
        const { data } = await getJson<FdStandings>(`${FD_BASE}/competitions/${code}/standings`, { headers, source: "football-data.org", retryAfterHeader: "x-requestcounter-reset" });
        const country = data.area?.name ?? null;
        competitions.set(fdCompRef(code), competitions.get(fdCompRef(code)) ?? { ref: fdCompRef(code), name: data.competition.name, country });
        const seen = new Set<string>();
        for (const table of data.standings.filter((s) => s.type === "TOTAL")) {
          for (const row of table.table) {
            const t = fdTeam(row.team, country);
            if (!t || seen.has(t.ref)) continue;
            seen.add(t.ref);
            if (!teams.has(t.ref)) teams.set(t.ref, t);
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
        const sport = SPORT_KEYS[code];
        if (!sport) continue;
        const candidates: Candidate[] = [...matches.values()]
          .filter((m) => compOfMatch.get(m.ref) === code && m.status === "SCHEDULED")
          .map((m) => {
            const raw = fdTeamsOfMatch.get(m.ref)!;
            return { key: m.ref, kickoff: m.kickoff, home: [raw.homeTeam.name, raw.homeTeam.shortName], away: [raw.awayTeam.name, raw.awayTeam.shortName] };
          });
        if (!candidates.length) continue;
        try {
          const url = `${ODDS_BASE}/sports/${sport}/odds?apiKey=${encodeURIComponent(cfg.oddsKey)}&regions=${cfg.oddsRegions}&markets=h2h,totals&oddsFormat=decimal&dateFormat=iso`;
          const { data, headers: h } = await getJson<OddsEvent[]>(url, { source: "The Odds API" });
          remaining = h.get("x-requests-remaining") ?? remaining;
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
