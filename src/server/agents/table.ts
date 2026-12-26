import "server-only";
import { db } from "@/server/db";
import { LAB_TAG, invalidateTag } from "@/server/cache";
import { refreshOddsForAnalysis } from "@/server/data-sources/auto-refresh";
import { attachNewsToDebate } from "@/server/news/agent-news";
import { legPick } from "@/features/bankroll/combo";
import { activeEngine, activeEngineId } from "./engines";
import { EngineError, EngineParseError, EngineRateLimitError } from "./engines/errors";
import { loadTable } from "./orchestrator";
import { buildMatchDossier, reportBet } from "./analyst-dossier";
import { ANALYST_PREFIX, VOICE_IDS, type AnalystReportV3, type ReportBet, type TableMatch, type TableVoice } from "./analyst-report";
import { TABLE_BATCH, TableOutput, catalogueOf, checkTable, fallbackPick, menuOf, priceOf, tableSchemaFor } from "./table-core";
import { plainPick } from "./plain";
import { compatible } from "./catalogue";
import { capConfidence } from "./cross-league";
import type { Candidate } from "./quant-engine";

/** Réglages et avancement d'une analyse de la table, gardés dans `Debate.state`. */
export interface TableState {
  v: 3;
  kind: "daily" | "match";
  idea?: { market: string; selection: string } | null;
  /** l'idée de l'utilisateur telle que les bookmakers la cotent (analyse d'un match) */
  ideaBet?: ReportBet | null;
  /** cotes rafraîchies (première étape) */
  oddsAt?: string;
  oddsNote?: string;
  /** matchs déjà passés à la table, par référence M# */
  done?: Record<string, TableMatch>;
  notes?: string[];
}

export type TableStep = { status: "done" | "busy" | "error"; error?: string; progress?: { done: number; total: number }; partial?: TableMatch[] };

const SYSTEM = `Tu animes la table des consultants de Stryke, une application d'analyse de football. Tu prépares la décision de Clément ; c'est lui qui décide.
Chaque dossier commence par le bloc 00 (comparaison inter-championnats : force des clubs sur une échelle commune, contexte de la compétition, incertitude), à lire avant tout, puis suit l'ossature Stryke : modules 01 à 12 (performance collective, tactique, joueurs, forme, contexte des clubs, contexte du match, confrontations, coups de pied arrêtés, analyse temporelle, scénarios, marchés, cotes), chacun avec sa fiabilité entre crochets.
Pour chaque match, propose LE pronostic le plus sensé, comme un vrai connaisseur, en croisant les modules : enjeu, forme, domicile et extérieur, calendrier, styles, confrontations. Les chiffres éclairent, ils ne décident pas seuls : ne rejette jamais un pronostic logique au seul motif que la cote est un peu basse, et ne choisis pas un pari absurde parce que sa cote est belle.
Règles absolues :
1. Aucun fait inventé : un module « Indisponible » reste inconnu, ne le comble jamais par une supposition (blessures, système de jeu, arbitre, météo…).
2. Chaque chiffre est copié EXACTEMENT du dossier de CE match, au plus un par phrase ; une phrase avec un chiffre absent du dossier est supprimée.
3. « pari » est LE pronostic principal : un code C# de CE match, n'importe quel marché. Vide seulement si aucun pari n'est listé.
   « autres » : 0 à 2 pronostics de plus, d'AUTRES marchés, seulement si l'opportunité est réelle (au plus 3 par match en tout). Jamais contradictoires avec le principal, jamais la même idée déclinée (pas « victoire » puis « victoire ou nul »). Liste vide si rien ne s'impose.
   Étudie tout le catalogue du match (résultat, mi-temps, buts, buts des équipes, scores et écarts, combinés du match) avant de choisir. Un pari « pas de cote relevée » est valable : Clément vérifiera la cote chez son bookmaker.
4. Pondère selon la fiabilité : « Confirmé » et « Fiable » pèsent, « Probable » nuance, « Non vérifié » et « Incertain » ne fondent jamais un pronostic. Les confrontations directes pèsent peu. Petit échantillon (moins de 5 matchs) : prudence. Ne compte pas deux fois le même facteur.
Pour chaque match :
- confiance : « forte » si les modules fiables convergent, « moyenne » s'il reste un doute sérieux, « faible » si le match est très ouvert ou si des modules importants sont indisponibles.
- scout : le terrain (modules 03, 05, 06 : joueurs, contexte des clubs, enjeu et calendrier), en une phrase simple.
- atlas : les statistiques (modules 01, 04, 07, 08, 09), en une phrase simple.
- ghost : le scénario qui ferait perdre ton pronostic (module 10), une phrase honnête et concrète.
- oracle : la décision en une phrase, sans chiffre : le pronostic et pourquoi il l'emporte malgré l'objection.
Style : français courant, au plus 22 mots par phrase, lisible sur un téléphone. Aucun sigle : écris « occasions créées » plutôt que xG. Aucun code C# ou M# dans les phrases.`;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const VOICE_ORDER = new Map(VOICE_IDS.map((id, i) => [id, i]));

