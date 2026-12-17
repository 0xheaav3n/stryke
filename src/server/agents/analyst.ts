import "server-only";
import { db } from "@/server/db";
import { LAB_TAG, invalidateTag } from "@/server/cache";
import { refreshOddsForAnalysis } from "@/server/data-sources/auto-refresh";
import { attachNewsToDebate } from "@/server/news/agent-news";
import { activeEngine } from "./engines";
import { EngineError, EngineParseError, EngineRateLimitError } from "./engines/errors";
import type { Candidate } from "./quant-engine";
import { currentCapital, loadTable } from "./orchestrator";
import { ANALYST_PREFIX, type AnalystReportV2, type ReportMatchV2 } from "./analyst-report";
import { AnalystOutput, analystSchemaFor, checkAnalysis, pickProno, playRefusal, stakeFor, ticketOf } from "./analyst-core";
import { betsOfMatch, buildMatchDossier, reportBet } from "./analyst-dossier";
import { lastServedModel } from "./engines";
import { legPick } from "@/features/bankroll/combo";
import { plainPick } from "./plain";
import { runTableStep, type TableState, type TableStep } from "./table";

/** Mode des analyses produites par l'analyste (les anciennes discussions gardent GROQ / OLLAMA). */
export const ANALYST_MODE = "ANALYST";
/** Une analyse en cours sans signe de vie depuis ce délai peut être reprise par une autre requête. */
const CLAIM_MS = 150_000;
const BLOCKED_KEY = "analyst-blocked";

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Réglages d'une analyse, gardés dans `Debate.state`. */
export interface AnalystRunState {
  kind: "daily" | "match";
  idea?: { market: string; selection: string } | null;
}

const SYSTEM = `Tu es l'analyste de Stryke. Règles absolues :
1. Tu ne cites que des faits présents dans le dossier. Aucun chiffre inventé. Si une information manque, tu le dis et tu baisses ta confiance.
2. Tu raisonnes en trois temps : a) le contexte (enjeu, fatigue, absences, dynamique, styles) ; b) la contradiction : le meilleur argument chiffré CONTRE ton angle — si elle gagne, tu changes d'angle ou tu passes ; c) le prix : probabilité estimée contre probabilité implicite de la cote.
3. Conclusion obligatoire : JOUER (marché, cote minimale acceptable, mise conseillée selon le capital suivi), PASSER (pourquoi, une phrase), ou ATTENDRE (quelle information décidera).
4. Format court : titre-verdict, trois puces maximum (contexte, contradiction, prix), une ligne de conclusion. Les chiffres détaillés vont dans un panneau "données" replié, jamais dans le texte principal.
5. Chaque match a un PRONO choisi par l'application (le résultat le plus défendable, indiqué dans le dossier). Ne le contredis pas sans argument chiffré du dossier ; si tu passes faute de prix, ta conclusion peut le citer comme angle sans avantage de prix (aucune mise).
6. Billet du jour seulement si au moins un angle a une espérance positive après contradiction. Sinon : "rien à jouer aujourd'hui" + deux phrases d'explication. Ne jamais remplir un billet pour remplir.
7. Si mon idée de pari est mauvaise au prix proposé, dis-le et propose l'alternative la plus proche qui a de la valeur.
8. Ton direct et concret. Formules creuses interdites ("solide à domicile" sans chiffre).

Comment remplir la réponse, pour chaque match du dossier (champ ref = M#) :
- verdict : JOUER, PASSER ou ATTENDRE. JOUER n'est possible que sur un pari marqué « jouable » dans le dossier (champ pari = son code C#). Le panneau données, la cote minimale et la mise sont ajoutés par l'application : ne les recopie pas.
- titre : le verdict en quelques mots, propre à CE match (nomme l'équipe ou le pari étudié), sans chiffre.
- contexte (voix du Scout) : ce qui compte sur le terrain pour ce match (enjeu, forme, buts domicile/extérieur, calendrier, absences).
- contradiction (voix de Ghost) : le meilleur argument SPORTIF chiffré contre l'angle étudié (forme, buts, calendrier…), jamais une remarque sur la cote.
- prix (voix de Vector) : la chance estimée de l'angle contre ce que la cote paie (« 58 % de chance, la cote en paie 55 % »).
- Dans ces trois phrases : au plus deux chiffres chacune, copiés EXACTEMENT tels qu'écrits dans la partie du dossier de CE match. Ne calcule rien (aucune différence, moyenne ni total de ta part) : un chiffre absent du dossier bloque la publication.
- pari : le code C# de l'angle étudié (même pour PASSER ou ATTENDRE), ou "" s'il n'y en a pas.
- attente : pour ATTENDRE, l'information qui décidera (ex. compositions officielles) ; sinon "".
- conclusion : une ligne, sans chiffre.
resume : une à trois phrases sur l'ensemble ; si aucun verdict n'est JOUER, commence par « Rien à jouer aujourd'hui » suivi de deux phrases d'explication.
idee et alternative : seulement si le dossier contient une IDÉE DE L'UTILISATEUR : idee = ton avis sur cette idée au prix proposé (une ou deux phrases) ; alternative = le code C# jouable le plus proche qui a de la valeur, ou "". Sinon laisse "".
Écriture : français courant, phrases courtes, lisibles sur un téléphone. Nomme les équipes et les paris en clair ; aucun code C# ou M# dans les textes. Pas de sigle (EV, xG, Poisson).`;

