import "server-only";
import { db } from "@/server/db";
import { AGENTS, type AgentId } from "./definitions";
import { buildBrief, type BriefMatch, type RecentResult } from "./brief";
import { checkProposal, proposalEdge, type CheckedLeg, type TableMatch } from "./proposals";
import { ChairOutSchema, TurnOutSchema, chairJsonSchema, turnJsonSchema, type ChairOut, type Stance, type TurnOut, type Verdict } from "./types";
import { EngineError, EngineParseError, EngineRateLimitError } from "./engines/errors";
import { activeEngine, activeEngineStatus } from "./engines";
import { isServerless } from "@/server/runtime";
import { LAB_TAG, invalidateTag } from "@/server/cache";
import { legPick } from "@/features/bankroll/combo";
import type { z } from "zod";
import { attachNewsToDebate, markCited } from "@/server/news/agent-news";
import { endAtSentence, isRepeat, repeatSource } from "./repetition";

/**
 * Débat ouvert entre les cinq agents, exécuté en tâche de fond et enregistré intervention par intervention.
 *  - Tour 1 : Data Scientist, Scout, Quant ouvrent ; le Chairman relance (il ne peut pas conclure au tour 1).
 *  - Tours suivants : le Contrarian objecte, les agents désignés par le Chairman répondent, le Chairman décide.
 *  - Le débat s'arrête quand le Chairman conclut. Seule borne : un garde-fou technique (DEBATE_SAFETY_MAX_ROUNDS)
 *    qui force un verdict INCONCLUSIVE, jamais OPPORTUNITY.
 * Chaque proposition est contrôlée contre les cotes réelles en base ; rien n'est enregistré dans la bankroll.
 */

export const DEBATE_SAFETY_MAX_ROUNDS = Number(process.env.DEBATE_SAFETY_MAX_ROUNDS ?? 30);
export const MAX_DEBATE_MATCHES = 6;
const TRANSCRIPT_WINDOW = 16;

const def = (id: AgentId) => AGENTS.find((a) => a.id === id)!;
const NAME: Record<string, string> = Object.fromEntries(AGENTS.map((a) => [a.id, a.name.toUpperCase()]));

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
    where: { status: "RUNNING", OR: [{ heartbeatAt: { lt: limit } }, { heartbeatAt: null, createdAt: { lt: limit } }] },
    select: { id: true },
  });
  for (const d of stale) {
    if (!jobs.has(d.id))
      await failDebate(d.id, isServerless() ? "Débat interrompu : sa page a été fermée avant la conclusion." : "Débat interrompu (le serveur a été arrêté pendant le débat).", "ERROR");
  }
}

/* ------------------------------------------------------------------ chargement des données */

