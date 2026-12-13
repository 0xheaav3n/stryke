import "server-only";
import { db } from "@/server/db";
import { AGENTS, type AgentId } from "./definitions";
import { buildBrief, type BriefMatch, type RecentResult } from "./brief";
import { checkProposal, proposalEdge, type CheckedLeg, type TableMatch } from "./proposals";
import { ChairOutSchema, TurnOutSchema, chairJsonSchema, turnJsonSchema, type ChairOut, type Stance, type TurnOut, type Verdict } from "./types";
import { EngineError, EngineParseError, OLLAMA_MODEL, ollamaEngine, ollamaStatus } from "./engines/ollama";
import { legPick } from "@/features/bankroll/combo";
import type { z } from "zod";
import { attachNewsToDebate, markCited } from "@/server/news/agent-news";
import { endAtSentence, isRepeat, repeatSource } from "./repetition";
import type { BriefNews } from "@/server/news/brief-text";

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

/** Un débat « RUNNING » dont la tâche ne donne plus signe de vie (serveur redémarré) est marqué interrompu. */
export async function reapOrphanDebates() {
  const limit = new Date(Date.now() - STALE_MS);
  const stale = await db.debate.findMany({
    where: { status: "RUNNING", OR: [{ heartbeatAt: { lt: limit } }, { heartbeatAt: null, createdAt: { lt: limit } }] },
    select: { id: true },
  });
  for (const d of stale) {
    if (!jobs.has(d.id)) await failDebate(d.id, "Débat interrompu (le serveur a été arrêté pendant le débat).", "ERROR");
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

/* ------------------------------------------------------------------ démarrage */

export async function startDebate(
  matchIds: string[],
  version?: { parentDebateId: string; changeNote: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const ids = [...new Set(matchIds)].slice(0, MAX_DEBATE_MATCHES);
  if (!ids.length) return { ok: false, error: "Choisissez au moins un match." };
  const engine = await ollamaStatus();
  if (!engine.ready) return { ok: false, error: engine.detail };
  await reapOrphanDebates();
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
      mode: "OLLAMA",
      model: OLLAMA_MODEL,
      status: "RUNNING",
      heartbeatAt: new Date(),
      matchLinks: { create: usable.map((m, i) => ({ matchId: m!.id, ref: `M${i + 1}` })) },
      parentDebateId: version?.parentDebateId ?? null,
      changeNote: version?.changeNote ?? null,
    },
  });
  jobs.add(debate.id);
  void runDebateJob(debate.id).finally(() => jobs.delete(debate.id));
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
  await db.debate.update({ where: { id }, data: { status, error, thinkingAgentId: null, finishedAt: new Date() } });
}

/* ------------------------------------------------------------------ déroulé */

class Cancelled extends Error {}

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

async function runDebateJob(debateId: string) {
  const beat = setInterval(() => {
    db.debate.update({ where: { id: debateId }, data: { heartbeatAt: new Date() } }).catch(() => {});
  }, HEARTBEAT_MS);
  try {
    await runDebateSteps(debateId);
  } catch (e) {
    await failDebate(debateId, e instanceof Error ? e.message : String(e), "ERROR").catch(() => {});
  } finally {
    clearInterval(beat);
  }
}