async function save(debateId: string, state: TableState, release = true) {
  await db.debate.update({ where: { id: debateId }, data: { state: JSON.stringify(state), ...(release ? { heartbeatAt: null } : {}) } });
}

/**
 * Une étape d'une analyse de la table (appelée en boucle par la page) : d'abord les cotes, puis un lot de matchs par
 * appel, enfin la publication du billet d'analyse. Chaque étape tient en une requête courte et reprend où la
 * précédente s'est arrêtée.
 */
export async function runTableStep(debateId: string, state: TableState): Promise<TableStep> {
  const now = new Date();
  const links = await db.debateMatch.findMany({
    where: { debateId },
    orderBy: { id: "asc" },
    select: { ref: true, matchId: true, match: { select: { competition: { select: { sourceRef: true } } } } },
  });
  const total = links.length;
  const done = state.done ?? {};

  // 1. cotes à jour pour toutes les compétitions du jour (une fois)
  if (!state.oddsAt) {
    const note = await refreshOddsForAnalysis([...new Set(links.map((l) => l.match.competition.sourceRef))], now).catch(() => "");
    await save(debateId, { ...state, oddsAt: now.toISOString(), oddsNote: note || undefined, done });
    return { status: "busy", progress: { done: 0, total } };
  }

  // 2. un lot de matchs à la table
  const pending = links.filter((l) => !done[l.ref]);
  if (pending.length) {
    // Claude réfléchit avant de répondre : un match par appel pour tenir dans le temps d'une étape (2 min)
    const batch = pending.slice(0, activeEngineId() === "CLAUDE" ? 1 : TABLE_BATCH);
    const made = await tableBatch(debateId, batch, state, now);
    if ("wait" in made) {
      await save(debateId, state);
      return { status: "busy", progress: { done: total - pending.length, total } };
    }
    const next: TableState = { ...state, done: { ...done, ...Object.fromEntries(made.matches.map((m) => [m.ref, m])) }, notes: [...(state.notes ?? []), ...made.notes] };
    await save(debateId, next);
    return { status: "busy", progress: { done: total - pending.length + batch.length, total }, partial: made.matches };
  }

  // 3. publication
  await publish(debateId, links.map((l) => l.ref), state, now);
  return { status: "done", progress: { done: total, total } };
}