/** Crée l'analyse (en attente) ; `runAnalyst` la réalise. */
export async function createAnalystRun(
  matchIds: string[],
  title: string,
  opts: AnalystRunState & { parentDebateId?: string | null; changeNote?: string | null } = { kind: "daily" },
) {
  const engine = activeEngine();
  const d = await db.debate.create({
    data: {
      title,
      mode: ANALYST_MODE,
      model: engine.model,
      status: "RUNNING",
      heartbeatAt: null,
      thinkingAgentId: "CHAIRMAN",
      matchId: matchIds.length === 1 ? matchIds[0] : null,
      state: JSON.stringify({ v: 3, kind: opts.kind, idea: opts.idea ?? null, done: {} } satisfies TableState),
      parentDebateId: opts.parentDebateId ?? null,
      changeNote: opts.changeNote ?? null,
      matchLinks: { create: matchIds.map((matchId, i) => ({ matchId, ref: `M${i + 1}` })) },
    },
  });
  invalidateTag(LAB_TAG);
  return d.id;
}

async function heartbeat(debateId: string) {
  await db.debate.update({ where: { id: debateId }, data: { heartbeatAt: new Date() } }).catch(() => {});
}

async function fail(debateId: string, error: string) {
  await db.debate.update({ where: { id: debateId }, data: { status: "ERROR", error, finishedAt: new Date(), thinkingAgentId: null } });
  invalidateTag(LAB_TAG);
}

/** Journal des publications bloquées par le contrôle de cohérence (30 dernières). */
async function logBlocked(debateId: string, items: { label: string; problem: string }[]) {
  if (!items.length) return;
  const row = await db.appState.findUnique({ where: { key: BLOCKED_KEY } });
  let list: unknown[] = [];
  try {
    list = row ? (JSON.parse(row.value) as unknown[]) : [];
  } catch {
    list = [];
  }
  const at = new Date().toISOString();
  const value = JSON.stringify([...items.map((i) => ({ at, debateId, ...i })), ...list].slice(0, 30));
  await db.appState.upsert({ where: { key: BLOCKED_KEY }, create: { key: BLOCKED_KEY, value }, update: { value } }).catch(() => {});
}

/**
 * Réalise une analyse en attente : cotes rafraîchies, dossier des faits vérifiés, un appel au modèle,
 * contrôle de cohérence (une seconde chance avec la liste des problèmes, puis blocage), publication.
 * Rien n'est joué ni ajouté au capital suivi : les paris du billet restent à valider par l'utilisateur.
 */
/** Matchs déjà passés à la table, pour un écran qui suit une analyse menée ailleurs. */
async function tableSnapshot(debateId: string): Promise<Pick<TableStep, "progress" | "partial">> {
  const [d, total] = await Promise.all([db.debate.findUnique({ where: { id: debateId }, select: { state: true } }), db.debateMatch.count({ where: { debateId } })]);
  try {
    const st = JSON.parse(d?.state ?? "{}") as Partial<TableState>;
    if (st.v !== 3) return {};
    const partial = Object.values(st.done ?? {});
    return { progress: { done: partial.length, total }, partial };
  } catch {
    return {};
  }
}

