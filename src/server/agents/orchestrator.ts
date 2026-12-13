import "server-only";
import { followedMatchWhere } from "@/server/services/scope";
import { db } from "@/server/db";
import { AGENTS, type AgentId } from "./definitions";
import { buildBrief, type BriefMatch, type RecentResult } from "./brief";
import {
  RISK_RANGES,
  checkProposal,
  comboKey,
  composeForTier,
  proposalEdge,
  riskOf,
  type CheckedLeg,
  type TableMatch,
} from "./proposals";
import {
  ShortTurnSchema,
  TicketSchema,
  shortTurnJsonSchema,
  ticketJsonSchema,
  type ChairOut,
  type Risk,
  type ShortTurn,
  type Stance,
  type Ticket,
  type Verdict,
} from "./types";
import {
  EngineError,
  EngineParseError,
  EngineRateLimitError,
} from "./engines/errors";
import { activeEngine, activeEngineStatus } from "./engines";
import { isServerless } from "@/server/runtime";
import { LAB_TAG, invalidateTag } from "@/server/cache";
import { legPick } from "@/features/bankroll/combo";
import type { z } from "zod";
import { attachNewsToDebate, markCited } from "@/server/news/agent-news";

/**
 * Débat ouvert entre les cinq agents, exécuté en tâche de fond et enregistré intervention par intervention.
 *  - Tour 1 : Data Scientist, Scout, Quant ouvrent ; le Chairman relance (il ne peut pas conclure au tour 1).
 *  - Tours suivants : le Contrarian objecte, les agents désignés par le Chairman répondent, le Chairman décide.
 *  - Le débat s'arrête quand le Chairman conclut. Seule borne : un garde-fou technique (DEBATE_SAFETY_MAX_ROUNDS)
 *    qui force un verdict INCONCLUSIVE, jamais OPPORTUNITY.
 * Chaque proposition est contrôlée contre les cotes réelles en base ; rien n'est enregistré dans la bankroll.
 */

export const DEBATE_SAFETY_MAX_ROUNDS = Number(
  process.env.DEBATE_SAFETY_MAX_ROUNDS ?? 30,
);
export const MAX_DEBATE_MATCHES = 6;
const TRANSCRIPT_WINDOW = 16;

const def = (id: AgentId) => AGENTS.find((a) => a.id === id)!;
const NAME: Record<string, string> = Object.fromEntries(
  AGENTS.map((a) => [a.id, a.name.toUpperCase()]),
);

/* ------------------------------------------------------------------ suivi des tâches */

const g = globalThis as unknown as { __farJobs?: Set<string> };
const jobs = (g.__farJobs ??= new Set<string>());
export const isDebateJobAlive = (id: string) => jobs.has(id);

/** La tâche d'un débat signale qu'elle est vivante toutes les 20 s ; au-delà de 2 min sans signal, elle est considérée arrêtée. */
const HEARTBEAT_MS = 20_000;
const STALE_MS = 2 * 60_000;

/**
 * Un débat « RUNNING » dont plus personne ne fait avancer les étapes est marqué interrompu.
 * En local : la tâche de fond a disparu (serveur redémarré). En ligne (serverless), les étapes sont avancées
 * par la page du débat : un débat abandonné n'est clos que lorsqu'un nouveau débat est demandé (`force`),
 * pour qu'on puisse le reprendre en rouvrant sa page.
 */
export async function reapOrphanDebates(force = false) {
  if (isServerless() && !force) return;
  const limit = new Date(Date.now() - STALE_MS);
  const stale = await db.debate.findMany({
    where: {
      status: "RUNNING",
      OR: [
        { heartbeatAt: { lt: limit } },
        { heartbeatAt: null, createdAt: { lt: limit } },
      ],
    },
    select: { id: true },
  });
  for (const d of stale) {
    if (!jobs.has(d.id))
      await failDebate(
        d.id,
        isServerless()
          ? "Débat interrompu : sa page a été fermée avant la conclusion."
          : "Débat interrompu (le serveur a été arrêté pendant le débat).",
        "ERROR",
      );
  }
}

/* ------------------------------------------------------------------ chargement des données */

async function recentResults(
  teamId: string,
  before: Date,
  source: string,
): Promise<RecentResult[]> {
  const rows = await db.match.findMany({
    where: {
      source,
      status: "FINISHED",
      kickoff: { lt: before },
      OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }],
    },
    include: { homeTeam: true, awayTeam: true },
    orderBy: { kickoff: "desc" },
    take: 5,
  });
  return rows.map((m) => {
    const home = m.homeTeamId === teamId;
    return {
      date: m.kickoff,
      opponent: home ? m.awayTeam.name : m.homeTeam.name,
      venue: home ? "dom." : "ext.",
      goalsFor: (home ? m.homeScore : m.awayScore) ?? 0,
      goalsAgainst: (home ? m.awayScore : m.homeScore) ?? 0,
    };
  });
}

