import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { ProviderSnapshotSchema, type ProviderSnapshot } from "@/server/validation/provider";
import { defaultWindow, oddsStatements, writeSnapshot } from "../ingest";
import { runStatements } from "../bulk";
import { settleFromResults } from "../settle";
import { dateChunks, fdCompRef } from "./football-data";
import { SPORT_KEYS } from "./odds-api";
import type { Candidate } from "./names";
import { RateLimitError, SourceError } from "./http";
import { fetchAfDay, fetchEspnMonth, fetchEspnStandings, fetchMatchesChunk, fetchOddsPart, fetchScorersPart, fetchStandingsPart, realConfig } from "./provider";
import type { KnownTeam } from "./api-football";

/**
 * Synchronisation découpée en étapes courtes (une requête externe chacune), pilotée par le navigateur.
 * Nécessaire sur un hébergement sans serveur (Netlify) qui coupe chaque requête au bout de quelques secondes ;
 * utilisée aussi en local pour un comportement identique et une barre de progression.
 */

export type SyncStep =
  | { kind: "matches"; from: string; to: string }
  | { kind: "standings"; code: string }
  | { kind: "odds"; code: string }
  /** meilleurs buteurs de la saison (football-data.org) : alimentent les paris « buteur » du Lab */
  | { kind: "scorers"; code: string }
  /** API-Football : tous les matchs d'une date (Ligue 2, Europa League) ; seulement en mise à jour automatique */
  | { kind: "af-day"; date: string }
  /** ESPN : tous les matchs d'un mois d'une compétition (Belgique, Ligue 2, coupes d'Europe) */
  | { kind: "espn-month"; code: string; month: string }
  /** ESPN : classement d'un championnat */
  | { kind: "espn-standings"; code: string };

export type StepResult =
  | { ok: true; matches: number; note?: string; /** requêtes API-Football restantes aujourd'hui */ afRemaining?: number | null; /** pause avant l'étape suivante (limite de débit) */ cooldown?: number; /** crédits The Odds API restants */ oddsRemaining?: number }
  | { ok: false; error: string; /** réessayer la même étape après ce délai */ retryAfter?: number };

const SRC = "real";

/** Liste des étapes d'une synchronisation complète. */
export async function planSync(db: PrismaClient, now = new Date()): Promise<{ steps: SyncStep[]; notes: string[] }> {
  const cfg = realConfig();
  if (!cfg.fdToken) throw new SourceError("Clé football-data.org manquante : renseignez FOOTBALL_DATA_TOKEN.");
  const window = defaultWindow(now);
  const from = new Date(Math.min(window.from.getTime(), now.getTime() - cfg.pastDays * 86400_000));
  const steps: SyncStep[] = dateChunks(from, window.to).map((c) => ({ kind: "matches", ...c }));
  for (const code of cfg.competitions) steps.push({ kind: "standings", code });
  for (const code of cfg.competitions) steps.push({ kind: "scorers", code });

  const notes: string[] = [];
  if (!cfg.oddsKey) {
    notes.push("Cotes non récupérées : ODDS_API_KEY absente.");
  } else {
    const last = await db.match.findFirst({ where: { source: SRC, oddsFetchedAt: { not: null } }, orderBy: { oddsFetchedAt: "desc" }, select: { oddsFetchedAt: true } });
    const fresh = last?.oddsFetchedAt && now.getTime() - last.oddsFetchedAt.getTime() < cfg.oddsRefreshMinutes * 60_000;
    if (fresh) notes.push(`Cotes conservées (dernière récupération il y a moins de ${cfg.oddsRefreshMinutes} min).`);
    else for (const code of cfg.competitions) if (SPORT_KEYS[code]) steps.push({ kind: "odds", code });
  }
  return { steps, notes };
}

/** Une étape valide uniquement si elle correspond à la configuration (entrée venant du navigateur). */
export function isValidStep(step: unknown): step is SyncStep {
  const cfg = realConfig();
  const s = step as Record<string, unknown> | null;
  if (!s || typeof s !== "object") return false;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (s.kind === "matches") return typeof s.from === "string" && typeof s.to === "string" && day.test(s.from) && day.test(s.to);
  if (s.kind === "standings" || s.kind === "odds" || s.kind === "scorers") return typeof s.code === "string" && cfg.competitions.includes(s.code);
  return false;
}

