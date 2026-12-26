import "server-only";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "./registry";
import { planSync, runSyncStep, finishSync, type SyncStep } from "./real/steps";
import { fetchExtendedOdds, fetchOddsEvents, followedCodes, realConfig } from "./real/provider";
import { matchEvent } from "./real/names";
import { oddsStatements } from "./ingest";
import { runStatements } from "./bulk";
import { SPORT_KEYS } from "./real/odds-api";
import { fdCompRef } from "./real/football-data";
import { BANKROLL_TAG, LAB_TAG, invalidateFootball, invalidateNews, invalidateTag } from "@/server/cache";
import { isServerless } from "@/server/runtime";
import { espnLiveTick } from "./live-espn";
import { flashscoreEnabled } from "./flashscore/client";
import { recordClosingOdds } from "./settle";
import { flashscoreStatsStep } from "./flashscore/enrich";
import { espnDetailsStep } from "./espn-details";
import { CRESTS_VERSION, applyLocalCrests } from "./crests";
import { photoBackfillStep } from "@/server/services/player-photos";

/**
 * Mise à jour automatique des données, sans action de l'utilisateur.
 * Chaque appel (« tick ») fait au plus ce qui tient dans un petit budget de temps, une requête externe à la fois :
 *  1. matchs du jour (scores en direct) : toutes les minutes s'il y a un match en cours ou proche, sinon toutes les 15 min ;
 *  2. calendrier, résultats et classements : parcours complet toutes les CALENDAR_REFRESH_HOURS heures (6 h), étape par étape ;
 *  2 bis. Ligue 2 et Europa League (API-Football, 100 requêtes/jour, seulement hier/aujourd'hui/demain) :
 *     aujourd'hui toutes les 5 min autour des matchs (3 h sinon), demain toutes les 6 h, hier toutes les 12 h ;
 *  3. cotes : par compétition ayant des matchs dans les 7 jours, toutes les 24 h (match dans les 3 jours) ou 72 h, tant qu'il reste des crédits.
 * Déclenché par une fonction planifiée Netlify et, en secours, par l'application ouverte.
 * L'état (horaires, étape en cours, verrou) est en base : partagé entre toutes les instances serverless.
 */

const CAL_HOURS = Number(process.env.CALENDAR_REFRESH_HOURS || 6);
const ODDS_HOURS = Number(process.env.ODDS_AUTO_HOURS || 24);
const ODDS_MIN_CREDITS = Number(process.env.ODDS_MIN_CREDITS || 40);
const LIVE_HOT_MS = 60_000;
const CAL_VERSION = 5; // 3 : fenêtre de 14 jours et Championship ; 4 : meilleurs buteurs
const LIVE_CALM_MS = 15 * 60_000;

interface CalendarState {
  /** version du plan : un changement force un nouveau parcours complet (ex. correction des bornes de dates) */
  v?: number;
  steps: SyncStep[];
  idx: number;
  startedAt: string;
  completedAt: string | null;
  logId: number | null;
  matches: number;
}

interface AfState {
  /** jour UTC du compteur (le quota API-Football repart à 0 h UTC) */
  day: string;
  used: number;
  remaining: number | null;
  /** dernière récupération par date demandée */
  at: Record<string, string>;
  coolUntil: string | null;
}

interface RefreshState {
  liveAt: string | null;
  fdCoolUntil: string | null;
  calendar: CalendarState | null;
  oddsAt: Record<string, string>;
  oddsRemaining: number | null;
  lastError: string | null;
  newsInitAt?: string | null;
  newsReassessAt?: string | null;
  af?: AfState;
  /** dernière récupération des marchés étendus, par match */
  extAt?: Record<string, string>;
  /** rattrapage de la saison : plus ancienne date déjà récupérée (les matchs terminés ne changent plus) */
  historyFrom?: string | null;
  /** compétitions couvertes par ce rattrapage : un ajout (ex. Pays-Bas) le relance */
  historyComps?: string;
  /** version de la liste des logos déjà appliquée aux clubs en base */
  crestsV?: string;
  /** ESPN : dernière récupération par clé (« BE1|2026-12 », « table|BE1 ») et mois passés déjà rattrapés */
  es?: { at: Record<string, string>; hist: string[] };
  /** direct ESPN (score, statut, buteurs) : dernier passage, et dernier passage réussi */
  espnLiveAt?: string | null;
  espnLiveOkAt?: string | null;
  /** Flashscore (statistiques et xG) : rien à faire ou erreur → pause jusqu'à cette date */
  fsPauseUntil?: string | null;
  /** fiches détaillées ESPN (stats joueurs) : pause après une erreur ou quand tout est à jour */
  edPauseUntil?: string | null;
  edError?: string | null;
  /** cote de clôture relevée (match → date), pour les matchs conseillés par le Lab */
  closingAt?: Record<string, string>;
  fsError?: string | null;
}

/** Flashscore : pause après une erreur, ou quand aucun match n'attend de statistiques. */
const FS_ERROR_PAUSE_MS = 10 * 60_000;
const FS_IDLE_PAUSE_MS = 2 * 60_000;
const ED_ERROR_PAUSE_MS = 15 * 60_000;
const ED_IDLE_PAUSE_MS = 20 * 60_000;