async function tableBatch(
  debateId: string,
  batch: { ref: string; matchId: string }[],
  state: TableState,
  now: Date,
): Promise<{ matches: TableMatch[]; notes: string[] } | { wait: true }> {
  const { candidates, matchesIn, curves } = await loadTable(batch, now);
  const ordered = batch.map((b) => matchesIn.find((m) => m.ref === b.ref)).filter((m): m is NonNullable<typeof m> => !!m);
  const menus = new Map(ordered.map((m) => [m.ref, menuOf(candidates, m.ref)]));
  // idée de l'utilisateur (analyse d'un match) : toujours présentée à la table
  const m0 = ordered[0];
  const ideaCand =
    state.kind === "match" && state.idea && m0 ? (candidates.find((c) => c.matchRef === m0.ref && c.market === state.idea!.market && c.selection === state.idea!.selection) ?? null) : null;
  if (ideaCand && m0 && !menus.get(m0.ref)!.includes(ideaCand)) menus.get(m0.ref)!.push(ideaCand);
  // catalogue : toutes les probabilités d'avant-match, et des options sans cote à côté des paris cotés
  let nextRef = Math.max(0, ...candidates.map((c) => Number(c.ref.slice(1)) || 0)) + 1;
  const cats = new Map<string, ReturnType<typeof catalogueOf>>();
  for (const m of ordered) {
    const cat = catalogueOf(m, candidates, nextRef, curves);
    if (cat) {
      nextRef += cat.options.length;
      menus.get(m.ref)!.push(...cat.options);
    }
    cats.set(m.ref, cat);
  }
  const ideaText = state.kind === "match" && state.idea && m0 ? `${legPick(m0.label, state.idea.market, state.idea.selection)}${ideaCand ? ` (pari ${ideaCand.ref})` : " : pas de cote disponible"}. L'oracle dit clairement si cette idée tient.` : null;

  const built = await Promise.all(ordered.map((m) => buildMatchDossier(m, menus.get(m.ref)!, now, m === m0 ? ideaText : null, { table: true, catalogue: cats.get(m.ref)?.lines })));
  const news = await attachNewsToDebate(debateId, batch, now).catch(() => ({ text: "" }));
  const sections = Object.fromEntries(ordered.map((m, i) => [m.ref, `${built[i]!.text}\n${news.text}`]));
  const labels = Object.fromEntries(ordered.map((m) => [m.ref, m.label]));
  const quotes = await db.oddsQuote.findMany({ where: { matchId: { in: ordered.map((m) => m.id) } }, select: { matchId: true, market: true, selection: true, fetchedAt: true } });
  const rb = (c: Candidate) => reportBet(c, quotes.find((q) => q.matchId === c.matchId && q.market === c.market && q.selection === c.selection)?.fetchedAt ?? null);
  if (ideaCand) state.ideaBet = rb(ideaCand);
  const teams = await db.match.findMany({ where: { id: { in: ordered.map((m) => m.id) } }, select: { id: true, homeTeam: true, awayTeam: true } });

  // l'IA ne reçoit que les matchs qui ont des paris à discuter
  const asked = ordered.filter((m) => menus.get(m.ref)!.length);
  let checked: ReturnType<typeof checkTable> = [];
  const notes: string[] = [];
  if (asked.length) {
    const prompt = [
      `TABLE DU ${now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" })} — ${asked.length} match${asked.length > 1 ? "s" : ""}. « Nos chiffres » = probabilité du marché (marge retirée), la plus fiable sur 8 000 matchs passés ; le modèle de buts et l'Elo sont des seconds avis ; le catalogue vient d'une grille de scores calée sur les cotes.`,
      ...asked.map((m) => sections[m.ref]!.replace(`\n${news.text}`, "")),
      clip(news.text.trim(), 2000),
      `Réponds pour les ${asked.length} matchs (${asked.map((m) => m.ref).join(", ")}), un élément de « matchs » chacun.`,
    ].join("\n\n");
    const schema = tableSchemaFor(asked.map((m) => m.ref), asked.flatMap((m) => menus.get(m.ref)!.map((c) => c.ref)));
    const engine = activeEngine().engine;
    let lastError = "";
    for (let attempt = 0; attempt < 2 && !checked.length; attempt++) {
      try {
        await db.debate.update({ where: { id: debateId }, data: { heartbeatAt: new Date() } });
        const raw = await engine.completeJson({
          system: SYSTEM,
          prompt: lastError ? `${prompt}\n\n(Réponse précédente invalide : ${lastError}. Respecte exactement le format.)` : prompt,
          schema,
          temperature: 0.35,
          attempt,
          maxTokens: 3000,
          timeoutMs: 50_000,
        });
        const r = TableOutput.safeParse(raw);
        if (r.success) checked = checkTable(r.data, new Map(asked.map((m) => [m.ref, menus.get(m.ref)!])), { labels, sections });
        if (!checked.length) lastError = r.success ? "aucun match" : r.error.issues[0]?.message ?? "format";
      } catch (e) {
        // quota court : on attend la prochaine étape ; quota long ou panne : repli calculé pour ce lot
        if (e instanceof EngineRateLimitError && e.waitSeconds <= 90) return { wait: true };
        if (e instanceof EngineParseError) {
          lastError = e.message;
          continue;
        }
        notes.push(e instanceof EngineRateLimitError ? "Quota de l'IA atteint : certains matchs ont un pronostic calculé, sans la discussion." : `IA indisponible sur un lot : ${e instanceof EngineError ? e.message : "erreur"}.`);
        break;
      }
    }
    const dropped = checked.reduce((a, c) => a + c.dropped, 0);
    if (dropped) notes.push(`${dropped} phrase${dropped > 1 ? "s" : ""} retirée${dropped > 1 ? "s" : ""} : chiffre absent du dossier.`);
  }

  const matches: TableMatch[] = ordered.map((m, k) => {
    const c = checked.find((x) => x.ref === m.ref);
    const menu = menus.get(m.ref)!;
    const chosen = c?.pick ?? null;
    const pick = chosen ?? fallbackPick(menu) ?? null;
    const fallback = !chosen && !!pick;
    const price = pick ? priceOf(pick) : null;
    const voices: TableVoice[] = [...(c?.voices ?? [])];
    voices.push({ id: "QUANT", text: price ? price.text : "Pas de cote française disponible pour ce match : rien à évaluer." });
    if (fallback) voices.push({ id: "CHAIRMAN", text: `Pronostic de repli, choisi par l'application : ${plainPick(pick!)}, le résultat le plus probable à une cote raisonnable.` });
    voices.sort((a, b) => VOICE_ORDER.get(a.id)! - VOICE_ORDER.get(b.id)!);
    const t = teams.find((x) => x.id === m.id);
    const cat = cats.get(m.ref);
    // garde-fou : ni option contradictoire avec le principal, ni simple variante de lui (ni entre elles)
    const kept: Candidate[] = [];
    for (const x of c?.extras ?? [])
      if (!cat || !pick || [pick, ...kept].every((y) => compatible(cat.lambdas.home, cat.lambdas.away, y, x))) kept.push(x);
    const extras = kept.map((x) => {
      const pr = priceOf(x);
      return { pick: rb(x), price: pr.tag, text: pr.text };
    });
    return {
      ref: m.ref,
      matchId: m.id,
      label: m.label,
      competition: m.competition,
      kickoff: m.kickoff.toISOString(),
      home: { name: m.home, shortName: t?.homeTeam.shortName ?? m.home, crest: t?.homeTeam.crestUrl ?? null },
      away: { name: m.away, shortName: t?.awayTeam.shortName ?? m.away, crest: t?.awayTeam.crestUrl ?? null },
      pick: pick ? rb(pick) : null,
      confiance: fallback ? "faible" : capConfidence(c?.confiance ?? "faible", m.cross?.unc.confidence ?? null),
      price: price?.tag ?? null,
      voices,
      fallback,
      data: built[k]!.data,
      extras,
      ...(cat ? { catalogue: cat.families, lambdas: cat.lambdas } : {}),
    };
  });
  // un match de la table introuvable (supprimé entre-temps) : on le note pour ne pas boucler
  for (const b of batch)
    if (!matches.some((m) => m.ref === b.ref))
      matches.push({ ref: b.ref, matchId: b.matchId, label: "Match indisponible", competition: "", kickoff: now.toISOString(), home: { name: "?", shortName: "?", crest: null }, away: { name: "?", shortName: "?", crest: null }, pick: null, confiance: "faible", price: null, voices: [], fallback: false, data: [] });
  return { matches, notes };
}