/** Pause conseillée quand football-data.org signale qu'il ne reste plus de requête dans la minute. */
function cooldownFrom(headers: Headers) {
  const left = Number(headers.get("x-requests-available-minute"));
  if (!Number.isFinite(left) || left > 0) return undefined;
  const reset = Number(headers.get("x-requestcounter-reset"));
  return Math.min(65, Math.max(1, Number.isFinite(reset) ? reset : 60));
}

function validated(snap: ProviderSnapshot) {
  const parsed = ProviderSnapshotSchema.safeParse(snap);
  if (!parsed.success) throw new SourceError(`Données du fournisseur invalides : ${parsed.error.issues.slice(0, 3).map((i) => i.message).join(" ; ")}`);
  return parsed.data;
}

/** Clubs suivis par football-data (championnats) : candidats au rattachement des équipes de coupe d'Europe. */
async function knownTeams(db: PrismaClient): Promise<KnownTeam[]> {
  const rows = await db.team.findMany({ where: { source: SRC, sourceRef: { startsWith: "fd-t-" } }, select: { sourceRef: true, name: true, shortName: true, country: true, aliases: true, crestUrl: true } });
  return rows.map((t) => ({ ref: t.sourceRef, name: t.name, shortName: t.shortName, country: t.country, aliases: t.aliases?.split("|") ?? [], crest: t.crestUrl }));
}

/** Classement ESPN d'un championnat, enregistré en base (sans clé : ESPN est public). */
export async function saveEspnStandings(db: PrismaClient, code: string, now = new Date()) {
  const part = await fetchEspnStandings(realConfig(), code);
  const snap = validated({ competitions: [part.competition], teams: part.teams, matches: [], standings: part.rows } as ProviderSnapshot);
  await writeSnapshot(db, snap, { source: SRC, isDemo: false, fetchedAt: now });
}