/** Direct ESPN : un passage toutes les 30 s tant qu'un match est en cours ou proche. */
const ESPN_LIVE_MS = 30_000;

const ESPN_HOT_MS = 2 * 60_000;
const ESPN_MONTH_MS = 3 * 3600_000;
const ESPN_TABLE_MS = 6 * 3600_000;
const month = (d: Date) => d.toISOString().slice(0, 7);

/**
 * Prochaine requête ESPN : mois en cours d'une compétition dont un match est en direct ou imminent (toutes les 2 min),
 * sinon mois en cours / suivant (toutes les 3 h), classements (6 h), puis rattrapage des mois passés de la saison (une fois).
 */
async function nextEspnStep(st: RefreshState, now: Date): Promise<{ step: SyncStep; key: string; hot: boolean; hist?: string } | null> {
  const leagues = realConfig().espnLeagues;
  if (!leagues.length) return null;
  const es = (st.es ??= { at: {}, hist: [] });
  const cur = month(now);
  const hotComps = await db.match.groupBy({
    by: ["competitionId"],
    where: {
      source: "real",
      competitionId: { in: leagues.map((l) => `real:${fdCompRef(l.code)}`) },
      OR: [{ status: "LIVE" }, { status: "SCHEDULED", kickoff: { gte: new Date(now.getTime() - 3 * 3600_000), lte: new Date(now.getTime() + 15 * 60_000) } }],
    },
  });
  for (const l of leagues) {
    const key = `${l.code}|${cur}`;
    if (hotComps.some((h) => h.competitionId === `real:${fdCompRef(l.code)}`) && age(es.at[key], now) > ESPN_HOT_MS) return { step: { kind: "espn-month", code: l.code, month: cur }, key, hot: true };
  }
  const months = [cur, ...(now.getUTCDate() >= 20 ? [month(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)))] : [])];
  for (const l of leagues)
    for (const m of months) {
      const key = `${l.code}|${m}`;
      if (age(es.at[key], now) > ESPN_MONTH_MS) return { step: { kind: "espn-month", code: l.code, month: m }, key, hot: false };
    }
  for (const l of leagues.filter((x) => x.table)) {
    const key = `table|${l.code}`;
    if (age(es.at[key], now) > ESPN_TABLE_MS) return { step: { kind: "espn-standings", code: l.code }, key, hot: false };
  }
  // mois passés de la saison, du plus récent au plus ancien
  for (let d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)); d >= seasonStart(now); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)))
    for (const l of leagues) {
      const key = `${l.code}|${month(d)}`;
      if (!es.hist.includes(key)) return { step: { kind: "espn-month", code: l.code, month: month(d) }, key, hot: false, hist: key };
    }
  return null;
}

/** Début de la saison en cours (1er août), pour le rattrapage de l'historique. */
export function seasonStart(now: Date) {
  const y = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return new Date(Date.UTC(y, 7, 1));
}

/**
 * Prochain bloc de 10 jours à rattraper, en remontant du début de la fenêtre du calendrier jusqu'au début de saison :
 * donne les séries « 7 derniers matchs à domicile / à l'extérieur » du Lab. Une seule fois : ~10 requêtes par saison.
 */
function nextHistoryChunk(st: RefreshState, now: Date): { from: string; to: string } | null {
  const { pastDays, competitions } = realConfig();
  const comps = [...competitions].sort().join(",");
  if (st.historyComps !== comps) {
    st.historyComps = comps;
    st.historyFrom = null;
  }
  const top = st.historyFrom ? new Date(st.historyFrom) : new Date(now.getTime() - pastDays * 86400_000);
  const start = seasonStart(now);
  if (top <= start) return null;
  const from = new Date(Math.max(start.getTime(), top.getTime() - 10 * 86400_000));
  const to = new Date(top.getTime() - 86400_000);
  return to < from ? null : { from: day(from), to: day(to) };
}

const AF_DAILY_MAX = Number(process.env.API_FOOTBALL_DAILY_MAX || 90);
const AF_HOT_MS = 5 * 60_000;

/**
 * Prochaine date à demander à API-Football, ou null. `hot` : un match suivi via API-Football est en cours ou imminent.
 * Le compteur du jour garde une marge sous les 100 requêtes ; à court de requêtes, le direct ralentit (15 min).
 */