async function loadTable(debateId: string, now: Date) {
  const links = await db.debateMatch.findMany({
    where: { debateId },
    orderBy: { ref: "asc" },
    include: {
      match: {
        include: {
          homeTeam: true,
          awayTeam: true,
          competition: true,
          odds: true,
        },
      },
    },
  });
  const table: TableMatch[] = [];
  const brief: BriefMatch[] = [];
  for (const { ref, match: m } of links) {
    const [hs, as, league] = await Promise.all([
      db.standing.findUnique({
        where: {
          competitionId_teamId: {
            competitionId: m.competitionId,
            teamId: m.homeTeamId,
          },
        },
      }),
      db.standing.findUnique({
        where: {
          competitionId_teamId: {
            competitionId: m.competitionId,
            teamId: m.awayTeamId,
          },
        },
      }),
      db.standing.aggregate({
        where: { competitionId: m.competitionId },
        _sum: { goalsFor: true, played: true },
      }),
    ]);
    const gf = league._sum.goalsFor ?? 0;
    const pl = league._sum.played ?? 0;
    const label = `${m.homeTeam.name} – ${m.awayTeam.name}`;
    table.push({
      ref,
      id: m.id,
      label,
      home: m.homeTeam.name,
      away: m.awayTeam.name,
      competition: m.competition.name,
      status: m.status,
      kickoff: m.kickoff,
      odds: m.odds,
    });
    brief.push({
      ref,
      competition: m.competition.name,
      kickoff: m.kickoff,
      home: m.homeTeam.name,
      away: m.awayTeam.name,
      isDemo: m.isDemo,
      homeStanding: hs,
      awayStanding: as,
      leagueGoalsPerTeamGame: pl > 0 ? gf / pl : null,
      homeRecent: await recentResults(m.homeTeamId, now, m.source),
      awayRecent: await recentResults(m.awayTeamId, now, m.source),
      odds: m.odds,
      oddsFetchedAt: m.oddsFetchedAt,
    });
  }
  return { table, brief: buildBrief(brief, now) };
}

/** Table légère (matchs + cotes réelles) rechargée à chaque étape pour contrôler les propositions. */
async function loadTableLight(debateId: string): Promise<TableMatch[]> {
  const links = await db.debateMatch.findMany({
    where: { debateId },
    orderBy: { ref: "asc" },
    include: {
      match: {
        include: {
          homeTeam: true,
          awayTeam: true,
          competition: true,
          odds: true,
        },
      },
    },
  });
  return links.map(({ ref, match: m }) => ({
    ref,
    id: m.id,
    label: `${m.homeTeam.name} – ${m.awayTeam.name}`,
    home: m.homeTeam.name,
    away: m.awayTeam.name,
    competition: m.competition.name,
    status: m.status,
    kickoff: m.kickoff,
    odds: m.odds,
  }));
}

/* ------------------------------------------------------------------ démarrage */

export async function startDebate(
  matchIds: string[],
  version?: { parentDebateId: string; changeNote: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const ids = [...new Set(matchIds)].slice(0, MAX_DEBATE_MATCHES);
  if (!ids.length) return { ok: false, error: "Choisissez au moins un match." };
  const status = await activeEngineStatus();
  if (!status.ready) return { ok: false, error: status.detail };
  const engine = activeEngine();
  await reapOrphanDebates(true);
  if (await db.debate.findFirst({ where: { status: "RUNNING" } }))
    return {
      ok: false,
      error:
        "Un débat est déjà en cours : attendez sa conclusion ou arrêtez-le.",
    };

  const now = new Date();
  const matches = await db.match.findMany({
    where: { id: { in: ids } },
    include: { homeTeam: true, awayTeam: true, odds: { select: { id: true } } },
  });
  const usable = ids
    .map((id) => matches.find((m) => m.id === id))
    .filter((m) => m && m.status === "SCHEDULED" && m.kickoff > now);
  if (usable.length !== ids.length)
    return {
      ok: false,
      error: "Un des matchs choisis n'est plus à venir. Rechargez la liste.",
    };
  // Sans cotes réelles, le débat reste une analyse : le contrôle de l'application refusera toute proposition.

  const label = (m: (typeof matches)[number]) =>
    `${m.homeTeam.name} – ${m.awayTeam.name}`;
  const title =
    usable.length === 1
      ? label(usable[0]!)
      : `Analyse · ${usable.length} matchs (${usable.map((m) => m!.homeTeam.shortName).join(", ")})`;
  const debate = await db.debate.create({
    data: {
      title,
      matchId: usable.length === 1 ? usable[0]!.id : null,
      mode: engine.id,
      model: engine.model,
      status: "RUNNING",
      heartbeatAt: new Date(),
      matchLinks: {
        create: usable.map((m, i) => ({ matchId: m!.id, ref: `M${i + 1}` })),
      },
      parentDebateId: version?.parentDebateId ?? null,
      changeNote: version?.changeNote ?? null,
    },
  });
  // En ligne (serverless), aucune tâche de fond ne survit à la requête : la page du débat fait avancer les étapes.
  if (!isServerless()) {
    jobs.add(debate.id);
    void runDebateJob(debate.id).finally(() => jobs.delete(debate.id));
  }
  return { ok: true, id: debate.id };
}

export type DailyScope = "today" | "tomorrow" | "48h";

/** Bornes UTC d'un jour de Paris décalé de `offset` jours. */
function parisDayBounds(now: Date, offset: number) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now.getTime() + offset * 86400_000));
  const noon = new Date(`${day}T12:00:00Z`);
  const local = new Date(
    noon.toLocaleString("en-US", { timeZone: "Europe/Paris" }),
  );
  const start = new Date(
    new Date(`${day}T00:00:00Z`).getTime() - (local.getTime() - noon.getTime()),
  );
  return { start, end: new Date(start.getTime() + 86400_000), day };
}

