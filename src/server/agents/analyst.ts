import "server-only";
import { db } from "@/server/db";
import { legPick } from "@/features/bankroll/combo";
import { LAB_TAG, invalidateTag } from "@/server/cache";
import { refreshOddsForAnalysis } from "@/server/data-sources/auto-refresh";
import { attachNewsToDebate } from "@/server/news/agent-news";
import { getMatchKeyFacts } from "@/server/services/match-facts";
import { activeEngine } from "./engines";
import { EngineError, EngineParseError, EngineRateLimitError } from "./engines/errors";
import { kellyStake, type Candidate } from "./quant-engine";
import { currentCapital, loadTable } from "./orchestrator";
import { ANALYST_PREFIX, type AnalystReport, type ReportMatch } from "./analyst-report";
import { AnalystOutput, analystSchemaFor, checkAnalysis, comboTier, singleRefusal } from "./analyst-core";
import { lastServedModel } from "./engines/groq";

/** Mode des analyses produites par l'analyste unique (les anciennes discussions gardent GROQ / OLLAMA). */
export const ANALYST_MODE = "ANALYST";
/** Une analyse en cours sans signe de vie depuis ce délai peut être reprise par une autre requête. */
const CLAIM_MS = 150_000;

const fmt = (x: number) => x.toFixed(2).replace(".", ",");
const pct = (p: number) => `${Math.round(p * 100)} %`;
const signedPct = (x: number) => `${x >= 0 ? "+" : ""}${Math.round(x * 100)} %`;
const time = (d: Date) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const SYSTEM = `Tu es l'analyste football de Stryke. Chaque jour, tu étudies tous les matchs et tu composes LE BILLET DU JOUR, joué chez Betclic.
Méthode :
- Pour CHAQUE match du dossier, donne ton avis : ce qui va probablement se passer et pourquoi, en croisant forme, classement, bilan à domicile / à l'extérieur, buts, confrontations, actualité.
- Pour chaque match, désigne le pari le plus solide parmi SES candidats C# (champ pari = « C12 ») dès qu'un candidat a au moins 50 % de chance, une rentabilité d'au moins -8 % et que les chiffres le soutiennent. Laisse pari = "" seulement si aucun candidat ne remplit ces conditions ou si les chiffres se contredisent nettement.
- Rentabilité (calculée par l'application à la cote Betclic) : entre -8 % et 0 %, c'est la marge habituelle de Betclic (il paie un peu moins que la moyenne du marché) : le pari reste jouable, sans avantage mathématique ; au-dessus de 0 %, c'est une bonne affaire à mettre en avant ; sous -8 %, l'application refuse le pari.
- Billet : « simples » = 2 à 5 de tes paris les plus solides (confiance forte d'abord, puis les bonnes affaires) ; « combines » = 1 à 3 combinés de 2 ou 3 paris de matchs DIFFÉRENTS, chacun avec au moins 50 % de chance (les plus sûrs d'abord). Ne laisse le billet vide que si aucun candidat ne passe les seuils.
- confiance : forte = tout converge ; moyenne = un signal contraire ; faible = possible mais fragile.
Écriture : français courant, phrases courtes, lisibles sur un téléphone. Nomme les équipes et les paris en clair ; aucun code C# ou M# dans les textes (seulement dans les champs ref, pari, paris). Pas de sigle (EV, xG, Poisson). Chaque raison s'appuie sur un chiffre du dossier ; ne recopie pas la rentabilité comme raison.
N'invente rien : aucune blessure, composition, statistique ou cote absente du dossier. Sans actualité sur un match, ne suppose rien sur les absents.`;

/** Analyse des matchs donnés : crée l'analyse (en attente) ; `runAnalyst` la réalise. */
export async function createAnalystRun(matchIds: string[], title: string) {
  const engine = activeEngine();
  const d = await db.debate.create({
    data: {
      title,
      mode: ANALYST_MODE,
      model: engine.model,
      status: "RUNNING",
      heartbeatAt: null,
      thinkingAgentId: "CHAIRMAN",
      matchLinks: { create: matchIds.map((matchId, i) => ({ matchId, ref: `M${i + 1}` })) },
    },
  });
  invalidateTag(LAB_TAG);
  return d.id;
}