async function recentResults(teamId: string, before: Date, source: string): Promise<RecentResult[]> {
  const rows = await db.match.findMany({
    where: { source, status: "FINISHED", kickoff: { lt: before }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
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
    include: { match: { include: { homeTeam: true, awayTeam: true, competition: true, odds: true } } },
  });
  const table: TableMatch[] = [];
  const brief: BriefMatch[] = [];
  for (const { ref, match: m } of links) {
    const [hs, as, league] = await Promise.all([
      db.standing.findUnique({ where: { competitionId_teamId: { competitionId: m.competitionId, teamId: m.homeTeamId } } }),
      db.standing.findUnique({ where: { competitionId_teamId: { competitionId: m.competitionId, teamId: m.awayTeamId } } }),
      db.standing.aggregate({ where: { competitionId: m.competitionId }, _sum: { goalsFor: true, played: true } }),
    ]);
    const gf = league._sum.goalsFor ?? 0;
    const pl = league._sum.played ?? 0;
    const label = `${m.homeTeam.name} – ${m.awayTeam.name}`;
    table.push({ ref, id: m.id, label, home: m.homeTeam.name, away: m.awayTeam.name, competition: m.competition.name, status: m.status, kickoff: m.kickoff, odds: m.odds });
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
    include: { match: { include: { homeTeam: true, awayTeam: true, competition: true, odds: true } } },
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
  if (await db.debate.findFirst({ where: { status: "RUNNING" } })) return { ok: false, error: "Un débat est déjà en cours : attendez sa conclusion ou arrêtez-le." };

  const now = new Date();
  const matches = await db.match.findMany({ where: { id: { in: ids } }, include: { homeTeam: true, awayTeam: true, odds: { select: { id: true } } } });
  const usable = ids.map((id) => matches.find((m) => m.id === id)).filter((m) => m && m.status === "SCHEDULED" && m.kickoff > now);
  if (usable.length !== ids.length) return { ok: false, error: "Un des matchs choisis n'est plus à venir. Rechargez la liste." };
  // Sans cotes réelles, le débat reste une analyse : le contrôle de l'application refusera toute proposition.

  const label = (m: (typeof matches)[number]) => `${m.homeTeam.name} – ${m.awayTeam.name}`;
  const title = usable.length === 1 ? label(usable[0]!) : `${usable.length} matchs · ${usable.map((m) => m!.homeTeam.name).join(", ")}`;
  const debate = await db.debate.create({
    data: {
      title,
      matchId: usable.length === 1 ? usable[0]!.id : null,
      mode: engine.id,
      model: engine.model,
      status: "RUNNING",
      heartbeatAt: new Date(),
      matchLinks: { create: usable.map((m, i) => ({ matchId: m!.id, ref: `M${i + 1}` })) },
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

export async function cancelDebate(id: string) {
  const d = await db.debate.findUnique({ where: { id }, select: { status: true } });
  if (d?.status !== "RUNNING") return;
  // la tâche s'arrête avant l'intervention suivante ; si elle n'existe plus, on clôt directement
  await db.debate.update({ where: { id }, data: { status: "CANCELLED" } });
  if (!jobs.has(id)) await failDebate(id, "Débat arrêté par l'utilisateur.", "CANCELLED");
}

async function failDebate(id: string, error: string, status: "ERROR" | "CANCELLED") {
  await db.suggestion.updateMany({ where: { debateId: id, status: "DRAFT" }, data: { status: "REJECTED" } });
  await db.debate.update({ where: { id }, data: { status, error, thinkingAgentId: null, finishedAt: new Date(), state: null, lockedUntil: null } });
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

type Task = { kind: "turn"; agentId: AgentId; stance: Stance; mission: string; defaultReply: AgentId | null } | { kind: "chair" };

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
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

function describeProposal(p: OnTable) {
  const legs = p.legs.map((l) => `${l.ref} ${l.market} "${l.selection}" (${legPick(l.matchLabel, l.market, l.selection)}) @${fmt(l.odds)} ${l.bookmaker}${l.estimatedProbability !== null ? `, proba estimée ${pct(l.estimatedProbability)}` : ""}`);
  const edge = proposalEdge(p.legs);
  return `${p.ref} (${NAME[p.agentId]}, tour ${p.round}) : ${p.legs.length > 1 ? `combiné ×${p.legs.length}` : "simple"} — ${legs.join(" + ")} ; cote totale ${fmt(p.totalOdds)}${
    edge ? ` ; probabilité estimée ${pct(edge.probability)}, espérance calculée ${edge.expectedValue >= 0 ? "+" : ""}${(edge.expectedValue * 100).toFixed(1).replace(".", ",")} % par euro misé` : " ; espérance non calculable (probabilité manquante)"
  }.`;
}

/** Sources d'actualité réellement citées, ajoutées par l'application (source, date, niveau, lien). */
async function citedSourcesNote(debateId: string, items: NewsRef[]) {
  const cited = new Set((await db.newsAgentAnalysis.findMany({ where: { debateId, cited: true }, select: { ref: true } })).map((r) => r.ref));
  const list = items.filter((n) => cited.has(n.ref));
  if (!items.length) return "";
  if (!list.length) return " (Aucune actualité citée par les agents.)";
  const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" }) : "non daté");
  return `\nSources d'actualité citées : ${list.map((n) => `${n.ref} ${n.source}, ${fmtDate(n.publishedAt)}, niveau ${n.level}`).join(" ; ")}.`;
}

/** Premier tour : le Data Scientist, le Scout et le Quant ouvrent, puis le Chairman relance. */
function openingRound(): Task[] {
  return [
    { kind: "turn", agentId: "DATA_SCIENTIST", stance: "OPENING", defaultReply: null, mission: "Ouvre le débat : donne ton estimation chiffrée des probabilités pour chaque match (classement, forme, modèle de Poisson du dossier) et ton incertitude. Si ton estimation dépasse nettement la probabilité sans marge d'une sélection cotée, tu peux proposer un pari (propose=true)." },
    { kind: "turn", agentId: "SCOUT", stance: "OPENING", defaultReply: "DATA_SCIENTIST", mission: "Analyse le contexte : classement, forme, enjeu sportif, et les ACTUALITÉS du dossier (absences, compositions, déclarations, tactique) en citant N#, source, date et niveau. Si la section est vide ou la collecte indisponible, dis que tu ne sais rien des absences. Ne propose pas de pari." },
    { kind: "turn", agentId: "QUANT", stance: "OPENING", defaultReply: "DATA_SCIENTIST", mission: "Compare les probabilités estimées aux probabilités sans marge. Si un écart positif net existe, propose un pari simple ou combiné (propose=true ; legs avec match M#, market et selection recopiés exactement du dossier ; estimatedProbability = ta probabilité). Pour un combiné, tiens compte de la marge cumulée. Sinon propose=false et explique pourquoi." },
    { kind: "chair" },
  ];
}

/** Tours suivants : le Contrarian objecte, les agents désignés par le Chairman répondent, le Chairman décide. */
function nextRound(st: DebateState): Task[] {
  const last = st.proposals.at(-1);
  const tasks: Task[] = [
    {
      kind: "turn",
      agentId: "CONTRARIAN",
      stance: "OBJECTION",
      defaultReply: last ? last.agentId : "DATA_SCIENTIST",
      mission: last
        ? `Attaque la proposition ${last.ref} : marge cumulée, corrélation, sélection la plus fragile, taille d'échantillon, données manquantes. Formule au moins une objection précise et chiffrée.`
        : "Aucune proposition n'est sur la table : attaque l'analyse la plus fragile (estimation trop sûre d'elle, échantillon trop petit, données manquantes). Formule au moins une objection précise.",
    },
  ];
  const chosen = [...new Set((st.decision?.nextSpeakers ?? []).filter((s): s is AgentId => s === "DATA_SCIENTIST" || s === "SCOUT" || s === "QUANT"))];
  for (const s of chosen.length ? chosen : (["DATA_SCIENTIST", "QUANT"] as AgentId[])) {
    tasks.push({
      kind: "turn",
      agentId: s,
      stance: "REVISION",
      defaultReply: "CONTRARIAN",
      mission: `Réponds à l'objection du Contrarian et à la question du Chairman : « ${clip(st.lastChairQuestion, 300)} ». Maintiens, corrige ou retire ta position, chiffres à l'appui.${
        s === "SCOUT" ? " Ne propose pas de pari." : " Si tu modifies ou crées un pari, soumets sa version complète (propose=true) ; sinon propose=false."
      }`,
    });
  }
  tasks.push({ kind: "chair" });
  return tasks;
}

/** Étape 0 : prépare le dossier (données, forme, actualités, version précédente). */
async function initState(debateId: string): Promise<DebateState> {
  const now = new Date();
  const { table, brief: factual } = await loadTable(debateId, now);
  const news = await attachNewsToDebate(debateId, table.map((t) => ({ ref: t.ref, matchId: t.id })), now);
  const self = await db.debate.findUnique({ where: { id: debateId }, select: { changeNote: true, parent: { select: { createdAt: true, verdict: true, summary: true } } } });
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
    news: news.items.map((n) => ({ ref: n.ref, source: n.source, publishedAt: n.publishedAt ? n.publishedAt.toISOString() : null, level: n.level })),
    round: 1,
    queue: openingRound(),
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

export type AdvanceResult = { done: true } | { done: false; waitSeconds?: number; busy?: boolean };

/** En ligne, une étape doit tenir dans le délai d'une fonction serverless (~26 s) : au-delà de ce budget, aucun nouvel essai n'est lancé. */
const STEP_BUDGET_MS = Number(process.env.DEBATE_STEP_BUDGET_SECONDS || 12) * 1000;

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
    where: { id: debateId, status: "RUNNING", OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { lockedUntil: new Date(now.getTime() + lockMs), heartbeatAt: now },
  });
  if (!got.count) {
    const d = await db.debate.findUnique({ where: { id: debateId }, select: { status: true } });
    if (d?.status !== "RUNNING") {
      // arrêté par l'utilisateur pendant qu'aucune étape ne tournait
      if (d?.status === "CANCELLED") await closeCancelled(debateId);
      return { done: true };
    }
    return { done: false, busy: true };
  }
  try {
    const row = await db.debate.findUnique({ where: { id: debateId }, select: { state: true } });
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
    if (e instanceof EngineRateLimitError) return { done: false, waitSeconds: Math.min(Math.max(e.waitSeconds, 2), 90) };
    if (e instanceof StepDeadline) return { done: false, waitSeconds: 1 };
    if (e instanceof Cancelled) {
      await failDebate(debateId, "Débat arrêté par l'utilisateur.", "CANCELLED");
      return { done: true };
    }
    await failDebate(debateId, e instanceof Error ? e.message : String(e), "ERROR");
    return { done: true };
  } finally {
    await db.debate.updateMany({ where: { id: debateId }, data: { lockedUntil: null } }).catch(() => {});
  }
}

async function closeCancelled(debateId: string) {
  const d = await db.debate.findUnique({ where: { id: debateId }, select: { finishedAt: true } });
  if (!d?.finishedAt) await failDebate(debateId, "Débat arrêté par l'utilisateur.", "CANCELLED");
}

async function saveState(debateId: string, st: DebateState) {
  await db.debate.updateMany({ where: { id: debateId, status: "RUNNING" }, data: { state: JSON.stringify(st), heartbeatAt: new Date() } });
}

/** En local : une tâche de fond enchaîne les étapes (et patiente si le quota du fournisseur est atteint). */
async function runDebateJob(debateId: string) {
  const beat = setInterval(() => {
    db.debate.update({ where: { id: debateId }, data: { heartbeatAt: new Date() } }).catch(() => {});
  }, HEARTBEAT_MS);
  try {
    for (;;) {
      const r = await advanceDebate(debateId);
      if (r.done) break;
      if (r.waitSeconds || r.busy) await new Promise((res) => setTimeout(res, (r.waitSeconds ?? 3) * 1000));
    }
  } catch (e) {
    await failDebate(debateId, e instanceof Error ? e.message : String(e), "ERROR").catch(() => {});
  } finally {
    clearInterval(beat);
  }
}

/** Joue la prochaine tâche de la file. Modifie `st` ; renvoie true si le débat est clos. */
async function runStep(debateId: string, st: DebateState, deadline: number | null): Promise<boolean> {
  const { engine } = activeEngine();
  const engineId = activeEngine().id;
  const table = await loadTableLight(debateId);

  const ensureRunning = async () => {
    const d = await db.debate.findUnique({ where: { id: debateId }, select: { status: true } });
    if (d?.status !== "RUNNING") throw new Cancelled();
  };

  const say = async (agentId: AgentId, round: number, stance: Stance, content: string, replyAgent: AgentId | null, suggestionId?: string) => {
    const replyTo = replyAgent ? [...st.said].reverse().find((m) => m.agentId === replyAgent) : undefined;
    const msg = await db.debateMessage.create({ data: { debateId, agentId, round, stance, content, replyToId: replyTo?.id, suggestionId } });
    st.said.push({ id: msg.id, agentId, round, content });
    await markCited(debateId, content);
  };

  const context = (round: number, mission: string) =>
    [
      st.brief,
      "",
      "PROPOSITIONS SUR LA TABLE (cotes réelles, contrôlées par l'application) :",
      st.proposals.length ? st.proposals.map(describeProposal).join("\n") : "aucune pour l'instant.",
      "",
      "DÉBAT JUSQU'ICI :",
      st.said.length ? st.said.slice(-TRANSCRIPT_WINDOW).map((m) => `[Tour ${m.round}] ${NAME[m.agentId]} : ${m.content}`).join("\n") : "(début du débat)",
      "",
      `TA MISSION (tour ${round}) : ${mission}`,
    ].join("\n");

  async function ask<T extends z.ZodTypeAny>(system: string, prompt: string, schema: object, parser: T): Promise<z.infer<T>> {
    let lastError = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt && deadline && Date.now() > deadline) throw new StepDeadline();
      await ensureRunning();
      let raw: unknown;
      try {
        raw = await engine.completeJson({
          system,
          prompt: attempt ? `${prompt}\n\n(Ta réponse précédente était invalide : ${lastError}. Réponds plus brièvement et respecte exactement le format.)` : prompt,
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
      lastError = parsed.error.issues.slice(0, 2).map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ");
    }
    throw new EngineError(`Le modèle n'a pas produit de réponse valide (${lastError}).`);
  }

  const speak = async (agentId: AgentId, round: number, stance: Stance, mission: string, defaultReply: AgentId | null) => {
    await ensureRunning();
    await db.debate.update({ where: { id: debateId }, data: { thinkingAgentId: agentId } });
    const canPropose = agentId === "QUANT" || agentId === "DATA_SCIENTIST";
    let out: TurnOut = await ask(def(agentId).instructions, context(round, mission), turnJsonSchema(canPropose), TurnOutSchema);
    // Anti-boucle : une intervention qui reprend une intervention précédente (la sienne ou celle d'un autre) est redemandée une fois.
    const previous = st.said.map((m) => m.content);
    if (isRepeat(out.message, previous)) {
      if (deadline && Date.now() > deadline) throw new StepDeadline();
      out = await ask(
        def(agentId).instructions,
        context(round, `${mission}\nATTENTION : ta première réponse reprenait presque mot pour mot une intervention précédente (la tienne ou celle d'un autre agent). Apporte un élément NOUVEAU (chiffre du dossier, actualité N#, réponse précise à l'objection) ou dis en une phrase que tu n'as rien à ajouter.`),
        turnJsonSchema(canPropose),
        TurnOutSchema,
      );
    }
    // Deuxième répétition : la copie n'est pas publiée, l'application le signale à la place (et ignore toute proposition).
    const src = repeatSource(out.message, previous);
    if (src >= 0) {
      st.roundRepeats++;
      const from = st.said[src]!;
      const who = from.agentId === agentId ? "sa propre intervention" : `l'intervention de ${def(from.agentId).name}`;
      out = { ...out, message: `(Contrôle de l'application : intervention non publiée, elle reprenait presque mot pour mot ${who} du tour ${from.round}. Rien de nouveau à ajouter.)`, propose: false, legs: [] };
    }
    let content = clip(endAtSentence(out.message), 900);
    let suggestionId: string | undefined;
    let finalStance = stance;
    if (canPropose && out.propose && out.legs.length) {
      const chk = checkProposal(out.legs, table, new Date());
      if (chk.ok) {
        const ref = `P${st.proposals.length + 1}`;
        const kind = chk.legs.length > 1 ? "COMBO" : "SINGLE";
        const edge = proposalEdge(chk.legs);
        const s = await db.suggestion.create({
          data: {
            debateId,
            agentId,
            kind,
            market: kind === "COMBO" ? `Combiné ×${chk.legs.length}` : chk.legs[0].market,
            selection: chk.legs.map((l) => l.selection).join(" + "),
            odds: chk.totalOdds,
            rationale: clip(out.rationale.trim() || content, 600),
            confidence: edge?.probability ?? out.confidence ?? null,
            status: "DRAFT",
            legs: {
              create: chk.legs.map((l, i) => ({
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
        st.proposals.push({ ref, suggestionId: s.id, agentId, round, legs: chk.legs, totalOdds: chk.totalOdds });
        suggestionId = s.id;
        finalStance = "PROPOSAL";
        content = `${content} (${ref})`;
      } else {
        content = `${content}\n⚠ Proposition écartée par le contrôle de l'application : ${chk.reason}.`;
      }
    }
    const reply = out.replyTo && out.replyTo !== "NONE" && out.replyTo !== agentId ? out.replyTo : defaultReply;
    await say(agentId, round, finalStance, content, reply, suggestionId);
  };

  const chair = async (round: number): Promise<ChairOut> => {
    await ensureRunning();
    await db.debate.update({ where: { id: debateId }, data: { thinkingAgentId: "CHAIRMAN" } });
    const mission =
      round < 2
        ? "Fin du premier tour. Tu ne peux PAS encore conclure : decision = CONTINUE. Pose une question précise qui oblige les agents à confronter leurs chiffres, et désigne nextSpeakers."
        : `Fin du tour ${round}. Décide : CONTINUE (question précise + nextSpeakers parmi DATA_SCIENTIST, SCOUT, QUANT) ou CONCLUDE (verdict + retained = références P# que tu retiens ; liste vide si aucune). Ne conclus que si l'objection du Contrarian a reçu une réponse. "NO_OPPORTUNITY" est un verdict normal et souvent le bon. "SUSPENDED" si une information décisive manque ou n'est pas confirmée (composition officielle attendue, absence au niveau D ou E). Écarte toute affirmation de contexte sans référence N#. Ne retiens que des propositions dont l'espérance calculée est positive.${
            round >= 6 ? ` Le débat dure depuis ${round} tours : si les positions ne bougent plus, conclus.` : ""
          }`;
    const stallNote =
      st.stalledRounds > 0
        ? ` Le débat tourne en rond : les dernières interventions répètent les précédentes, sans élément nouveau. Conclus maintenant (CONCLUDE) avec le verdict qui reflète cet état (souvent NO_OPPORTUNITY ou INCONCLUSIVE).`
        : "";
    const out = await ask(def("CHAIRMAN").instructions, context(round, mission + (round >= 2 ? stallNote : "")), chairJsonSchema, ChairOutSchema);
    if (round < 2 && out.decision === "CONCLUDE") return { ...out, decision: "CONTINUE", nextSpeakers: ["DATA_SCIENTIST", "QUANT"] };
    return out;
  };

  const finalize = async (round: number, d: ChairOut | null) => {
    let verdict: Verdict = d?.verdict ?? "INCONCLUSIVE";
    const wanted = new Set((d?.retained ?? []).map((r) => r.trim().toUpperCase()));
    let retained = verdict === "OPPORTUNITY" ? st.proposals.filter((p) => wanted.has(p.ref)) : [];
    let note = "";
    if (verdict === "OPPORTUNITY" && !retained.length) {
      verdict = "NO_OPPORTUNITY";
      note = " (Contrôle de l'application : aucune proposition valide n'a été retenue, verdict ramené à « aucune opportunité ».)";
    }
    retained = retained.slice(0, 5);
    if (st.skippedTurns) note += ` (${st.skippedTurns} intervention${st.skippedTurns > 1 ? "s" : ""} ignorée${st.skippedTurns > 1 ? "s" : ""} : réponse du modèle inexploitable.)`;
    const message = (d ? clip(d.message.trim(), 900) : "Garde-fou technique atteint sans consensus : aucune proposition retenue.") + note + (await citedSourcesNote(debateId, st.news));
    await db.suggestion.updateMany({ where: { id: { in: retained.map((p) => p.suggestionId) } }, data: { status: "PROPOSED" } });
    await db.suggestion.updateMany({ where: { debateId, status: "DRAFT" }, data: { status: "REJECTED" } });
    await say("CHAIRMAN", round, "SYNTHESIS", message, null, retained[0]?.suggestionId);
    await db.debate.update({
      where: { id: debateId },
      data: { status: "CLOSED", verdict, summary: clip(message, 600), rounds: round, thinkingAgentId: null, finishedAt: new Date(), state: null },
    });
    await db.analysis.create({
      data: {
        agentId: "CHAIRMAN",
        matchId: table[0]?.id,
        debateId,
        mode: engineId,
        headline:
          verdict === "OPPORTUNITY" ? `${retained.length} pari(s) retenu(s) après ${round} tours`
          : verdict === "NO_OPPORTUNITY" ? `Aucune opportunité fiable (${round} tours)`
          : verdict === "SUSPENDED" ? `Analyse suspendue en attente d'information (${round} tours)`
          : `Débat non concluant (${round} tours)`,
        confidence: null,
        payload: JSON.stringify({ verdict, rounds: round, retained: retained.map((p) => p.ref) }),
      },
    });
    invalidateTag(LAB_TAG);
  };

  const task = st.queue[0];
  if (!task) {
    await finalize(st.round, st.decision);
    return true;
  }
  const round = st.round;

  if (task.kind === "turn") {
    // Une intervention inexploitable (après 3 essais) est sautée plutôt que de faire échouer tout le débat ;
    // au-delà de 3 échecs consécutifs, le débat s'arrête en erreur. Un quota atteint n'est jamais un échec : l'étape est rejouée.
    try {
      await speak(task.agentId, round, task.stance, task.mission, task.defaultReply);
      st.failStreak = 0;
    } catch (e) {
      if (!(e instanceof EngineError) || e instanceof EngineRateLimitError || ++st.failStreak >= 3) throw e;
      st.skippedTurns++;
      console.warn(`[lab] débat ${debateId} : intervention ${task.agentId} (tour ${round}) ignorée — ${e.message}`);
    }
    st.queue.shift();
    return false;
  }

  // Décision du Chairman. Anti-boucle : tours consécutifs sans élément nouveau.
  if (round >= 2) {
    if (st.roundRepeats >= 2 || (st.chairSaid.length > 0 && isRepeat(st.lastChairQuestion, st.chairSaid.slice(0, -1)))) st.stalledRounds++;
    else st.stalledRounds = 0;
    st.roundRepeats = 0;
  }
  let decision: ChairOut;
  try {
    decision = await chair(round);
  } catch (e) {
    // Une défaillance ponctuelle du modèle est retentée une fois avant d'arrêter le débat (quota : étape rejouée).
    if (!(e instanceof EngineError) || e instanceof EngineRateLimitError) throw e;
    if (deadline && Date.now() > deadline) throw new StepDeadline();
    decision = await chair(round);
  }
  if (round >= 2 && decision.decision !== "CONCLUDE" && st.stalledRounds >= 2) {
    // Deux tours de suite sans élément nouveau et le Chairman relance encore : l'application arrête le débat.
    decision = {
      ...decision,
      decision: "CONCLUDE",
      verdict: decision.verdict === "OPPORTUNITY" ? "OPPORTUNITY" : "INCONCLUSIVE",
      message: `${decision.message.trim()} (Contrôle de l'application : débat arrêté, les arguments se répétaient depuis deux tours sans élément nouveau.)`,
    };
  }
  if (round >= 2 && decision.decision === "CONCLUDE") {
    await finalize(round, decision);
    return true;
  }
  if (round >= DEBATE_SAFETY_MAX_ROUNDS) {
    await finalize(round, null);
    return true;
  }
  await say("CHAIRMAN", round, "MODERATION", clip(endAtSentence(decision.message), 700), null);
  st.lastChairQuestion = decision.message;
  st.chairSaid.push(decision.message);
  st.decision = decision;
  st.round = round + 1;
  st.queue = nextRound(st);
  return false;
}