async function nextAfDay(st: RefreshState, now: Date): Promise<{ date: string; hot: boolean } | null> {
  const cfg = realConfig();
  if (!cfg.afKey || !cfg.afLeagues.length) return null;
  const today = day(now);
  if (!st.af || st.af.day !== today) st.af = { day: today, used: 0, remaining: null, at: st.af?.at ?? {}, coolUntil: null };
  const af = st.af;
  if (age(af.coolUntil, now) < 0) return null;
  const left = Math.min(AF_DAILY_MAX - af.used, af.remaining ?? Infinity);
  if (left <= 3) return null;
  const refs = cfg.afLeagues.map((l) => fdCompRef(l.code));
  const hot =
    (await db.match.count({
      where: {
        source: "real",
        competition: { sourceRef: { in: refs } },
        OR: [{ status: "LIVE" }, { status: "SCHEDULED", kickoff: { gte: new Date(now.getTime() - 3 * 3600_000), lte: new Date(now.getTime() + 15 * 60_000) } }],
      },
    })) > 0;
  const yesterday = day(new Date(now.getTime() - 86400_000));
  const tomorrow = day(new Date(now.getTime() + 86400_000));
  if (hot && age(af.at[today], now) > (left > 30 ? AF_HOT_MS : 3 * AF_HOT_MS)) return { date: today, hot };
  if (age(af.at[today], now) > 3 * 3600_000) return { date: today, hot };
  if (age(af.at[tomorrow], now) > 6 * 3600_000) return { date: tomorrow, hot };
  if (age(af.at[yesterday], now) > 12 * 3600_000) return { date: yesterday, hot };
  return null;
}

const KEY = "auto-refresh";
const LOCK = "auto-refresh.lock";