function dossier(report: Omit<ReportMatch, "avis" | "confiance" | "raisons" | "risque" | "pick">[], candidates: Candidate[], models: Map<string, string>, news: string, now: Date) {
  const out = [
    `DOSSIER DU ${now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" })} — ${report.length} match${report.length > 1 ? "s" : ""}.`,
    "Chance = 75 % probabilité des bookmakers (cotes moyennes, marge retirée) + 25 % modèle de buts calculé sur les résultats. Cotes = Betclic.",
  ];
  for (const m of report) {
    out.push("", `[${m.ref}] ${m.label} · ${m.competition} · ${time(new Date(m.kickoff))}`);
    if (m.facts.length) out.push(`Chiffres clés : ${m.facts.join(" ; ")}`);
    if (m.fiche)
      out.push(
        `Fiche domicile/extérieur : ${m.fiche.headline.context}, ${m.fiche.headline.value} ${m.fiche.headline.label} ; ${m.fiche.lines.join(" ; ")} → tendance « ${m.fiche.pick.label} » (${pct(m.fiche.pick.p)} sur les résultats${m.fiche.pick.pMarket !== null ? `, ${pct(m.fiche.pick.pMarket)} selon les bookmakers` : ""}).`,
      );
    else out.push("Fiche domicile/extérieur : pas de tendance nette.");
    const model = models.get(m.ref);
    if (model) out.push(`Modèle de buts : ${model}.`);
    const mine = candidates.filter((c) => c.matchRef === m.ref);
    if (!mine.length) out.push(m.betclic ? "Candidats Betclic : aucun pari assez probable." : "Pas de cote Betclic : analyse seulement, aucun pari possible.");
    else {
      out.push("Candidats Betclic :");
      for (const c of mine)
        out.push(
          `  ${c.ref} ${legPick(c.matchLabel, c.market, c.selection)} · cote ${fmt(c.odds)} · chance ${pct(c.pFinal)} (bookmakers ${pct(c.pMarket)}${c.pModel !== null ? `, modèle ${pct(c.pModel)}` : ""}) · rentabilité ${signedPct(c.ev)}`,
        );
    }
  }
  out.push("", clip(news.trim(), 2500));
  return out.join("\n");
}

async function heartbeat(debateId: string) {
  await db.debate.update({ where: { id: debateId }, data: { heartbeatAt: new Date() } }).catch(() => {});
}

async function fail(debateId: string, error: string) {
  await db.debate.update({ where: { id: debateId }, data: { status: "ERROR", error, finishedAt: new Date(), thinkingAgentId: null } });
  invalidateTag(LAB_TAG);
}

/**
 * Réalise une analyse en attente : cotes rafraîchies, dossier compact de tous les matchs, un appel au modèle,
 * contrôle du billet par l'application, enregistrement (rien n'est joué ni ajouté à la bankroll).
 * Une seule requête à la fois traite une analyse donnée.
 */