export async function runAnalyst(debateId: string): Promise<TableStep> {
  const now = new Date();
  const claimed = await db.debate.updateMany({
    where: { id: debateId, mode: ANALYST_MODE, status: "RUNNING", OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: new Date(now.getTime() - CLAIM_MS) } }] },
    data: { heartbeatAt: now },
  });
  if (!claimed.count) {
    const d = await db.debate.findUnique({ where: { id: debateId }, select: { status: true, error: true } });
    if (d?.status !== "RUNNING") return d?.status === "ERROR" ? { status: "error", error: d.error ?? undefined } : { status: "done" };
    // une autre requête (tâche planifiée, autre écran) travaille : on renvoie où en est la table
    return { status: "busy", ...(await tableSnapshot(debateId)) };
  }
  try {
    const debate = await db.debate.findUniqueOrThrow({ where: { id: debateId }, select: { state: true } });
    let runState: AnalystRunState = { kind: "daily" };
    try {
      runState = debate.state ? (JSON.parse(debate.state) as AnalystRunState) : runState;
    } catch {
      /* réglages illisibles : analyse du jour */
    }
    // table des consultants (toutes les analyses créées depuis la v3) : une étape par appel
    if ((runState as Partial<TableState>).v === 3) return await runTableStep(debateId, runState as unknown as TableState);
    const links = await db.debateMatch.findMany({
      where: { debateId },
      orderBy: { ref: "asc" },
      select: { ref: true, matchId: true, match: { select: { competition: { select: { sourceRef: true } } } } },
    });
    const oddsNote = await refreshOddsForAnalysis(links.map((l) => l.match.competition.sourceRef), now).catch(() => "");
    await heartbeat(debateId);
    const { candidates, matchesIn } = await loadTable(debateId, now);
    const capital = await currentCapital();

    // dossier, dans l'ordre M1, M2…
    const ordered = links.map((l) => matchesIn.find((m) => m.ref === l.ref)).filter((m): m is NonNullable<typeof m> => !!m);
    if (!ordered.length) throw new EngineError("Aucun match à analyser.");
    // idée de l'utilisateur (analyse d'un match)
    const m0 = ordered[0]!;
    const ideaIn = runState.kind === "match" ? (runState.idea ?? null) : null;
    const ideaCand = ideaIn ? (candidates.find((c) => c.matchRef === m0.ref && c.market === ideaIn.market && c.selection === ideaIn.selection) ?? null) : null;
    const ideaLabel = ideaIn ? legPick(m0.label, ideaIn.market, ideaIn.selection) : null;
    const ideaText = ideaLabel ? (ideaCand ? `${ideaLabel} (pari ${ideaCand.ref} ci-dessous)` : `${ideaLabel} : pas de cote exploitable ou chance trop faible pour être évaluée`) : null;

    // prono de chaque match, choisi par l'application avant l'IA (qui le lit dans le dossier)
    const pronos = new Map(ordered.map((m) => [m.ref, pickProno(candidates.filter((c) => c.matchRef === m.ref))]));
    const keepOf = (ref: string) => [ideaCand && ideaCand.matchRef === ref ? ideaCand.ref : null, pronos.get(ref)?.ref ?? null].filter((x): x is string => !!x);
    const bets = new Map(ordered.map((m) => [m.ref, betsOfMatch(candidates, m.ref, keepOf(m.ref))]));
    const built = await Promise.all(
      ordered.map(async (m) => {
        const b = await buildMatchDossier(m, bets.get(m.ref)!, now, m === m0 ? ideaText : null);
        const p = pronos.get(m.ref);
        return { ...b, text: `${b.text}\nPRONO DE L'APPLICATION : ${p ? `${plainPick(p)} (pari ${p.ref})` : "aucun (pas de cote française exploitable)"}` };
      }),
    );
    const news = await attachNewsToDebate(debateId, links.map((l) => ({ ref: l.ref, matchId: l.matchId })), now);
    const header = `DOSSIER DU ${now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" })} — ${ordered.length} match${ordered.length > 1 ? "s" : ""}.
Chance = probabilité du marché (cotes moyennes, marge retirée) : la plus fiable d'après notre banc d'essai ; le modèle de buts est un second avis. Cote = meilleure cote d'un bookmaker agréé en France ; « (UK) » = bookmaker britannique, non jouable en France.`;
    const sections = Object.fromEntries(ordered.map((m, i) => [m.ref, `${built[i]!.text}\n${news.text}`]));
    const prompt = [header, ...built.map((b) => b.text), clip(news.text.trim(), 2500)].join("\n\n");
    await heartbeat(debateId);

    const engine = activeEngine().engine;
    const schema = analystSchemaFor(ordered.map((m) => m.ref), [...bets.values()].flat().map((c) => c.ref));
    const rule = `${runState.kind === "match" ? "\n\nANALYSE D'UN SEUL MATCH : resume = ta conclusion sur ce match en une ou deux phrases (n'écris pas « rien à jouer aujourd'hui »)." : ""}\n\nRéponds pour les ${ordered.length} matchs, dans l'ordre (${ordered.map((m) => m.ref).join(", ")}) : un élément de « matchs » par match.`;
    let waited = false;
    const ask = async (extra: string): Promise<AnalystOutput> => {
      let lastError = "";
      for (let attempt = 0; attempt < 3; attempt++) {
        await heartbeat(debateId);
        try {
          const raw = await engine.completeJson({
            system: SYSTEM,
            prompt: `${prompt}${rule}${extra}${lastError ? `\n\n(Ta réponse précédente était invalide : ${lastError}. Respecte exactement le format.)` : ""}`,
            schema,
            temperature: attempt || extra ? 0.2 : 0.35,
            attempt,
            maxTokens: 3500,
            timeoutMs: 60_000,
          });
          const value = JSON.stringify({ at: new Date().toISOString(), debateId, model: lastServedModel(), promptChars: prompt.length, prompt, raw });
          await db.appState.upsert({ where: { key: "analyst-raw" }, create: { key: "analyst-raw", value }, update: { value } }).catch(() => {});
          const r = AnalystOutput.safeParse(raw);
          if (r.success && r.data.matchs.length) return r.data;
          lastError = r.success ? "aucun match analysé" : r.error.issues.slice(0, 2).map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ");
        } catch (e) {
          if (e instanceof EngineRateLimitError && !waited && e.waitSeconds <= 20) {
            waited = true;
            await new Promise((r) => setTimeout(r, e.waitSeconds * 1000));
            attempt--;
            continue;
          }
          if (e instanceof EngineParseError) {
            lastError = e.message;
            continue;
          }
          throw e;
        }
      }
      throw new EngineError(`L'IA n'a pas produit d'analyse valide (${lastError}).`);
    };

    const refs = ordered.map((m) => m.ref);
    const labels = Object.fromEntries(ordered.map((m) => [m.ref, m.label]));
    const ctx = { labels, sections, header };
    let checked = checkAnalysis(await ask(""), candidates, refs, ctx);
    let firstIssues = checked.issues.length;
    if (checked.issues.length) {
      // seconde chance : le modèle reçoit la liste exacte des problèmes
      const list = checked.issues.map((i) => `${i.ref} : ${i.problem}`).join(" ; ");
      try {
        const second = checkAnalysis(
          await ask(`\n\nCONTRÔLE DE COHÉRENCE ÉCHOUÉ sur ta réponse précédente : ${list}. Corrige ces points (chiffres copiés tels quels du dossier du match, JOUER seulement sur un pari jouable).`),
          candidates,
          refs,
          ctx,
        );
        if (second.issues.length <= checked.issues.length) checked = second;
      } catch {
        firstIssues = -1; // seconde chance impossible (quota) : la première réponse est contrôlée telle quelle
      }
    }
    const blockedBy = new Map<string, string>();
    for (const i of checked.issues.filter((x) => !x.soft)) blockedBy.set(i.ref, blockedBy.has(i.ref) ? `${blockedBy.get(i.ref)} ; ${i.problem}` : i.problem);
    ordered.forEach((m, k) => {
      const issue = built[k]!.dataIssue;
      if (issue && checked.matches.find((x) => x.ref === m.ref)?.verdict === "JOUER") blockedBy.set(m.ref, `données incohérentes : ${issue}`);
    });
    await logBlocked(debateId, [...blockedBy.entries()].map(([ref, problem]) => ({ label: labels[ref] ?? ref, problem })));

    const blocked = new Set(blockedBy.keys());
    const ticket = ticketOf(checked.matches, blocked);
    const quotes = await db.oddsQuote.findMany({ where: { matchId: { in: ordered.map((m) => m.id) } }, select: { matchId: true, market: true, selection: true, fetchedAt: true } });
    const rb = (c: Candidate | null) => (c ? reportBet(c, quotes.find((q) => q.matchId === c.matchId && q.market === c.market && q.selection === c.selection)?.fetchedAt ?? null) : null);
    const teams = await db.match.findMany({ where: { id: { in: ordered.map((m) => m.id) } }, select: { id: true, homeTeam: true, awayTeam: true } });

    const matches: ReportMatchV2[] = ordered.map((m, k) => {
      const c = checked.matches.find((x) => x.ref === m.ref);
      const t = teams.find((x) => x.id === m.id);
      const isBlocked = blockedBy.get(m.ref) ?? null;
      const verdict = isBlocked ? "ATTENDRE" : (c?.verdict ?? "PASSER");
      const pick = rb(c?.pick ?? null);
      // prono : affiché même sans valeur ; jamais sur des données incohérentes
      const prono = built[k]!.dataIssue ? null : (pronos.get(m.ref) ?? null);
      return {
        ref: m.ref,
        matchId: m.id,
        label: m.label,
        competition: m.competition,
        kickoff: m.kickoff.toISOString(),
        home: { name: m.home, shortName: t?.homeTeam.shortName ?? m.home, crest: t?.homeTeam.crestUrl ?? null },
        away: { name: m.away, shortName: t?.awayTeam.shortName ?? m.away, crest: t?.awayTeam.crestUrl ?? null },
        verdict,
        titre: isBlocked ? "Analyse bloquée par le contrôle" : (c?.titre ?? ""),
        contexte: isBlocked ? "" : (c?.contexte ?? ""),
        contradiction: isBlocked ? "" : (c?.contradiction ?? ""),
        prix: isBlocked ? "" : (c?.prix ?? ""),
        attente: isBlocked ? "Une nouvelle analyse, une fois les données vérifiées." : (c?.attente ?? ""),
        conclusion: isBlocked ? "Publication bloquée : rien n'est conseillé sur ce match." : (c?.conclusion ?? ""),
        pick,
        stake: !isBlocked && verdict === "JOUER" && pick && !pick.refusal && c?.pick ? stakeFor(c.pick, capital) : null,
        prono: rb(prono),
        pronoStake: null,
        blocked: isBlocked,
        data: built[k]!.data,
        bets: bets.get(m.ref)!.map((b) => rb(b)!),
      };
    });
    let resume = runState.kind === "match" ? checked.resume.replace(/^rien à jouer aujourd'hui[ .:!,–-]*/i, "") : checked.resume;
    if (runState.kind === "daily" && !ticket.length) {
      resume = resume.replace(/^rien à jouer aujourd'hui[ .:!,–-]*/i, "").trim();
      // explication de secours, calculée par l'application : le pari jouable qui s'approche le plus du bon prix
      if (resume.split(/[.!?](\s|$)/).filter((x) => x && x.trim().length > 3).length < 2) {
        const fr = [...bets.values()].flat().filter((c) => c.pModel !== null && !/\(UK\)\s*$/.test(c.bookmaker));
        const best = fr.sort((a, b) => b.ev - a.ev)[0];
        resume = best
          ? `Aucun des paris évalués aux cotes françaises n'a assez de valeur (au moins 3 % d'avance, avec l'accord du modèle). Le plus proche : ${plainPick(best)} à ${best.odds.toFixed(2).replace(".", ",")}, ${Math.round(best.pFinal * 100)} % de chance pour ${Math.round(100 / best.odds)} % payés par la cote.`
          : "Aucun pari n'a pu être évalué aux cotes françaises avec une probabilité du modèle. Mieux vaut attendre de nouvelles cotes.";
      }
      resume = `Rien à jouer aujourd'hui. ${resume}`;
    }
    const notes: string[] = [];
    if (oddsNote) notes.push(oddsNote);
    if (blockedBy.size) notes.push(`Contrôle de cohérence : ${blockedBy.size} match${blockedBy.size > 1 ? "s" : ""} bloqué${blockedBy.size > 1 ? "s" : ""} après ${firstIssues === -1 ? "une seule tentative (quota)" : "deux tentatives"}.`);
    // idée mauvaise au prix : alternative la plus proche qui a de la valeur (même marché d'abord), choisie par l'application
    // si le modèle n'en propose pas
    const ideaBad = !!ideaLabel && (!ideaCand || !!playRefusal(ideaCand));
    const playable = candidates.filter((c) => c.matchRef === m0.ref && !playRefusal(c) && c.ref !== ideaCand?.ref);
    const alternative = checked.alternative ?? (ideaBad ? (playable.sort((a, b) => Number(b.market === ideaIn?.market) - Number(a.market === ideaIn?.market) || b.ev - a.ev)[0] ?? null) : null);
    const ideaFallback = ideaBad
      ? alternative
        ? "Au prix proposé, cette idée perd de l'argent sur la durée : l'alternative ci-dessous a de la valeur."
        : "Au prix proposé, cette idée perd de l'argent sur la durée, et aucun autre pari de ce match n'a de valeur aux cotes françaises actuelles."
      : "L'idée tient au prix proposé.";
    const report: AnalystReportV2 = {
      v: 2,
      kind: runState.kind,
      createdAt: now.toISOString(),
      resume,
      idea: ideaLabel ? { label: ideaLabel, bet: rb(ideaCand), avis: checked.idee || ideaFallback, alternative: rb(alternative) } : null,
      capital,
      matches,
      notes,
    };

    await db.$transaction([db.suggestion.deleteMany({ where: { debateId } }), db.debateMessage.deleteMany({ where: { debateId } })]);
    await db.debateMessage.create({ data: { debateId, agentId: "CHAIRMAN", round: 1, stance: "ANALYSE", content: ANALYST_PREFIX + JSON.stringify(report) } });
    for (const c of ticket) {
      const mm = matches.find((x) => x.ref === c.matchRef);
      await db.suggestion.create({
        data: {
          debateId,
          agentId: "CHAIRMAN",
          kind: "SINGLE",
          market: c.market,
          selection: c.selection,
          odds: c.odds,
          rationale: clip(`Simple — ${mm?.conclusion || mm?.titre || "Retenu par l'analyste."}`, 600),
          confidence: c.pFinal,
          status: "PROPOSED",
          risk: "CARTE",
          stake: stakeFor(c, capital),
          expectedValue: c.ev,
          support: JSON.stringify({ legs: [], relaxed: false, capital }),
          legs: {
            create: [
              {
                matchId: c.matchId,
                matchLabel: c.matchLabel,
                competition: c.competition,
                market: c.market,
                selection: c.selection,
                odds: c.odds,
                bookmaker: c.bookmaker,
                winamax: c.winamax,
                estimatedProbability: c.pFinal,
                marketProb: c.pMarket,
                modelProb: c.pModel,
                position: 0,
              },
            ],
          },
        },
      });
    }
    // angle (prono) des matchs sans pari de valeur retenu : jamais misé, suivi pour le bilan et la calibration
    const inTicket = new Set(ticket.map((c) => c.matchRef));
    for (const m of matches) {
      const p = m.prono ? candidates.find((c) => c.ref === m.prono!.ref) : null;
      if (!p || inTicket.has(m.ref)) continue;
      await db.suggestion.create({
        data: {
          debateId,
          agentId: "CHAIRMAN",
          kind: "SINGLE",
          market: p.market,
          selection: p.selection,
          odds: p.odds,
          rationale: clip(`Prono — ${playRefusal(p) ? "sans avantage de prix mesuré" : "avec avantage de prix"}`, 600),
          confidence: p.pFinal,
          status: "PROPOSED",
          risk: "PRONO",
          stake: 0,
          expectedValue: p.ev,
          support: JSON.stringify({ legs: [], relaxed: false, capital }),
          legs: {
            create: [
              {
                matchId: p.matchId,
                matchLabel: p.matchLabel,
                competition: p.competition,
                market: p.market,
                selection: p.selection,
                odds: p.odds,
                bookmaker: p.bookmaker,
                winamax: p.winamax,
                estimatedProbability: p.pFinal,
                marketProb: p.pMarket,
                modelProb: p.pModel,
                position: 0,
              },
            ],
          },
        },
      });
    }
    await db.debate.update({
      where: { id: debateId },
      data: { status: "CLOSED", verdict: ticket.length ? "OPPORTUNITY" : "NO_OPPORTUNITY", summary: resume || null, finishedAt: new Date(), thinkingAgentId: null, error: null },
    });
    invalidateTag(LAB_TAG);
    return { status: "done" };
  } catch (e) {
    const msg =
      e instanceof EngineRateLimitError
        ? `Quota de l'IA gratuite atteint : nouvel essai possible dans ${Math.max(1, Math.ceil(e.waitSeconds / 60))} min.`
        : e instanceof Error
          ? e.message
          : String(e);
    await fail(debateId, msg);
    return { status: "error", error: msg };
  }
}