/**
 * Analyse du jour : l'application choisit elle-même les matchs à venir qui ont des cotes réelles
 * (les plus proches d'abord, au plus MAX_DEBATE_MATCHES), puis lance l'analyse courte avec ticket final.
 */
export async function startDailyAnalysis(
  scope: DailyScope,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const now = new Date();
  const soon = new Date(now.getTime() + 10 * 60_000);
  const { start, end } =
    scope === "tomorrow"
      ? parisDayBounds(now, 1)
      : scope === "48h"
        ? { start: soon, end: new Date(now.getTime() + 48 * 3600_000) }
        : { start: soon, end: parisDayBounds(now, 0).end };
  const pick = (from: Date, to: Date) =>
    db.match.findMany({
      where: {
        status: "SCHEDULED",
        ...followedMatchWhere(),
        kickoff: { gte: from < soon ? soon : from, lt: to },
        odds: { some: {} },
      },
      orderBy: { kickoff: "asc" },
      take: MAX_DEBATE_MATCHES,
      select: { id: true },
    });
  let matches = await pick(start, end);
  // soirée finie ou trêve : on prend les prochains matchs cotés (jusqu'à 7 jours) plutôt que de ne rien proposer
  if (scope !== "tomorrow" && matches.length < 2)
    matches = await pick(soon, new Date(now.getTime() + 7 * 86400_000));
  if (!matches.length)
    return {
      ok: false,
      error:
        "Aucun match à venir avec des cotes publiées pour le moment.",
    };
  return startDebate(matches.map((m) => m.id));
}

export async function cancelDebate(id: string) {
  const d = await db.debate.findUnique({
    where: { id },
    select: { status: true },
  });
  if (d?.status !== "RUNNING") return;
  // la tâche s'arrête avant l'intervention suivante ; si elle n'existe plus, on clôt directement
  await db.debate.update({ where: { id }, data: { status: "CANCELLED" } });
  if (!jobs.has(id))
    await failDebate(id, "Débat arrêté par l'utilisateur.", "CANCELLED");
}

async function failDebate(
  id: string,
  error: string,
  status: "ERROR" | "CANCELLED",
) {
  await db.suggestion.updateMany({
    where: { debateId: id, status: "DRAFT" },
    data: { status: "REJECTED" },
  });
  await db.debate.update({
    where: { id },
    data: {
      status,
      error,
      thinkingAgentId: null,
      finishedAt: new Date(),
      state: null,
      lockedUntil: null,
    },
  });
}

/* ------------------------------------------------------------------ état sauvegardé entre deux étapes */

class Cancelled extends Error {}
/** Le budget de temps de l'étape est épuisé : l'étape est rejouée telle quelle à l'appel suivant. */
class StepDeadline extends Error {}

interface OnTable {
  ref: string;
  suggestionId: string;
  agentId: AgentId;
  round: number;
  legs: CheckedLeg[];
  totalOdds: number;
}

interface Said {
  id: string;
  agentId: AgentId;
  round: number;
  content: string;
}

type Task =
  | {
      kind: "turn";
      agentId: AgentId;
      stance: Stance;
      mission: string;
      defaultReply: AgentId | null;
    }
  | { kind: "ticket" };

interface NewsRef {
  ref: string;
  source: string;
  publishedAt: string | null;
  level: string;
}

/**
 * Tout ce qu'il faut pour reprendre le débat à l'étape suivante. Enregistré (JSON) dans Debate.state
 * uniquement quand une étape réussit : une étape interrompue (quota, délai) est rejouée à l'identique.
 */
interface DebateState {
  v: 1;
  brief: string;
  news: NewsRef[];
  round: number;
  queue: Task[];
  proposals: OnTable[];
  said: Said[];
  lastChairQuestion: string;
  chairSaid: string[];
  decision: ChairOut | null;
  skippedTurns: number;
  roundRepeats: number;
  stalledRounds: number;
  failStreak: number;
}

const pct = (p: number) => `${(p * 100).toFixed(0)} %`;
const fmt = (n: number) => n.toFixed(2).replace(".", ",");
const clip = (s: string, n: number) =>
  s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;

function describeProposal(p: OnTable) {
  const legs = p.legs.map(
    (l) =>
      `${l.ref} ${l.market} "${l.selection}" (${legPick(l.matchLabel, l.market, l.selection)}) @${fmt(l.odds)} ${l.bookmaker}${l.estimatedProbability !== null ? `, proba estimée ${pct(l.estimatedProbability)}` : ""}`,
  );
  const edge = proposalEdge(p.legs);
  return `${p.ref} (${NAME[p.agentId]}, tour ${p.round}) : ${p.legs.length > 1 ? `combiné ×${p.legs.length}` : "simple"} — ${legs.join(" + ")} ; cote totale ${fmt(p.totalOdds)}${
    edge
      ? ` ; probabilité estimée ${pct(edge.probability)}, espérance calculée ${edge.expectedValue >= 0 ? "+" : ""}${(edge.expectedValue * 100).toFixed(1).replace(".", ",")} % par euro misé`
      : " ; espérance non calculable (probabilité manquante)"
  }.`;
}