/** Sources d'actualité réellement citées, ajoutées par l'application (source, date, niveau, lien). */
async function citedSourcesNote(debateId: string, items: BriefNews[]) {
  const cited = new Set((await db.newsAgentAnalysis.findMany({ where: { debateId, cited: true }, select: { ref: true } })).map((r) => r.ref));
  const list = items.filter((n) => cited.has(n.ref));
  if (!items.length) return "";
  if (!list.length) return " (Aucune actualité citée par les agents.)";
  const fmt = (d: Date | null) => (d ? d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" }) : "non daté");
  return `\nSources d'actualité citées : ${list.map((n) => `${n.ref} ${n.source}, ${fmt(n.publishedAt)}, niveau ${n.level}`).join(" ; ")}.`;
}

async function runDebateSteps(debateId: string) {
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
  const brief = factual + "\n" + news.text + versionText;
  const proposals: OnTable[] = [];
  const said: Said[] = [];
  let lastChairQuestion = "";

  const ensureRunning = async () => {
    const d = await db.debate.findUnique({ where: { id: debateId }, select: { status: true } });
    if (d?.status !== "RUNNING") throw new Cancelled();
  };

  const say = async (agentId: AgentId, round: number, stance: Stance, content: string, replyAgent: AgentId | null, suggestionId?: string) => {
    const replyTo = replyAgent ? [...said].reverse().find((m) => m.agentId === replyAgent) : undefined;
    const msg = await db.debateMessage.create({ data: { debateId, agentId, round, stance, content, replyToId: replyTo?.id, suggestionId } });
    said.push({ id: msg.id, agentId, round, content });
    await markCited(debateId, content);
  };

  const context = (round: number, mission: string) =>
    [
      brief,
      "",
      "PROPOSITIONS SUR LA TABLE (cotes réelles, contrôlées par l'application) :",
      proposals.length ? proposals.map(describeProposal).join("\n") : "aucune pour l'instant.",
      "",
      "DÉBAT JUSQU'ICI :",
      said.length ? said.slice(-TRANSCRIPT_WINDOW).map((m) => `[Tour ${m.round}] ${NAME[m.agentId]} : ${m.content}`).join("\n") : "(début du débat)",
      "",
      `TA MISSION (tour ${round}) : ${mission}`,
    ].join("\n");

  async function ask<T extends z.ZodTypeAny>(system: string, prompt: string, schema: object, parser: T): Promise<z.infer<T>> {
    let lastError = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      await ensureRunning();
      let raw: unknown;
      try {
        raw = await ollamaEngine.completeJson({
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

  // Une intervention inexploitable (après 3 essais) est sautée plutôt que de faire échouer tout le débat ;
  // au-delà de 3 échecs consécutifs, le débat s'arrête en erreur.
  let skippedTurns = 0;
  // Anti-boucle : répétitions du tour en cours et tours consécutifs sans élément nouveau.
  let roundRepeats = 0;
  let stalledRounds = 0;
  const chairSaid: string[] = [];
  let failStreak = 0;
  const turn = async (agentId: AgentId, round: number, stance: Stance, mission: string, defaultReply: AgentId | null) => {
    try {
      await speak(agentId, round, stance, mission, defaultReply);
      failStreak = 0;
    } catch (e) {
      if (!(e instanceof EngineError) || e instanceof Cancelled || ++failStreak >= 3) throw e;
      skippedTurns++;
      console.warn(`[lab] débat ${debateId} : intervention ${agentId} (tour ${round}) ignorée — ${e.message}`);
    }
  };

  const speak = async (agentId: AgentId, round: number, stance: Stance, mission: string, defaultReply: AgentId | null) => {
    await ensureRunning();
    await db.debate.update({ where: { id: debateId }, data: { thinkingAgentId: agentId } });
    const canPropose = agentId === "QUANT" || agentId === "DATA_SCIENTIST";
    let out: TurnOut = await ask(def(agentId).instructions, context(round, mission), turnJsonSchema(canPropose), TurnOutSchema);
    // Anti-boucle : une intervention qui reprend la précédente du même agent est redemandée une fois.
    // Comparée à toutes les interventions précédentes : se répéter ou recopier un autre agent n'apporte rien.
    const previous = said.map((m) => m.content);
    if (isRepeat(out.message, previous)) {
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
      roundRepeats++;
      const from = said[src]!;
      const who = from.agentId === agentId ? "sa propre intervention" : `l'intervention de ${def(from.agentId).name}`;
      out = { ...out, message: `(Contrôle de l'application : intervention non publiée, elle reprenait presque mot pour mot ${who} du tour ${from.round}. Rien de nouveau à ajouter.)`, propose: false, legs: [] };
    }
    let content = clip(endAtSentence(out.message), 900);
    let suggestionId: string | undefined;
    let finalStance = stance;
    if (canPropose && out.propose && out.legs.length) {
      const chk = checkProposal(out.legs, table, new Date());
      if (chk.ok) {
        const ref = `P${proposals.length + 1}`;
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
        proposals.push({ ref, suggestionId: s.id, agentId, round, legs: chk.legs, totalOdds: chk.totalOdds });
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
      stalledRounds > 0
        ? ` Le débat tourne en rond : les dernières interventions répètent les précédentes, sans élément nouveau. Conclus maintenant (CONCLUDE) avec le verdict qui reflète cet état (souvent NO_OPPORTUNITY ou INCONCLUSIVE).`
        : "";
    const out = await ask(def("CHAIRMAN").instructions, context(round, mission + (round >= 2 ? stallNote : "")), chairJsonSchema, ChairOutSchema);
    if (round < 2 && out.decision === "CONCLUDE") return { ...out, decision: "CONTINUE", nextSpeakers: ["DATA_SCIENTIST", "QUANT"] };
    return out;
  };

  /** Une défaillance ponctuelle du modèle pendant le tour du Chairman est retentée une fois avant d'arrêter le débat. */
  const chairWithRetry = async (round: number): Promise<ChairOut> => {
    try {
      return await chair(round);
    } catch (e) {
      if (!(e instanceof EngineError) || e instanceof Cancelled) throw e;
      return chair(round);
    }
  };

  const finalize = async (round: number, d: ChairOut | null) => {
    let verdict: Verdict = d?.verdict ?? "INCONCLUSIVE";
    const wanted = new Set((d?.retained ?? []).map((r) => r.trim().toUpperCase()));
    let retained = verdict === "OPPORTUNITY" ? proposals.filter((p) => wanted.has(p.ref)) : [];
    let note = "";
    if (verdict === "OPPORTUNITY" && !retained.length) {
      verdict = "NO_OPPORTUNITY";
      note = " (Contrôle de l'application : aucune proposition valide n'a été retenue, verdict ramené à « aucune opportunité ».)";
    }
    retained = retained.slice(0, 5);
    if (skippedTurns) note += ` (${skippedTurns} intervention${skippedTurns > 1 ? "s" : ""} ignorée${skippedTurns > 1 ? "s" : ""} : réponse du modèle inexploitable.)`;
    const message = (d ? clip(d.message.trim(), 900) : "Garde-fou technique atteint sans consensus : aucune proposition retenue.") + note + (await citedSourcesNote(debateId, news.items));
    await db.suggestion.updateMany({ where: { id: { in: retained.map((p) => p.suggestionId) } }, data: { status: "PROPOSED" } });
    await db.suggestion.updateMany({ where: { debateId, status: "DRAFT" }, data: { status: "REJECTED" } });
    await say("CHAIRMAN", round, "SYNTHESIS", message, null, retained[0]?.suggestionId);
    await db.debate.update({
      where: { id: debateId },
      data: { status: "CLOSED", verdict, summary: clip(message, 600), rounds: round, thinkingAgentId: null, finishedAt: new Date() },
    });
    await db.analysis.create({
      data: {
        agentId: "CHAIRMAN",
        matchId: table[0]?.id,
        debateId,
        mode: "OLLAMA",
        headline:
          verdict === "OPPORTUNITY" ? `${retained.length} pari(s) retenu(s) après ${round} tours`
          : verdict === "NO_OPPORTUNITY" ? `Aucune opportunité fiable (${round} tours)`
          : verdict === "SUSPENDED" ? `Analyse suspendue en attente d'information (${round} tours)`
          : `Débat non concluant (${round} tours)`,
        confidence: null,
        payload: JSON.stringify({ verdict, rounds: round, retained: retained.map((p) => p.ref) }),
      },
    });
  };

  try {
    const latestProposal = () => proposals.at(-1)?.ref;
    await turn("DATA_SCIENTIST", 1, "OPENING", "Ouvre le débat : donne ton estimation chiffrée des probabilités pour chaque match (classement, forme, modèle de Poisson du dossier) et ton incertitude. Si ton estimation dépasse nettement la probabilité sans marge d'une sélection cotée, tu peux proposer un pari (propose=true).", null);
    await turn("SCOUT", 1, "OPENING", "Analyse le contexte : classement, forme, enjeu sportif, et les ACTUALITÉS du dossier (absences, compositions, déclarations, tactique) en citant N#, source, date et niveau. Si la section est vide ou la collecte indisponible, dis que tu ne sais rien des absences. Ne propose pas de pari.", "DATA_SCIENTIST");
    await turn("QUANT", 1, "OPENING", "Compare les probabilités estimées aux probabilités sans marge. Si un écart positif net existe, propose un pari simple ou combiné (propose=true ; legs avec match M#, market et selection recopiés exactement du dossier ; estimatedProbability = ta probabilité). Pour un combiné, tiens compte de la marge cumulée. Sinon propose=false et explique pourquoi.", "DATA_SCIENTIST");
    let decision = await chairWithRetry(1);
    await say("CHAIRMAN", 1, "MODERATION", clip(endAtSentence(decision.message), 700), null);
    lastChairQuestion = decision.message;
    chairSaid.push(decision.message);

    for (let round = 2; round <= DEBATE_SAFETY_MAX_ROUNDS; round++) {
      const target = latestProposal();
      await turn(
        "CONTRARIAN",
        round,
        "OBJECTION",
        target
          ? `Attaque la proposition ${target} : marge cumulée, corrélation, sélection la plus fragile, taille d'échantillon, données manquantes. Formule au moins une objection précise et chiffrée.`
          : "Aucune proposition n'est sur la table : attaque l'analyse la plus fragile (estimation trop sûre d'elle, échantillon trop petit, données manquantes). Formule au moins une objection précise.",
        target ? proposals.at(-1)!.agentId : "DATA_SCIENTIST",
      );
      const speakers = [...new Set(decision.nextSpeakers.filter((s): s is AgentId => s === "DATA_SCIENTIST" || s === "SCOUT" || s === "QUANT"))];
      for (const s of speakers.length ? speakers : (["DATA_SCIENTIST", "QUANT"] as AgentId[])) {
        await turn(
          s,
          round,
          "REVISION",
          `Réponds à l'objection du Contrarian et à la question du Chairman : « ${clip(lastChairQuestion, 300)} ». Maintiens, corrige ou retire ta position, chiffres à l'appui.${
            s === "SCOUT" ? " Ne propose pas de pari." : " Si tu modifies ou crées un pari, soumets sa version complète (propose=true) ; sinon propose=false."
          }`,
          "CONTRARIAN",
        );
      }
      if (roundRepeats >= 2 || (chairSaid.length > 0 && isRepeat(lastChairQuestion, chairSaid.slice(0, -1)))) stalledRounds++;
      else stalledRounds = 0;
      roundRepeats = 0;
      decision = await chairWithRetry(round);
      if (decision.decision !== "CONCLUDE" && stalledRounds >= 2) {
        // Deux tours de suite sans élément nouveau et le Chairman relance encore : l'application arrête le débat.
        decision = {
          ...decision,
          decision: "CONCLUDE",
          verdict: decision.verdict === "OPPORTUNITY" ? "OPPORTUNITY" : "INCONCLUSIVE",
          message: `${decision.message.trim()} (Contrôle de l'application : débat arrêté, les arguments se répétaient depuis deux tours sans élément nouveau.)`,
        };
      }
      if (decision.decision === "CONCLUDE") {
        await finalize(round, decision);
        return;
      }
      await say("CHAIRMAN", round, "MODERATION", clip(endAtSentence(decision.message), 700), null);
      lastChairQuestion = decision.message;
      chairSaid.push(decision.message);
    }
    await finalize(DEBATE_SAFETY_MAX_ROUNDS, null);
  } catch (e) {
    if (e instanceof Cancelled) await failDebate(debateId, "Débat arrêté par l'utilisateur.", "CANCELLED");
    else await failDebate(debateId, e instanceof Error ? e.message : String(e), "ERROR");
  }
}