export async function runSyncStep(db: PrismaClient, step: SyncStep, now = new Date()): Promise<StepResult> {
  const cfg = realConfig();
  try {
    if (!cfg.fdToken) throw new SourceError("Clé football-data.org manquante : renseignez FOOTBALL_DATA_TOKEN.");

    if (step.kind === "matches") {
      const part = await fetchMatchesChunk(cfg, step, { noWait: true });
      const snap = validated({
        competitions: [...part.competitions.values()],
        teams: [...part.teams.values()],
        matches: [...part.matches.values()].map((m) => ({ ...m, odds: null })),
        standings: [],
      } as ProviderSnapshot);
      await writeSnapshot(db, snap, { source: SRC, isDemo: false, fetchedAt: now });
      return { ok: true, matches: snap.matches.length, cooldown: cooldownFrom(part.headers) };
    }

    if (step.kind === "espn-month") {
      const known = await knownTeams(db);
      const part = await fetchEspnMonth(cfg, step.code, step.month, known);
      const snap = validated({
        competitions: [...part.competitions.values()],
        teams: [...part.teams.values()],
        matches: [...part.matches.values()].map((m) => ({ ...m, odds: null })),
        standings: [],
      } as ProviderSnapshot);
      await writeSnapshot(db, snap, { source: SRC, isDemo: false, fetchedAt: now });
      return { ok: true, matches: snap.matches.length };
    }

    if (step.kind === "espn-standings") {
      await saveEspnStandings(db, step.code, now);
      return { ok: true, matches: 0 };
    }

    if (step.kind === "af-day") {
      if (!cfg.afKey) throw new SourceError("Clé API-Football manquante : renseignez API_FOOTBALL_KEY.");
      const known = await knownTeams(db);
      const part = await fetchAfDay(cfg, step.date, known);
      const snap = validated({
        competitions: [...part.competitions.values()],
        teams: [...part.teams.values()],
        matches: [...part.matches.values()].map((m) => ({ ...m, odds: null })),
        standings: [],
      } as ProviderSnapshot);
      await writeSnapshot(db, snap, { source: SRC, isDemo: false, fetchedAt: now });
      return { ok: true, matches: snap.matches.length, afRemaining: part.remaining };
    }

    if (step.kind === "scorers") {
      try {
        const part = await fetchScorersPart(cfg, step.code, { noWait: true });
        const value = JSON.stringify({ at: now.toISOString(), rows: part.rows });
        await db.appState.upsert({ where: { key: `scorers:${step.code}` }, create: { key: `scorers:${step.code}`, value }, update: { value } });
        return { ok: true, matches: 0, cooldown: cooldownFrom(part.headers) };
      } catch (e) {
        if (e instanceof RateLimitError) throw e;
        const error = e instanceof Error ? e.message : String(e);
        const value = JSON.stringify({ at: now.toISOString(), rows: [], error });
        await db.appState.upsert({ where: { key: `scorers:${step.code}` }, create: { key: `scorers:${step.code}`, value }, update: { value } });
        return { ok: true, matches: 0, note: `Buteurs ${step.code} indisponibles : ${error}` };
      }
    }

    if (step.kind === "standings") {
      try {
        const part = await fetchStandingsPart(cfg, step.code, { noWait: true });
        const snap = validated({ competitions: [part.competition], teams: [...part.teams.values()], matches: [], standings: part.standings } as ProviderSnapshot);
        await writeSnapshot(db, snap, { source: SRC, isDemo: false, fetchedAt: now });
        return { ok: true, matches: 0, cooldown: cooldownFrom(part.headers) };
      } catch (e) {
        if (e instanceof RateLimitError) throw e;
        // un classement manquant (coupe, compétition hors offre) n'arrête pas la synchronisation
        return { ok: true, matches: 0, note: `Classement ${step.code} indisponible : ${e instanceof Error ? e.message : e}` };
      }
    }

    // Cotes : appariées aux matchs à venir déjà en base pour cette compétition
    const upcoming = await db.match.findMany({
      where: { source: SRC, competitionId: `${SRC}:${fdCompRef(step.code)}`, status: "SCHEDULED", kickoff: { gte: new Date(now.getTime() - 3 * 3600_000) } },
      select: { id: true, sourceRef: true, kickoff: true, homeTeam: { select: { name: true, aliases: true } }, awayTeam: { select: { name: true, aliases: true } } },
    });
    if (!upcoming.length) return { ok: true, matches: 0 };
    const names = (t: { name: string; aliases: string | null }) => [t.name, ...(t.aliases?.split("|") ?? [])];
    const candidates: Candidate[] = upcoming.map((m) => ({ key: m.sourceRef, kickoff: m.kickoff, home: names(m.homeTeam), away: names(m.awayTeam) }));
    try {
      const part = await fetchOddsPart(cfg, step.code, candidates, { noWait: true });
      // cotes en cours de match ignorées : la dernière cote d'avant-match sert de cote de clôture (suivi du Lab)
      await runStatements(db, oddsStatements(upcoming.filter((m) => m.kickoff > now).map((m) => ({ matchId: m.id, odds: part.odds.get(m.sourceRef) ?? [] })), { isDemo: false, fetchedAt: now }));
      const left = Number(part.remaining);
      return {
        ok: true,
        matches: part.matched,
        oddsRemaining: part.remaining !== null && Number.isFinite(left) ? left : undefined,
        note: `Cotes ${step.code} : ${part.matched} match(s) appariés${part.unmatched ? `, ${part.unmatched} non appariés` : ""}${part.remaining ? ` · crédits restants : ${part.remaining}` : ""}.`,
      };
    } catch (e) {
      if (e instanceof RateLimitError) throw e;
      return { ok: true, matches: 0, note: `Cotes ${step.code} indisponibles : ${e instanceof Error ? e.message : e}` };
    }
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, error: e.message, retryAfter: e.waitSeconds };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Fin de synchronisation : règlement des sélections à partir des scores finaux réels. */
export async function finishSync(db: PrismaClient) {
  return settleFromResults(db);
}