/** Sources d'actualité réellement citées, ajoutées par l'application (source, date, niveau, lien). */
async function citedSourcesNote(debateId: string, items: NewsRef[]) {
  const cited = new Set(
    (
      await db.newsAgentAnalysis.findMany({
        where: { debateId, cited: true },
        select: { ref: true },
      })
    ).map((r) => r.ref),
  );
  const list = items.filter((n) => cited.has(n.ref));
  if (!items.length) return "";
  if (!list.length) return " (Aucune actualité citée par les agents.)";
  const fmtDate = (d: string | null) =>
    d
      ? new Date(d).toLocaleDateString("fr-FR", {
          timeZone: "Europe/Paris",
          day: "2-digit",
          month: "2-digit",
        })
      : "non daté";
  return `\nSources d'actualité citées : ${list.map((n) => `${n.ref} ${n.source}, ${fmtDate(n.publishedAt)}, niveau ${n.level}`).join(" ; ")}.`;
}

/**
 * Déroulé court et lisible (« analyse du jour ») : quatre interventions brèves puis le ticket du Chairman,
 * qui propose trois options de pari à niveaux de risque différents. Pas de tours sans fin.
 */
function dailyPlan(): Task[] {
  return [
    {
      kind: "turn",
      agentId: "DATA_SCIENTIST",
      stance: "OPENING",
      defaultReply: null,
      mission:
        "Donne, match par match, l'issue la plus probable selon le dossier et sa probabilité (ex. « M1 Arsenal gagne : 58 % »). Repère les 2 ou 3 matchs les plus lisibles. Tu peux proposer des sélections (propose=true) si ta probabilité dépasse nettement celle des bookmakers.",
    },
    {
      kind: "turn",
      agentId: "SCOUT",
      stance: "OPENING",
      defaultReply: "DATA_SCIENTIST",
      mission:
        "Donne les 2 ou 3 éléments de contexte qui comptent vraiment (actualités N# avec leur source, enjeu, forme, série). Si les actualités sont vides, dis-le en une ligne et appuie-toi sur la forme et le classement. Ne propose pas de pari.",
    },
    {
      kind: "turn",
      agentId: "QUANT",
      stance: "PROPOSAL",
      defaultReply: "DATA_SCIENTIST",
      mission:
        "Propose 3 à 5 sélections concrètes parmi les cotes du dossier (propose=true ; legs : match M#, market et selection recopiés exactement, estimatedProbability = ta probabilité). Mélange des sélections sûres (cote 1,3 à 1,8) et des sélections plus payantes. Dans tes points, donne pour chacune la cote et pourquoi.",
    },
    {
      kind: "turn",
      agentId: "CONTRARIAN",
      stance: "OBJECTION",
      defaultReply: "QUANT",
      mission:
        "Dis quelle sélection du Quant est la plus fragile et pourquoi, et laquelle te paraît la plus solide. Une phrase par sélection, chiffres à l'appui.",
    },
    { kind: "ticket" },
  ];
}

/** Étape 0 : prépare le dossier (données, forme, actualités, version précédente). */
async function initState(debateId: string): Promise<DebateState> {
  const now = new Date();
  const { table, brief: factual } = await loadTable(debateId, now);
  const news = await attachNewsToDebate(
    debateId,
    table.map((t) => ({ ref: t.ref, matchId: t.id })),
    now,
  );
  const self = await db.debate.findUnique({
    where: { id: debateId },
    select: {
      changeNote: true,
      parent: { select: { createdAt: true, verdict: true, summary: true } },
    },
  });
  const versionText = self?.parent
    ? [
        "",
        `VERSION PRÉCÉDENTE DE CETTE ANALYSE (${self.parent.createdAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}) : verdict ${self.parent.verdict ?? "?"}. Synthèse : ${clip(self.parent.summary ?? "", 400)}`,
        `CE QUI A CHANGÉ DEPUIS (relevé par l'application) : ${self.changeNote ?? "non précisé"}`,
        "Explique explicitement ce que ces nouvelles informations changent, ou ne changent pas, par rapport à la version précédente.",
      ].join("\n")
    : "";
  return {
    v: 1,
    brief: factual + "\n" + news.text + versionText,
    news: news.items.map((n) => ({
      ref: n.ref,
      source: n.source,
      publishedAt: n.publishedAt ? n.publishedAt.toISOString() : null,
      level: n.level,
    })),
    round: 1,
    queue: dailyPlan(),
    proposals: [],
    said: [],
    lastChairQuestion: "",
    chairSaid: [],
    decision: null,
    skippedTurns: 0,
    roundRepeats: 0,
    stalledRounds: 0,
    failStreak: 0,
  };
}