export async function runAnalyst(debateId: string): Promise<{ status: "done" | "busy" | "error"; error?: string }> {
  const now = new Date();
  const claimed = await db.debate.updateMany({
    where: { id: debateId, mode: ANALYST_MODE, status: "RUNNING", OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: new Date(now.getTime() - CLAIM_MS) } }] },
    data: { heartbeatAt: now },
  });
  if (!claimed.count) {
    const d = await db.debate.findUnique({ where: { id: debateId }, select: { status: true, error: true } });
    return d?.status === "RUNNING" ? { status: "busy" } : d?.status === "ERROR" ? { status: "error", error: d.error ?? undefined } : { status: "done" };
  }
  try {
    const links = await db.debateMatch.findMany({
      where: { debateId },
      orderBy: { ref: "asc" },
      select: { ref: true, matchId: true, match: { select: { competition: { select: { sourceRef: true } }, odds: { where: { market: "1X2" }, select: { betclic: true } } } } },
    });
    // cotes enregistrées sans prix Betclic (avant son suivi) : rafraîchies même si elles sont récentes
    const missing = links.filter((l) => l.match.odds.length > 0 && l.match.odds.every((o) => o.betclic === null)).map((l) => l.match.competition.sourceRef);
    const oddsNote = await refreshOddsForAnalysis(links.map((l) => l.match.competition.sourceRef), now, missing).catch(() => "");
    await heartbeat(debateId);
    const { candidates, scanPosts, matchesIn } = await loadTable(debateId, now, { betclic: true });
    const rows = await db.match.findMany({
      where: { id: { in: links.map((l) => l.matchId) } },
      include: { homeTeam: true, awayTeam: true, competition: true, odds: { where: { betclic: { not: null } }, select: { id: true } } },
    });
    const facts = await Promise.all(links.map((l) => getMatchKeyFacts(l.matchId, now).catch(() => [])));
    const base = links.flatMap((l, i) => {
      const m = rows.find((r) => r.id === l.matchId);
      if (!m) return [];
      return [
        {
          ref: l.ref,
          matchId: m.id,
          label: `${m.homeTeam.name} – ${m.awayTeam.name}`,
          competition: m.competition.name,
          kickoff: m.kickoff.toISOString(),
          home: { name: m.homeTeam.name, shortName: m.homeTeam.shortName, crest: m.homeTeam.crestUrl },
          away: { name: m.awayTeam.name, shortName: m.awayTeam.shortName, crest: m.awayTeam.crestUrl },
          betclic: m.odds.length > 0,
          fiche: scanPosts.find((p) => p.matchId === m.id) ?? null,
          facts: facts[i]!.slice(0, 6).map((f) => f.text),
        },
      ];
    });
    const models = new Map(
      matchesIn
        .filter((m) => m.model)
        .map((m) => [m.ref, `${m.home} ${fmt(m.model!.lambdaHome)} but(s) attendu(s), ${m.away} ${fmt(m.model!.lambdaAway)}`]),
    );
    const news = await attachNewsToDebate(debateId, links.map((l) => ({ ref: l.ref, matchId: l.matchId })), now);
    const prompt = dossier(base, candidates, models, news.text, now);

    // un seul appel ; réponse mal formée redemandée (2 fois au plus), quota bref attendu une fois
    const engine = activeEngine().engine;
    const schema = analystSchemaFor(base.map((b) => b.ref), candidates.map((c) => c.ref));
    const rule = `\n\nRéponds pour les ${base.length} matchs, dans l'ordre (${base.map((b) => b.ref).join(", ")}) : un élément de « matchs » par match.`;
    let parsed: AnalystOutput | null = null;
    let lastError = "";
    let waited = false;
    for (let attempt = 0; attempt < 3 && !parsed; attempt++) {
      await heartbeat(debateId);
      try {
        const raw = await engine.completeJson({
          system: SYSTEM,
          prompt: attempt ? `${prompt}${rule}\n\n(Ta réponse précédente était invalide : ${lastError}. Respecte exactement le format.)` : prompt + rule,
          schema,
          temperature: attempt ? 0.2 : 0.4,
          attempt,
          maxTokens: 7000,
          timeoutMs: 60_000,
        });
        const r = AnalystOutput.safeParse(raw);
        // diagnostic : dernière réponse brute et modèle qui l'a produite (lisibles dans /api/health)
        const value = JSON.stringify({ at: new Date().toISOString(), debateId, model: lastServedModel(), promptChars: prompt.length, prompt, raw });
        await db.appState.upsert({ where: { key: "analyst-raw" }, create: { key: "analyst-raw", value }, update: { value } }).catch(() => {});
        if (r.success && r.data.matchs.length) parsed = r.data;
        else lastError = r.success ? "aucun match analysé" : r.error.issues.slice(0, 2).map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ");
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
    if (!parsed) throw new EngineError(`L'IA n'a pas produit d'analyse valide (${lastError}).`);

    const checked = checkAnalysis(parsed, candidates, base.map((b) => b.ref), Object.fromEntries(base.map((b) => [b.ref, b.label])));
    const byRef = new Map(checked.matches.map((m) => [m.ref, m]));
    const report: AnalystReport = {
      v: 1,
      resume: checked.resume,
      notes: [...checked.notes, ...(oddsNote ? [oddsNote] : [])],
      matches: base.map((b) => {
        const m = byRef.get(b.ref);
        const c = m?.pick ?? null;
        return {
          ...b,
          avis: m?.avis || "L'analyste n'a pas commenté ce match.",
          confiance: m?.confiance ?? "faible",
          raisons: m?.raisons ?? [],
          risque: m?.risque ?? "",
          pick: c ? { ref: c.ref, label: legPick(c.matchLabel, c.market, c.selection), market: c.market, selection: c.selection, odds: c.odds, p: c.pFinal, ev: c.ev, ok: !singleRefusal(c) } : null,
        };
      }),
    };

    const capital = await currentCapital();
    await db.$transaction([db.suggestion.deleteMany({ where: { debateId } }), db.debateMessage.deleteMany({ where: { debateId } })]);
    await db.debateMessage.create({
      data: { debateId, agentId: "CHAIRMAN", round: 1, stance: "ANALYSE", content: ANALYST_PREFIX + JSON.stringify(report) },
    });
    const leg = (c: Candidate, i: number) => ({
      matchId: c.matchId,
      matchLabel: c.matchLabel,
      competition: c.competition,
      market: c.market,
      selection: c.selection,
      odds: c.odds,
      bookmaker: "Betclic",
      winamax: c.winamax,
      estimatedProbability: c.pFinal,
      marketProb: c.pMarket,
      modelProb: c.pModel,
      position: i,
    });
    for (const s of checked.singles)
      await db.suggestion.create({
        data: {
          debateId,
          agentId: "CHAIRMAN",
          kind: "SINGLE",
          market: s.c.market,
          selection: s.c.selection,
          odds: s.c.odds,
          rationale: clip(`Simple — ${s.why || "Retenu par l'analyste."}`, 600),
          confidence: s.c.pFinal,
          status: "PROPOSED",
          risk: "CARTE",
          stake: kellyStake(s.c.pFinal, s.c.odds, capital),
          expectedValue: s.c.ev,
          support: JSON.stringify({ legs: [], relaxed: false, capital }),
          legs: { create: [leg(s.c, 0)] },
        },
      });
    for (const k of checked.combos)
      await db.suggestion.create({
        data: {
          debateId,
          agentId: "CHAIRMAN",
          kind: "COMBO",
          market: `Combiné ×${k.legs.length}`,
          selection: k.legs.map((l) => l.selection).join(" + "),
          odds: k.odds,
          rationale: clip(`Combiné de ${k.legs.length} — ${k.why || "Retenu par l'analyste."}`, 600),
          confidence: k.p,
          status: "PROPOSED",
          risk: comboTier(k.p),
          stake: kellyStake(k.p, k.odds, capital),
          expectedValue: k.ev,
          support: JSON.stringify({ legs: [], relaxed: false, capital }),
          legs: { create: k.legs.map(leg) },
        },
      });
    const value = [...checked.singles.map((s) => s.c.ev), ...checked.combos.map((k) => k.ev)].some((ev) => ev > 0);
    await db.debate.update({
      where: { id: debateId },
      data: {
        status: "CLOSED",
        verdict: value ? "OPPORTUNITY" : checked.singles.length || checked.combos.length ? "OPTIONS" : "NO_OPPORTUNITY",
        summary: checked.resume || null,
        finishedAt: new Date(),
        thinkingAgentId: null,
        error: null,
      },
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