async function getJson<T>(key: string): Promise<T | null> {
  const row = await db.appState.findUnique({ where: { key } });
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

async function setJson(key: string, value: unknown) {
  const v = JSON.stringify(value);
  await db.appState.upsert({ where: { key }, create: { key, value: v }, update: { value: v } });
}

/** Verrou en base : un seul tick à la fois, toutes instances confondues. */
async function acquire(ms: number) {
  const now = new Date();
  await db.appState.upsert({ where: { key: LOCK }, create: { key: LOCK, value: new Date(0).toISOString() }, update: {} });
  const got = await db.appState.updateMany({ where: { key: LOCK, value: { lt: now.toISOString() } }, data: { value: new Date(now.getTime() + ms).toISOString() } });
  return got.count > 0;
}
const release = () => db.appState.updateMany({ where: { key: LOCK }, data: { value: new Date(0).toISOString() } });

const day = (d: Date) => d.toISOString().slice(0, 10);
const age = (iso: string | null | undefined, now: Date) => (iso ? now.getTime() - new Date(iso).getTime() : Infinity);

/** Un match est en cours, ou commence / vient de commencer dans l'heure : rafraîchissement « chaud ». */
async function liveIsHot(now: Date) {
  const n = await db.match.count({
    where: {
      source: ACTIVE_PROVIDER_ID,
      // compétitions football-data seulement : Ligue 2 et Europa League ont leur propre direct (API-Football)
      competition: { sourceRef: { in: realConfig().competitions.map(fdCompRef) } },
      OR: [{ status: "LIVE" }, { status: "SCHEDULED", kickoff: { gte: new Date(now.getTime() - 3 * 3600_000), lte: new Date(now.getTime() + 15 * 60_000) } }],
    },
  });
  return n > 0;
}

export interface TickResult {
  ran: string[];
  changed: boolean;
  busy?: boolean;
  error?: string | null;
}

export async function refreshTick(budgetMs = 18_000): Promise<TickResult> {
  if (ACTIVE_PROVIDER_ID !== "real" || !realConfig().fdToken) return { ran: [], changed: false };
  const started = Date.now();
  if (!(await acquire(budgetMs + 15_000))) return { ran: [], changed: false, busy: true };
  const ran: string[] = [];
  let changed = false;
  let newsChanged = false;
  const st: RefreshState = { liveAt: null, fdCoolUntil: null, calendar: null, oddsAt: {}, oddsRemaining: null, lastError: null, ...(await getJson<RefreshState>(KEY)) };
  const cfg = realConfig();
  try {
    // logos à jour (football-logos.cc) sur les clubs déjà en base : une fois par version de la liste, sans requête externe
    if (st.crestsV !== CRESTS_VERSION) {
      const n = await applyLocalCrests(db).catch(() => -1);
      if (n >= 0) {
        st.crestsV = CRESTS_VERSION;
        ran.push(`logos:${n}`);
        if (n > 0) changed = true;
      }
    }
    // photos des joueurs (TheSportsDB) : quelques-unes à chaque passage, les joueurs les plus utilisés d'abord
    if (ACTIVE_PROVIDER_ID === "real") {
      const n = await photoBackfillStep().catch(() => -1);
      if (n > 0) ran.push(`photos:${n}`);
    }
    // chaque étape coûte une requête externe (≤ 8 s) : on n'en lance pas une de plus si le budget est presque épuisé
    while (Date.now() - started < budgetMs - 9_000) {
      const now = new Date();
      // 0. direct (ESPN) : score, statut et buteurs des matchs en cours, avant tout le reste
      if (age(st.espnLiveAt, now) > ESPN_LIVE_MS) {
        st.espnLiveAt = now.toISOString();
        const r = await espnLiveTick(now).catch((e) => ({ ran: true, changed: false, finished: 0, error: e instanceof Error ? e.message : String(e) }));
        if (r.ran) {
          ran.push(`espn-live${r.finished ? `:${r.finished} terminé(s)` : ""}`);
          if (r.changed) changed = true;
          if (r.error) st.lastError = r.error;
          else st.espnLiveOkAt = now.toISOString();
          await setJson(KEY, st);
          continue;
        }
      }
      const fdReady = age(st.fdCoolUntil, now) >= 0;
      let step: SyncStep | null = null;
      let label = "";
      const af = await nextAfDay(st, now);
      const espn = await nextEspnStep(st, now);

      const closing = cfg.oddsKey && (st.oddsRemaining === null || st.oddsRemaining > ODDS_MIN_CREDITS) ? await closingCompetition(st, now) : null;
      const urgent = cfg.oddsKey && (st.oddsRemaining === null || st.oddsRemaining > ODDS_MIN_CREDITS) ? await urgentOddsCompetition(st, now) : null;
      if (fdReady && age(st.liveAt, now) > ((await liveIsHot(now)) ? LIVE_HOT_MS : LIVE_CALM_MS)) {
        step = { kind: "matches", from: day(new Date(now.getTime() - 86400_000)), to: day(now) };
        label = "live";
      } else if (closing) {
        // cote de clôture des matchs conseillés par le Lab, dans l'heure avant le coup d'envoi (mesure de la CLV)
        step = { kind: "odds", code: closing.code };
        label = "closing";
      } else if (espn?.hot) {
        step = espn.step;
        label = "espn";
      } else if (urgent) {
        // un match des 36 prochaines heures sans cote passe avant le calendrier (sinon il attend la fin des 20 étapes)
        step = { kind: "odds", code: urgent };
        label = "odds";
      } else if (af?.hot) {
        step = { kind: "af-day", date: af.date };
        label = "af";
      } else if (fdReady) {
        if (!st.calendar || st.calendar.v !== CAL_VERSION || (st.calendar.completedAt && age(st.calendar.completedAt, now) > CAL_HOURS * 3600_000)) {
          const plan = await planSync(db, now);
          const steps = plan.steps.filter((s) => s.kind !== "odds");
          const log = await db.syncLog.create({ data: { source: "real", startedAt: now, message: "Mise à jour automatique" } });
          st.calendar = { v: CAL_VERSION, steps, idx: 0, startedAt: now.toISOString(), completedAt: null, logId: log.id, matches: 0 };
        }
        if (st.calendar && !st.calendar.completedAt && st.calendar.idx < st.calendar.steps.length) {
          step = st.calendar.steps[st.calendar.idx]!;
          label = "calendar";
        } else {
          const h = nextHistoryChunk(st, now);
          if (h) {
            step = { kind: "matches", ...h };
            label = "history";
          }
        }
      }
      if (!step && espn) {
        step = espn.step;
        label = "espn";
      }
      if (!step && af) {
        step = { kind: "af-day", date: af.date };
        label = "af";
      }
      if (!step && cfg.oddsKey && (st.oddsRemaining === null || st.oddsRemaining > ODDS_MIN_CREDITS)) {
        const code = await nextOddsCompetition(st, now);
        if (code) {
          step = { kind: "odds", code };
          label = "odds";
        }
      }
      if (!step && age(st.edPauseUntil, now) >= 0) {
        // 3 bis. fiches détaillées des matchs terminés (ESPN, sans clé) : stats des joueurs, séries, face-à-face
        const ed = await espnDetailsStep(now).catch((e) => ({ did: "erreur", changed: false, error: e instanceof Error ? e.message : String(e) }));
        if (ed) {
          ran.push(`espn-fiche:${ed.did}`);
          if (ed.changed) changed = true;
          st.edError = ed.error ?? null;
          if (ed.error) st.edPauseUntil = new Date(now.getTime() + ED_ERROR_PAUSE_MS).toISOString();
          await setJson(KEY, st);
          continue;
        }
        st.edPauseUntil = new Date(now.getTime() + ED_IDLE_PAUSE_MS).toISOString();
      }
      if (!step && flashscoreEnabled() && age(st.fsPauseUntil, now) >= 0) {
        // 3 bis. statistiques et xG des matchs en cours et récents (Flashscore, sans clé, une requête par étape)
        const fs = await flashscoreStatsStep(now).catch((e) => ({ did: "erreur", changed: false, error: e instanceof Error ? e.message : String(e) }));
        if (fs) {
          ran.push(`flashscore:${fs.did}`);
          if (fs.changed) changed = true;
          st.fsError = fs.error ?? null;
          if (fs.error) st.fsPauseUntil = new Date(now.getTime() + FS_ERROR_PAUSE_MS).toISOString();
          await setJson(KEY, st);
          continue;
        }
        st.fsPauseUntil = new Date(now.getTime() + FS_IDLE_PAUSE_MS).toISOString();
      }
      if (!step) {
        // 4. actualités (flux publics) : une source due par étape, puis classement des nouveaux articles
        const news = await newsStep(st, started + budgetMs - 4_000);
        if (!news) break;
        ran.push(`news:${news}`);
        if (news !== "idle") {
          changed = true;
          newsChanged = true;
        }
        await setJson(KEY, st);
        continue;
      }

      const r = await runSyncStep(db, step, now);
      ran.push(`${label}:${step.kind}${"code" in step ? `:${step.code}` : "date" in step ? `:${step.date}` : ""}`);
      if (label === "espn") {
        // ESPN : compteur à part ; un échec est réessayé au prochain passage (pas avant 3 h hors direct)
        st.es!.at[espn!.key] = now.toISOString();
        if (r.ok) {
          changed = true;
          if (espn!.hist) st.es!.hist.push(espn!.hist);
          if (espn!.hot) await finishSync(db); // règle les sélections des matchs terminés
        } else st.lastError = r.error;
        await setJson(KEY, st);
        continue;
      }
      if (label === "closing") {
        const c = closing!;
        st.closingAt = st.closingAt ?? {};
        for (const id of c.matchIds) st.closingAt[id] = now.toISOString();
        for (const k of Object.keys(st.closingAt)) if (age(st.closingAt[k], now) > 2 * 86400_000) delete st.closingAt[k];
        if (r.ok) {
          st.oddsAt[c.code] = now.toISOString();
          if (r.oddsRemaining !== undefined) st.oddsRemaining = r.oddsRemaining;
          const n = await recordClosingOdds(db, c.matchIds).catch(() => 0);
          ran[ran.length - 1] += `:${n} cote(s) de clôture`;
          changed = true;
        } else st.lastError = r.error; // un seul essai par match : pas de relevé tardif présenté comme cote de clôture
        await setJson(KEY, st);
        continue;
      }
      if (label === "af") {
        // API-Football : compteur et pauses à part (n'affecte pas football-data.org)
        const a = st.af!;
        a.used++;
        a.at[(step as { date: string }).date] = now.toISOString();
        for (const k of Object.keys(a.at)) if (age(a.at[k], now) > 3 * 86400_000) delete a.at[k];
        if (r.ok) {
          if (r.afRemaining != null) a.remaining = r.afRemaining;
          changed = true;
          if ((step as { date: string }).date === day(now)) await finishSync(db); // règle les sélections des matchs terminés
        } else {
          st.lastError = r.error;
          if (r.retryAfter) a.coolUntil = new Date(Date.now() + r.retryAfter * 1000).toISOString();
          else a.used = AF_DAILY_MAX; // quota du jour atteint, compte suspendu, offre insuffisante : plus d'essai aujourd'hui
        }
        await setJson(KEY, st);
        continue;
      }
      if (!r.ok) {
        st.lastError = r.error;
        if (r.retryAfter) {
          st.fdCoolUntil = new Date(Date.now() + r.retryAfter * 1000).toISOString();
          continue;
        }
        // erreur durable (réseau, source) : on réessaiera au prochain tick, sans bloquer les autres tâches
        if (label === "live") st.liveAt = now.toISOString();
        else if (label === "history") st.historyFrom = (step as { from: string }).from; // bloc indisponible : on passe au suivant
        else if (label === "calendar") st.calendar!.idx++;
        else if (label === "odds") st.oddsAt[(step as { code: string }).code] = now.toISOString();
        continue;
      }
      st.lastError = null;
      changed = true;
      if (r.cooldown) st.fdCoolUntil = new Date(Date.now() + r.cooldown * 1000).toISOString();
      if (label === "live") {
        st.liveAt = now.toISOString();
        await finishSync(db); // règle les sélections des matchs terminés
      } else if (label === "history") {
        st.historyFrom = (step as { from: string }).from;
      } else if (label === "calendar") {
        const cal = st.calendar!;
        cal.idx++;
        cal.matches += r.matches;
        if (cal.idx >= cal.steps.length) {
          cal.completedAt = new Date().toISOString();
          const settled = await finishSync(db);
          if (cal.logId)
            await db.syncLog.updateMany({
              where: { id: cal.logId },
              data: { finishedAt: new Date(), ok: true, matches: cal.matches, message: `Mise à jour automatique${settled ? ` · ${settled} sélection(s) réglée(s)` : ""}` },
            });
        }
      } else {
        st.oddsAt[(step as { code: string }).code] = now.toISOString();
        if (r.oddsRemaining !== undefined) st.oddsRemaining = r.oddsRemaining;
      }
      await setJson(KEY, st);
    }
    // « L'essentiel » : points courts réécrits à partir des derniers articles (au plus toutes les 2 h,
    // modèle léger, quelques secondes) — hors de la boucle pour ne jamais manquer de budget
    if (isServerless() && process.env.NEWS_SCHEDULER !== "off") {
      const { refreshDigest } = await import("@/server/news/digest");
      if (await refreshDigest().catch(() => false)) {
        ran.push("news:digest");
        newsChanged = true;
      }
    }
  } finally {
    await setJson(KEY, st).catch(() => {});
    await release().catch(() => {});
  }
  if (changed) {
    invalidateFootball();
    invalidateTag(BANKROLL_TAG); // sélections réglées à partir des scores finaux
    invalidateTag(LAB_TAG); // suivi des options du Lab
  }
  if (newsChanged) invalidateNews();
  // pronos du Lab enregistrés une fois le billet dévoilé, pour son bilan
  await import("@/server/services/lab-picks").then((m) => m.recordLabPicks()).catch((e) => console.warn("[lab] pronos :", e instanceof Error ? e.message : e));
  // notifications (buts, coups d'envoi, paris réglés) : seulement si des appareils sont abonnés
  const sent = await import("@/server/services/push").then((m) => m.pushTick()).catch((e) => (console.warn("[push]", e instanceof Error ? e.message : e), 0));
  if (sent) ran.push(`push:${sent}`);
  return { ran, changed, error: st.lastError };
}

/**
 * Étape « actualités » : prépare les sources (une fois par jour), collecte la source la plus en retard,
 * classe les articles pas encore traités tant que le budget le permet, puis réévalue les niveaux de confirmation.
 * Renvoie null s'il n'y a rien à faire.
 */
async function newsStep(st: RefreshState, deadline: number): Promise<string | null> {
  // en local, l'ordonnanceur des actualités tourne déjà en continu (instrumentation)
  if (process.env.NEWS_SCHEDULER === "off" || !isServerless()) return null;
  const now = new Date();
  const { ensureCategories, syncSourceConfig, loadTeamNames, processArticle, reassess, detectImpacts } = await loadNews();
  if (age(st.newsInitAt, now) > 24 * 3600_000) {
    await ensureCategories();
    await syncSourceConfig();
    st.newsInitAt = now.toISOString();
    return "init";
  }
  const pending = await db.newsArticle.findMany({ where: { classifiedBy: null }, select: { id: true }, orderBy: { fetchedAt: "asc" }, take: 40 });
  if (pending.length) {
    const teams = await loadTeamNames();
    const done: string[] = [];
    for (const a of pending) {
      if (Date.now() > deadline - 2_000) break;
      await processArticle(a.id, teams);
      done.push(a.id);
    }
    if (done.length) await detectImpacts(done).catch(() => 0);
    st.newsReassessAt = null; // à réévaluer une fois tout classé
    return `classés ${done.length}`;
  }
  if (!st.newsReassessAt) {
    if (Date.now() > deadline - 8_000) return null;
    await reassess(now);
    st.newsReassessAt = now.toISOString();
    return "reassess";
  }

  const due = await db.newsSource.findFirst({
    where: { enabled: true, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
    orderBy: { nextAttemptAt: "asc" },
    select: { id: true },
  });
  if (!due || Date.now() > deadline - 9_000) return null;
  const { collectSource } = await import("@/server/news/collect");
  const r = await collectSource(due.id, now);
  return r.inserted.length ? `+${r.inserted.length}` : "idle";
}

const loadNews = () => import("@/server/news/process").then(async (m) => ({ ...m, syncSourceConfig: (await import("@/server/news/collect")).syncSourceConfig }));

/** Compétition dont les cotes sont les plus anciennes, parmi celles qui ont des matchs dans les 3 prochains jours. */
/** Fenêtre de relevé de la cote de clôture : dans l'heure avant le coup d'envoi. */
const CLOSING_WINDOW_MS = 60 * 60_000;

/**
 * Compétition dont un match conseillé par le Lab (sélection en attente, sans cote de clôture) commence dans l'heure
 * et n'a pas encore eu son relevé. Une requête The Odds API (≈ 2 crédits) couvre tous les matchs de la compétition.
 */
async function closingCompetition(st: RefreshState, now: Date): Promise<{ code: string; matchIds: string[] } | null> {
  const legs = await db.suggestionLeg.findMany({
    where: { result: null, closingOdds: null, matchId: { not: null }, suggestion: { risk: { not: null } } },
    select: { matchId: true },
  });
  const ids = [...new Set(legs.map((l) => l.matchId!))].filter((id) => !st.closingAt?.[id]);
  if (!ids.length) return null;
  const soon = await db.match.findMany({
    where: { id: { in: ids }, status: "SCHEDULED", kickoff: { gt: now, lte: new Date(now.getTime() + CLOSING_WINDOW_MS) } },
    select: { id: true, kickoff: true, competition: { select: { sourceRef: true } } },
    orderBy: { kickoff: "asc" },
  });
  const followed = followedCodes(realConfig());
  for (const m of soon) {
    const code = m.competition.sourceRef.replace(/^fd-c-/, "");
    if (!SPORT_KEYS[code] || !followed.includes(code)) continue;
    return { code, matchIds: soon.filter((x) => x.competition.sourceRef === m.competition.sourceRef).map((x) => x.id) };
  }
  return null;
}

async function nextOddsCompetition(st: RefreshState, now: Date) {
  // compétitions avec un match dans les 7 jours (période de l'analyse « 7 jours ») ; cotes rafraîchies toutes les 24 h
  // quand un match est dans les 3 jours, toutes les 72 h sinon, pour ménager les crédits The Odds API
  const soon = await db.match.groupBy({
    by: ["competitionId"],
    where: { source: "real", status: "SCHEDULED", kickoff: { gte: now, lte: new Date(now.getTime() + 7 * 86400_000) } },
    _min: { kickoff: true },
  });
  const first = new Map(soon.map((s) => [s.competitionId, s._min.kickoff]));
  const due = followedCodes()
    .filter((c) => SPORT_KEYS[c] && first.has(`real:${fdCompRef(c)}`))
    .filter((c) => {
      const next = first.get(`real:${fdCompRef(c)}`)!;
      const close = next && next.getTime() - now.getTime() <= 3 * 86400_000;
      return age(st.oddsAt[c], now) > (close ? ODDS_HOURS : ODDS_HOURS * 3) * 3600_000;
    })
    .sort((a, b) => (st.oddsAt[a] ?? "").localeCompare(st.oddsAt[b] ?? ""));
  return due[0] ?? null;
}

/**
 * Compétition dont un match des 36 prochaines heures n'a encore aucune cote, et dont les cotes datent de plus de 3 h :
 * les bookmakers ouvrent souvent les matchs 1 à 3 jours avant, il faut aller les chercher sans attendre le calendrier.
 */
async function urgentOddsCompetition(st: RefreshState, now: Date) {
  const bare = await db.match.groupBy({
    by: ["competitionId"],
    where: { source: "real", status: "SCHEDULED", kickoff: { gte: now, lte: new Date(now.getTime() + 36 * 3600_000) }, odds: { none: {} } },
  });
  const comps = new Set(bare.map((b) => b.competitionId));
  return (
    followedCodes()
      .filter((c) => SPORT_KEYS[c] && comps.has(`real:${fdCompRef(c)}`) && age(st.oddsAt[c], now) > URGENT_ODDS_MS)
      .sort((a, b) => (st.oddsAt[a] ?? "").localeCompare(st.oddsAt[b] ?? ""))[0] ?? null
  );
}
const URGENT_ODDS_MS = 3 * 3600_000;

/**
 * Page d'un match des 3 prochains jours sans cote : va chercher les cotes de sa compétition tout de suite
 * (au plus une fois par heure et par compétition, tant qu'il reste des crédits). Renvoie vrai si des cotes ont été écrites.
 */
export async function ensureMatchOdds(match: { competitionId: string; kickoff: Date; status: string; oddsCount: number }, now = new Date()) {
  const cfg = realConfig();
  if (ACTIVE_PROVIDER_ID !== "real" || !cfg.oddsKey || match.oddsCount > 0 || match.status !== "SCHEDULED") return false;
  if (match.kickoff <= now || match.kickoff.getTime() - now.getTime() > 3 * 86400_000) return false;
  const code = match.competitionId.replace(/^real:fd-c-/, "");
  if (!SPORT_KEYS[code] || !followedCodes(cfg).includes(code)) return false;
  const st = { oddsAt: {} as Record<string, string>, oddsRemaining: null as number | null, ...(await getJson<RefreshState>(KEY)) };
  if (age(st.oddsAt[code], now) < 3600_000 || (st.oddsRemaining !== null && st.oddsRemaining <= ODDS_MIN_CREDITS)) return false;
  const r = await runSyncStep(db, { kind: "odds", code }, now);
  const cur = await getJson<RefreshState>(KEY);
  if (cur) await setJson(KEY, { ...cur, oddsAt: { ...cur.oddsAt, [code]: now.toISOString() }, oddsRemaining: r.ok && r.oddsRemaining !== undefined ? r.oddsRemaining : cur.oddsRemaining });
  return r.ok && r.matches > 0;
}

/** Fraîcheur des données, pour l'affichage (« à jour il y a 2 min »). */
export async function dataFreshness() {
  const st = await getJson<RefreshState>(KEY);
  // âge honnête du direct : dernier passage réussi d'une source de scores (ESPN ou football-data.org)
  // ESPN fait foi pour le direct dès qu'il répond ; football-data.org seulement s'il est muet depuis 10 min
  const espnOk = st?.espnLiveOkAt && Date.now() - new Date(st.espnLiveOkAt).getTime() < 10 * 60_000;
  const live = espnOk ? st!.espnLiveOkAt! : ([st?.liveAt, st?.espnLiveOkAt].filter((x): x is string => !!x).sort().pop() ?? null);
  return { liveAt: live, calendarAt: st?.calendar?.completedAt ?? null, error: st?.lastError ?? null };
}

/** Âge maximal des cotes au lancement d'une analyse du Lab. */
const ANALYSIS_ODDS_MS = Number(process.env.ANALYSIS_ODDS_HOURS || 3) * 3600_000;

/**
 * Avant une analyse du Lab : rafraîchit les cotes des compétitions concernées si elles ont plus de 3 h,
 * tant qu'il reste des crédits The Odds API. Renvoie une note lisible (vide s'il n'y avait rien à faire).
 */
/** `force` : compétitions à rafraîchir même si leurs cotes sont récentes (ex. cotes Betclic manquantes). */
export async function refreshOddsForAnalysis(competitionRefs: string[], now = new Date(), force: string[] = []): Promise<string> {
  const cfg = realConfig();
  if (ACTIVE_PROVIDER_ID !== "real" || !cfg.oddsKey) return "";
  const codes = [...new Set(competitionRefs.map((r) => r.replace(/^fd-c-/, "")))].filter((c) => SPORT_KEYS[c] && followedCodes(cfg).includes(c));
  const st = { oddsAt: {} as Record<string, string>, oddsRemaining: null as number | null, ...(await getJson<RefreshState>(KEY)) };
  const updated: Record<string, string> = {};
  let remaining = st.oddsRemaining;
  let lowCredits = false;
  for (const code of codes) {
    if (age(st.oddsAt[code], now) < ANALYSIS_ODDS_MS && !force.some((f) => f.replace(/^fd-c-/, "") === code)) continue;
    if (remaining !== null && remaining <= ODDS_MIN_CREDITS) {
      lowCredits = true;
      break;
    }
    const r = await runSyncStep(db, { kind: "odds", code }, now);
    if (!r.ok) continue;
    updated[code] = now.toISOString();
    if (r.oddsRemaining !== undefined) remaining = r.oddsRemaining;
  }
  if (Object.keys(updated).length) {
    // on relit l'état pour ne modifier que les cotes (un tick a pu l'écrire entre-temps)
    const cur = await getJson<RefreshState>(KEY);
    if (cur) await setJson(KEY, { ...cur, oddsAt: { ...cur.oddsAt, ...updated }, oddsRemaining: remaining });
    invalidateFootball();
  }
  if (lowCredits) return "Cotes non rafraîchies : crédits The Odds API presque épuisés ce mois-ci.";
  return Object.keys(updated).length ? `Cotes rafraîchies juste avant l'analyse : ${Object.keys(updated).join(", ")}.` : "";
}

const EXT_MIN_CREDITS = Number(process.env.EXTENDED_MIN_CREDITS || 150);
const EXT_MS = 12 * 3600_000;
const EXT_COST = 3;

/**
 * Avant une analyse du Lab : cotes « buteur », « les deux équipes marquent » et « double chance » des matchs analysés
 * (une requête de 3 crédits par match, au plus toutes les 12 h, tant qu'il reste plus de 150 crédits).
 * Ces marchés ne sont publiés que par des bookmakers britanniques : cotes indicatives, à vérifier chez un opérateur français.
 */
export async function refreshExtendedForAnalysis(matchIds: string[], now = new Date()): Promise<string> {
  const cfg = realConfig();
  if (ACTIVE_PROVIDER_ID !== "real" || !cfg.oddsKey || !matchIds.length) return "";
  const st = { oddsRemaining: null as number | null, ...(await getJson<RefreshState>(KEY)) };
  const extAt = st.extAt ?? {};
  const rows = await db.match.findMany({
    where: { id: { in: matchIds }, status: "SCHEDULED", kickoff: { gt: now } },
    select: { id: true, kickoff: true, competition: { select: { sourceRef: true } }, homeTeam: { select: { name: true, aliases: true } }, awayTeam: { select: { name: true, aliases: true } } },
  });
  let due = rows.filter((m) => age(extAt[m.id], now) > EXT_MS && SPORT_KEYS[m.competition.sourceRef.replace(/^fd-c-/, "")]);
  if (!due.length) return "";
  let remaining = st.oddsRemaining;
  if (remaining !== null) due = due.slice(0, Math.max(0, Math.floor((remaining - EXT_MIN_CREDITS) / EXT_COST)));
  if (!due.length) return "Buteurs non récupérés : crédits de cotes réservés aux marchés principaux ce mois-ci.";
  const updated: Record<string, string> = {};
  let got = 0;
  const names = (t: { name: string; aliases: string | null }) => [t.name, ...(t.aliases?.split("|") ?? [])];
  for (const code of new Set(due.map((m) => m.competition.sourceRef.replace(/^fd-c-/, "")))) {
    const events = await fetchOddsEvents(cfg, code).catch(() => []);
    const cands = events.map((e) => ({ key: e.id, kickoff: new Date(e.commence_time), home: [e.home_team], away: [e.away_team] }));
    for (const m of due.filter((x) => x.competition.sourceRef === `fd-c-${code}`)) {
      let eventId: string | null = null;
      for (const h of names(m.homeTeam)) {
        for (const a of names(m.awayTeam)) {
          eventId ??= matchEvent({ home: h, away: a, kickoff: m.kickoff }, cands);
        }
      }
      if (!eventId) continue;
      try {
        const r = await fetchExtendedOdds(cfg, code, eventId);
        if (r.remaining !== null) remaining = r.remaining;
        updated[m.id] = now.toISOString();
        if (r.quotes.length) {
          await runStatements(db, oddsStatements([{ matchId: m.id, odds: r.quotes }], { isDemo: false, fetchedAt: now, extended: true }));
          got++;
        }
      } catch {
        // un match sans marchés étendus n'empêche pas l'analyse
      }
    }
  }
  if (Object.keys(updated).length) {
    const cur = await getJson<RefreshState>(KEY);
    if (cur) await setJson(KEY, { ...cur, extAt: { ...Object.fromEntries(Object.entries(cur.extAt ?? {}).filter(([, v]) => age(v, now) < 3 * 86400_000)), ...updated }, oddsRemaining: remaining });
  }
  return got ? `Buteurs, « les deux équipes marquent » et double chance récupérés pour ${got} match${got > 1 ? "s" : ""} (cotes de bookmakers britanniques, indicatives).` : "";
}