/* ------------------------------------------------------------------ avancement pas à pas */

export type AdvanceResult =
  | { done: true }
  | { done: false; waitSeconds?: number; busy?: boolean };

/** En ligne, une étape doit tenir dans le délai d'une fonction serverless (~26 s) : au-delà de ce budget, aucun nouvel essai n'est lancé. */
const STEP_BUDGET_MS =
  Number(process.env.DEBATE_STEP_BUDGET_SECONDS || 12) * 1000;

/**
 * Fait avancer le débat d'UNE étape : préparation du dossier, une intervention d'agent ou une décision du Chairman.
 * Protégé par un verrou en base (deux appels simultanés ne jouent jamais la même étape).
 *  - quota du fournisseur atteint : rien n'est enregistré, `waitSeconds` indique quand réessayer ;
 *  - verrou pris par un autre appel : `busy`.
 */
export async function advanceDebate(debateId: string): Promise<AdvanceResult> {
  const now = new Date();
  const lockMs = isServerless() ? 60_000 : 30 * 60_000;
  const got = await db.debate.updateMany({
    where: {
      id: debateId,
      status: "RUNNING",
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    data: { lockedUntil: new Date(now.getTime() + lockMs), heartbeatAt: now },
  });
  if (!got.count) {
    const d = await db.debate.findUnique({
      where: { id: debateId },
      select: { status: true },
    });
    if (d?.status !== "RUNNING") {
      // arrêté par l'utilisateur pendant qu'aucune étape ne tournait
      if (d?.status === "CANCELLED") await closeCancelled(debateId);
      return { done: true };
    }
    return { done: false, busy: true };
  }
  try {
    const row = await db.debate.findUnique({
      where: { id: debateId },
      select: { state: true },
    });
    if (!row?.state) {
      const st = await initState(debateId);
      await saveState(debateId, st);
      return { done: false };
    }
    const st = JSON.parse(row.state) as DebateState;
    const deadline = isServerless() ? Date.now() + STEP_BUDGET_MS : null;
    const finished = await runStep(debateId, st, deadline);
    if (!finished) await saveState(debateId, st);
    return { done: finished };
  } catch (e) {
    if (e instanceof EngineRateLimitError)
      return {
        done: false,
        waitSeconds: Math.min(Math.max(e.waitSeconds, 2), 90),
      };
    if (e instanceof StepDeadline) return { done: false, waitSeconds: 1 };
    if (e instanceof Cancelled) {
      await failDebate(
        debateId,
        "Débat arrêté par l'utilisateur.",
        "CANCELLED",
      );
      return { done: true };
    }
    await failDebate(
      debateId,
      e instanceof Error ? e.message : String(e),
      "ERROR",
    );
    return { done: true };
  } finally {
    await db.debate
      .updateMany({ where: { id: debateId }, data: { lockedUntil: null } })
      .catch(() => {});
  }
}

async function closeCancelled(debateId: string) {
  const d = await db.debate.findUnique({
    where: { id: debateId },
    select: { finishedAt: true },
  });
  if (!d?.finishedAt)
    await failDebate(debateId, "Débat arrêté par l'utilisateur.", "CANCELLED");
}

async function saveState(debateId: string, st: DebateState) {
  await db.debate.updateMany({
    where: { id: debateId, status: "RUNNING" },
    data: { state: JSON.stringify(st), heartbeatAt: new Date() },
  });
}

/** En local : une tâche de fond enchaîne les étapes (et patiente si le quota du fournisseur est atteint). */
async function runDebateJob(debateId: string) {
  const beat = setInterval(() => {
    db.debate
      .update({ where: { id: debateId }, data: { heartbeatAt: new Date() } })
      .catch(() => {});
  }, HEARTBEAT_MS);
  try {
    for (;;) {
      const r = await advanceDebate(debateId);
      if (r.done) break;
      if (r.waitSeconds || r.busy)
        await new Promise((res) =>
          setTimeout(res, (r.waitSeconds ?? 3) * 1000),
        );
    }
  } catch (e) {
    await failDebate(
      debateId,
      e instanceof Error ? e.message : String(e),
      "ERROR",
    ).catch(() => {});
  } finally {
    clearInterval(beat);
  }
}

/** Joue la prochaine tâche de la file. Modifie `st` ; renvoie true si le débat est clos. */
async function runStep(
  debateId: string,
  st: DebateState,
  deadline: number | null,
): Promise<boolean> {
  const { engine } = activeEngine();
  const engineId = activeEngine().id;
  const table = await loadTableLight(debateId);

  const ensureRunning = async () => {
    const d = await db.debate.findUnique({
      where: { id: debateId },
      select: { status: true },
    });
    if (d?.status !== "RUNNING") throw new Cancelled();
  };

  const say = async (
    agentId: AgentId,
    round: number,
    stance: Stance,
    content: string,
    replyAgent: AgentId | null,
    suggestionId?: string,
  ) => {
    const replyTo = replyAgent
      ? [...st.said].reverse().find((m) => m.agentId === replyAgent)
      : undefined;
    const msg = await db.debateMessage.create({
      data: {
        debateId,
        agentId,
        round,
        stance,
        content,
        replyToId: replyTo?.id,
        suggestionId,
      },
    });
    st.said.push({ id: msg.id, agentId, round, content });
    await markCited(debateId, content);
  };

  const context = (round: number, mission: string) =>
    [
      st.brief,
      "",
      "PROPOSITIONS SUR LA TABLE (cotes réelles, contrôlées par l'application) :",
      st.proposals.length
        ? st.proposals.map(describeProposal).join("\n")
        : "aucune pour l'instant.",
      "",
      "DÉBAT JUSQU'ICI :",
      st.said.length
        ? st.said
            .slice(-TRANSCRIPT_WINDOW)
            .map((m) => `[Tour ${m.round}] ${NAME[m.agentId]} : ${m.content}`)
            .join("\n")
        : "(début du débat)",
      "",
      `TA MISSION (tour ${round}) : ${mission}`,
    ].join("\n");

  async function ask<T extends z.ZodTypeAny>(
    system: string,
    prompt: string,
    schema: object,
    parser: T,
  ): Promise<z.infer<T>> {
    let lastError = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt && deadline && Date.now() > deadline)
        throw new StepDeadline();
      await ensureRunning();
      let raw: unknown;
      try {
        raw = await engine.completeJson({
          system,
          prompt: attempt
            ? `${prompt}\n\n(Ta réponse précédente était invalide : ${lastError}. Réponds plus brièvement et respecte exactement le format.)`
            : prompt,
          schema,
          temperature: attempt ? 0.2 : 0.5,
          attempt,
        });
      } catch (e) {
        if (!(e instanceof EngineParseError)) throw e;
        lastError = e.message;
        continue;
      }
      const parsed = parser.safeParse(raw);
      if (parsed.success) return parsed.data;
      lastError = parsed.error.issues
        .slice(0, 2)
        .map((i) => `${i.path.join(".")} ${i.message}`)
        .join(" ; ");
    }
    throw new EngineError(
      `Le modèle n'a pas produit de réponse valide (${lastError}).`,
    );
  }

  /** Enregistre une proposition contrôlée contre les cotes réelles ; renvoie sa référence P#. */
  const saveProposal = async (
    agentId: AgentId,
    round: number,
    legs: CheckedLeg[],
    totalOdds: number,
    rationale: string,
    confidence: number | null,
    status: "DRAFT" | "PROPOSED",
    risk?: Risk,
  ) => {
    const ref = `P${st.proposals.length + 1}`;
    const kind = legs.length > 1 ? "COMBO" : "SINGLE";
    const edge = proposalEdge(legs);
    const s = await db.suggestion.create({
      data: {
        debateId,
        agentId,
        kind,
        market: kind === "COMBO" ? `Combiné ×${legs.length}` : legs[0].market,
        selection: legs.map((l) => l.selection).join(" + "),
        odds: totalOdds,
        rationale: clip(rationale, 600),
        confidence: edge?.probability ?? confidence ?? null,
        status,
        risk: risk ?? null,
        legs: {
          create: legs.map((l, i) => ({
            matchId: l.matchId,
            matchLabel: l.matchLabel,
            competition: l.competition,
            market: l.market,
            selection: l.selection,
            odds: l.odds,
            bookmaker: l.bookmaker,
            estimatedProbability: l.estimatedProbability,
            position: i,
          })),
        },
      },
    });
    st.proposals.push({
      ref,
      suggestionId: s.id,
      agentId,
      round,
      legs,
      totalOdds,
    });
    return { ref, id: s.id };
  };

  /** Intervention courte : un titre + 1 à 3 points. Les sélections proposées deviennent des propositions simples. */
  const speak = async (
    agentId: AgentId,
    round: number,
    stance: Stance,
    mission: string,
    defaultReply: AgentId | null,
  ) => {
    await ensureRunning();
    await db.debate.update({
      where: { id: debateId },
      data: { thinkingAgentId: agentId },
    });
    const canPropose = agentId === "QUANT" || agentId === "DATA_SCIENTIST";
    const out: ShortTurn = await ask(
      def(agentId).instructions,
      context(round, mission),
      shortTurnJsonSchema(canPropose),
      ShortTurnSchema,
    );
    const lines = [out.headline, ...out.points.map((p) => `• ${p}`)];
    let firstSuggestion: string | undefined;
    const refused: string[] = [];
    if (canPropose && out.propose && out.legs.length) {
      for (const leg of out.legs.slice(0, 5)) {
        const chk = checkProposal([leg], table, new Date());
        if (!chk.ok) {
          refused.push(chk.reason);
          continue;
        }
        if (
          st.proposals.some(
            (p) =>
              p.legs.length === 1 &&
              p.legs[0].matchId === chk.legs[0].matchId &&
              p.legs[0].market === chk.legs[0].market &&
              p.legs[0].selection === chk.legs[0].selection,
          )
        )
          continue;
        const saved = await saveProposal(
          agentId,
          round,
          chk.legs,
          chk.totalOdds,
          out.points.join(" ") || out.headline,
          out.confidence ?? null,
          "DRAFT",
        );
        firstSuggestion ??= saved.id;
      }
    }
    if (refused.length && !firstSuggestion)
      lines.push(`⚠ Sélection écartée par le contrôle : ${refused[0]}.`);
    await say(
      agentId,
      round,
      firstSuggestion ? "PROPOSAL" : stance,
      lines.join("\n"),
      defaultReply,
      firstSuggestion,
    );
  };

  /** Toutes les sélections cotées du dossier (1X2 et plus/moins), contrôlées comme les autres, sans probabilité d'agent. */
  const tableLegs = () =>
    table
      .flatMap((m) =>
        m.odds.flatMap((o) => {
          const chk = checkProposal(
            [
              {
                match: m.ref,
                market: o.market,
                selection: o.selection,
                estimatedProbability: null,
              },
            ],
            table,
            new Date(),
          );
          return chk.ok ? chk.legs : [];
        }),
      )
      .sort((a, b) => a.odds - b.odds);

  /** Ticket final : trois options (prudent, équilibré, audacieux), chacune contrôlée contre les cotes réelles. */
  const ticket = async (round: number) => {
    await ensureRunning();
    await db.debate.update({
      where: { id: debateId },
      data: { thinkingAgentId: "CHAIRMAN" },
    });
    const mission =
      "Compose le ticket final : exactement 3 options, une PRUDENT (cote totale 1,3 à 1,9 : simple très probable ou petit combiné sûr), une EQUILIBRE (2 à 3,5) et une AUDACIEUX (combiné de 2 à 4 sélections, cote 4 ou plus). Réutilise de préférence les sélections proposées et la plus solide selon le Contrarian. Chaque sélection : match M#, market et selection recopiés exactement du dossier, estimatedProbability = ta probabilité. headline = ta conclusion en une phrase (quel pari tu jouerais en priorité).";
    let lastError = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt && deadline && Date.now() > deadline)
        throw new StepDeadline();
      const out: Ticket = await ask(
        def("CHAIRMAN").instructions,
        context(
          round,
          attempt
            ? `${mission}\nATTENTION : ${lastError}. Corrige en recopiant exactement des sélections existantes du dossier.`
            : mission,
        ),
        ticketJsonSchema,
        TicketSchema,
      );
      type Opt = {
        risk: Risk;
        title: string;
        reason: string;
        legs: CheckedLeg[];
        totalOdds: number;
      };
      const byTier = new Map<Risk, Opt>();
      const pool: CheckedLeg[] = st.proposals.flatMap((p) => p.legs);
      const errors: string[] = [];
      for (const o of out.options) {
        const chk = checkProposal(o.legs, table, new Date());
        if (!chk.ok) {
          errors.push(`option « ${o.title} » : ${chk.reason}`);
          continue;
        }
        pool.push(...chk.legs);
        // le niveau de risque découle de la cote réelle, pas de l'étiquette du modèle ; une cote hors fourchette
        // (ex. 1,15) n'est pas gardée telle quelle : ses sélections servent à composer les niveaux manquants
        const risk = riskOf(chk.totalOdds);
        if (!risk) continue;
        const prob = proposalEdge(chk.legs)?.probability ?? 1 / chk.totalOdds;
        const prev = byTier.get(risk);
        if (
          !prev ||
          prob > (proposalEdge(prev.legs)?.probability ?? 1 / prev.totalOdds)
        )
          byTier.set(risk, {
            risk,
            title: o.title,
            reason: o.reason,
            legs: chk.legs,
            totalOdds: chk.totalOdds,
          });
      }
      if (pool.length) {
        // niveau manquant : l'application compose le combiné le plus probable dans la fourchette, avec les sélections du débat
        const used = new Set([...byTier.values()].map((v) => comboKey(v.legs)));
        for (const tier of ["PRUDENT", "EQUILIBRE", "AUDACIEUX"] as const) {
          if (byTier.has(tier)) continue;
          // d'abord avec les sélections des agents ; à défaut, avec les autres cotes réelles du dossier (sans probabilité inventée)
          const legs =
            composeForTier(pool, tier, used) ??
            composeForTier([...pool, ...tableLegs()], tier, used);
          if (!legs) continue;
          used.add(comboKey(legs));
          const [lo, hi] = RISK_RANGES[tier];
          byTier.set(tier, {
            risk: tier,
            title: legs.every((l) => l.estimatedProbability !== null)
              ? legs.length > 1
                ? `Combiné de ${legs.length} sélections du débat`
                : "Sélection du débat"
              : legs.length > 1
                ? `Combiné de ${legs.length} cotes sûres`
                : "Cote la plus sûre du dossier",
            reason: legs.every((l) => l.estimatedProbability !== null)
              ? `Composé par l'application avec les sélections des agents (cote visée ${fmt(lo)} à ${fmt(hi)}).`
              : `Composé par l'application avec les cotes les plus sûres du dossier (cote visée ${fmt(lo)} à ${fmt(hi)}).`,
            legs,
            totalOdds: legs.reduce((a, l) => a * l.odds, 1),
          });
        }
      }
      const valid = (["PRUDENT", "EQUILIBRE", "AUDACIEUX"] as const).flatMap(
        (r) => (byTier.has(r) ? [byTier.get(r)!] : []),
      );
      if (valid.length >= 2 || (valid.length && attempt)) {
        const saved: { ref: string; id: string; v: Opt }[] = [];
        for (const v of valid)
          saved.push({
            ...(await saveProposal(
              "CHAIRMAN",
              round,
              v.legs,
              v.totalOdds,
              `${v.title} — ${v.reason}`,
              null,
              "PROPOSED",
              v.risk,
            )),
            v,
          });
        // la conclusion du Chairman n'est gardée que si l'option qu'il met en avant figure bien dans le ticket
        const first = out.options[0]
          ? checkProposal(out.options[0].legs, table, new Date())
          : null;
        const headlineKept =
          first?.ok &&
          valid.some((v) => comboKey(v.legs) === comboKey(first.legs));
        return {
          headline: headlineKept
            ? out.headline
            : "Trois niveaux de risque, du plus sûr au plus payant.",
          saved,
        };
      }
      lastError = errors.slice(0, 2).join(" ; ") || "aucune option valide";
    }
    return {
      headline: "",
      saved: [] as {
        ref: string;
        id: string;
        v: {
          risk: Risk;
          title: string;
          reason: string;
          legs: CheckedLeg[];
          totalOdds: number;
        };
      }[],
    };
  };

  const finalize = async (
    round: number,
    result: Awaited<ReturnType<typeof ticket>>,
  ) => {
    const RISK_LABEL: Record<Risk, string> = {
      PRUDENT: "Prudent",
      EQUILIBRE: "Équilibré",
      AUDACIEUX: "Audacieux",
    };
    const lines: string[] = [];
    if (result.saved.length) {
      lines.push(result.headline || "Voici les options retenues.");
      for (const { v } of result.saved) {
        const edge = proposalEdge(v.legs);
        lines.push(
          `• ${RISK_LABEL[v.risk]} @${fmt(v.totalOdds)} : ${v.legs.map((l) => legPick(l.matchLabel, l.market, l.selection)).join(" + ")}${edge ? ` (proba. estimée ${pct(edge.probability)})` : ""}`,
        );
      }
    } else {
      lines.push(
        "Aucune option n'a passé le contrôle des cotes réelles : les matchs choisis n'ont pas de cote exploitable.",
      );
    }
    if (st.skippedTurns)
      lines.push(
        `(${st.skippedTurns} intervention${st.skippedTurns > 1 ? "s" : ""} ignorée${st.skippedTurns > 1 ? "s" : ""} : réponse du modèle inexploitable.)`,
      );
    const message =
      lines.join("\n") + (await citedSourcesNote(debateId, st.news));
    const positive = result.saved.some(
      ({ v }) => (proposalEdge(v.legs)?.expectedValue ?? -1) > 0,
    );
    const verdict: Verdict = !result.saved.length
      ? "NO_OPPORTUNITY"
      : positive
        ? "OPPORTUNITY"
        : "OPTIONS";
    await db.suggestion.updateMany({
      where: { debateId, status: "DRAFT" },
      data: { status: "REJECTED" },
    });
    await say(
      "CHAIRMAN",
      round,
      "SYNTHESIS",
      message,
      null,
      result.saved[0]?.id,
    );
    await db.debate.update({
      where: { id: debateId },
      data: {
        status: "CLOSED",
        verdict,
        summary: clip(result.headline || lines[0], 600),
        rounds: round,
        thinkingAgentId: null,
        finishedAt: new Date(),
        state: null,
      },
    });
    await db.analysis.create({
      data: {
        agentId: "CHAIRMAN",
        matchId: table[0]?.id,
        debateId,
        mode: engineId,
        headline: result.saved.length
          ? `${result.saved.length} option${result.saved.length > 1 ? "s" : ""} de pari · ${result.headline}`.slice(
              0,
              200,
            )
          : "Aucune option exploitable",
        confidence: null,
        payload: JSON.stringify({
          verdict,
          options: result.saved.map((x) => ({
            ref: x.ref,
            risk: x.v.risk,
            odds: x.v.totalOdds,
          })),
        }),
      },
    });
    invalidateTag(LAB_TAG);
  };

  const task = st.queue[0];
  if (!task) {
    await finalize(st.round, { headline: "", saved: [] });
    return true;
  }
  const round = st.round;

  if (task.kind === "turn") {
    // Une intervention inexploitable (après 3 essais) est sautée ; au-delà de 3 échecs consécutifs, le débat s'arrête.
    // Un quota atteint n'est jamais un échec : l'étape est rejouée.
    try {
      await speak(
        task.agentId,
        round,
        task.stance,
        task.mission,
        task.defaultReply,
      );
      st.failStreak = 0;
    } catch (e) {
      if (
        !(e instanceof EngineError) ||
        e instanceof EngineRateLimitError ||
        ++st.failStreak >= 3
      )
        throw e;
      st.skippedTurns++;
      console.warn(
        `[lab] débat ${debateId} : intervention ${task.agentId} ignorée — ${e.message}`,
      );
    }
    st.queue.shift();
    return false;
  }

  await finalize(round, await ticket(round));
  return true;
}