async function publish(debateId: string, refs: string[], state: TableState, now: Date) {
  const done = state.done ?? {};
  const matches = refs.map((r) => done[r]).filter((m): m is TableMatch => !!m && m.label !== "Match indisponible");
  const n = (c: string) => matches.filter((m) => m.pick && m.confiance === c).length;
  const withPick = matches.filter((m) => m.pick).length;
  const resume =
    state.kind === "match"
      ? (matches[0]?.voices.find((v) => v.id === "CHAIRMAN")?.text ?? "")
      : `${matches.length} match${matches.length > 1 ? "s" : ""} passé${matches.length > 1 ? "s" : ""} à la table, ${withPick} pronostic${withPick > 1 ? "s" : ""} : ${n("forte")} en confiance forte, ${n("moyenne")} moyenne, ${n("faible")} faible. À toi de choisir.`;
  const m0 = matches[0];
  const idea =
    state.kind === "match" && state.idea && m0
      ? {
          label: legPick(m0.label, state.idea.market, state.idea.selection),
          bet: state.ideaBet ?? null,
          avis: m0.voices.find((v) => v.id === "CHAIRMAN")?.text ?? "",
        }
      : null;
  const report: AnalystReportV3 = { v: 3, kind: state.kind, createdAt: now.toISOString(), resume, idea, matches, notes: [...(state.oddsNote ? [state.oddsNote] : []), ...new Set(state.notes ?? [])] };

  await db.$transaction([db.suggestion.deleteMany({ where: { debateId } }), db.debateMessage.deleteMany({ where: { debateId } })]);
  await db.debateMessage.create({ data: { debateId, agentId: "CHAIRMAN", round: 1, stance: "ANALYSE", content: ANALYST_PREFIX + JSON.stringify(report) } });
  // chaque pronostic est suivi (bilan, cote de clôture) ; aucune mise n'est imposée
  for (const m of matches) {
    const picks = [...(m.pick ? [{ p: m.pick, extra: false }] : []), ...(m.extras ?? []).map((x) => ({ p: x.pick, extra: true }))];
    if (!picks.length) continue;
    const match = await db.match.findUnique({ where: { id: m.matchId }, select: { competition: { select: { name: true } } } });
    for (const { p, extra } of picks)
      await db.suggestion.create({
        data: {
          debateId,
          agentId: "CHAIRMAN",
          kind: "SINGLE",
          market: p.market,
          selection: p.selection,
          odds: p.odds,
          rationale: clip(extra ? `Autre option de la table : ${p.label}.` : (m.voices.find((v) => v.id === "CHAIRMAN")?.text ?? "Pronostic de la table."), 600),
          confidence: p.p,
          status: "PROPOSED",
          risk: "PRONO",
          stake: null,
          expectedValue: p.ev,
          support: JSON.stringify({ legs: [], confiance: m.confiance, price: m.price, extra, unpriced: !!p.unpriced }),
          legs: {
            create: [
              {
                matchId: m.matchId,
                matchLabel: m.label,
                competition: match?.competition.name ?? m.competition,
                market: p.market,
                selection: p.selection,
                odds: p.odds,
                bookmaker: p.bookmaker,
                estimatedProbability: p.p,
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
    data: { status: "CLOSED", verdict: "PRONOS", summary: resume || null, finishedAt: new Date(), thinkingAgentId: null, error: null, heartbeatAt: null },
  });
  invalidateTag(LAB_TAG);
}
