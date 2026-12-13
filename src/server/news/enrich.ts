import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { ollamaEngine, ollamaStatus } from "@/server/agents/engines/ollama";
import { CATEGORY_IDS, NEWS_CATEGORIES, norm } from "./categories";
import { appearsIn } from "./linking";

/**
 * Enrichissement par le modèle local : catégorie, joueurs / entraîneurs / compétitions et résumé.
 * Le modèle ne voit que le titre et l'extrait fournis par le flux. Toute entité absente du texte est rejetée,
 * tout résumé contenant un nom propre absent du texte est rejeté (l'extrait du flux reste affiché).
 */
const Out = z.object({
  category: z.enum(CATEGORY_IDS),
  players: z.array(z.string().min(2).max(60)).max(8),
  coaches: z.array(z.string().min(2).max(60)).max(4),
  competitions: z.array(z.string().min(2).max(60)).max(4),
  summary: z.string().max(400),
});

const SYSTEM = `Tu classes des actualités football. Tu ne connais RIEN d'autre que le texte fourni.
Règles : n'ajoute aucun fait, aucun nom, aucun chiffre absent du texte. Une rumeur reste une rumeur (« selon », « pourrait »).
Catégories possibles : ${NEWS_CATEGORIES.map((c) => `${c.id} (${c.label})`).join(", ")}.
players / coaches / competitions : uniquement des noms écrits tels quels dans le texte ; liste vide si aucun.
summary : une phrase en français, fidèle au texte, 280 caractères maximum ; vide si le texte est trop pauvre.`;

/** Noms propres (majuscule hors début de phrase) absents du texte source. */
export function unsupportedProperNouns(summary: string, source: string): string[] {
  const src = norm(source);
  const words = summary.split(/\s+/);
  const out: string[] = [];
  words.forEach((w, i) => {
    const clean = w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    const sentenceStart = i === 0 || /[.!?:»]$/.test(words[i - 1]);
    if (clean.length >= 3 && /^\p{Lu}/u.test(clean) && !sentenceStart && !src.includes(` ${norm(clean).trim()} `)) out.push(clean);
  });
  return out;
}

export async function enrichPending(limit = 6) {
  if (!(await ollamaStatus()).ready) return { enriched: 0, skipped: "Ollama indisponible" };
  if (await db.debate.count({ where: { status: "RUNNING" } })) return { enriched: 0, skipped: "débat en cours (modèle occupé)" };
  // Priorité aux actualités rattachées à un club connu, plus récentes d'abord.
  const rows = await db.newsArticle.findMany({
    where: { classifiedBy: "RULES", entities: { some: { kind: "CLUB" } } },
    orderBy: [{ publishedAt: "desc" }],
    take: limit,
  });
  let enriched = 0;
  for (const a of rows) {
    const text = `${a.title}\n${a.excerpt ?? ""}`;
    let parsed: z.infer<typeof Out>;
    try {
      const raw = await ollamaEngine.completeJson({ system: SYSTEM, prompt: `Texte (${a.language}) :\n${text}`, schema: z.toJSONSchema(Out), temperature: 0.1 });
      parsed = Out.parse(raw);
    } catch {
      await db.newsArticle.update({ where: { id: a.id }, data: { classifiedBy: "RULES_ONLY" } }); // ne pas réessayer en boucle
      continue;
    }
    const keep = (names: string[]) => [...new Set(names.map((n) => n.trim()))].filter((n) => appearsIn(n, text));
    const entities = [
      ...keep(parsed.players).map((name) => ({ kind: "PLAYER", name })),
      ...keep(parsed.coaches).map((name) => ({ kind: "COACH", name })),
      ...keep(parsed.competitions).map((name) => ({ kind: "COMPETITION", name })),
    ];
    const summary = parsed.summary.trim();
    const summaryOk = summary.length >= 20 && unsupportedProperNouns(summary, text).length === 0;
    await db.$transaction([
      db.newsEntity.deleteMany({ where: { articleId: a.id, extractedBy: "OLLAMA" } }),
      db.newsEntity.createMany({ data: entities.map((e) => ({ articleId: a.id, ...e, extractedBy: "OLLAMA", confidence: 0.7 })) }),
      db.newsArticle.update({
        where: { id: a.id },
        data: {
          // Les règles priment quand elles ont reconnu une expression précise ; le modèle tranche les cas « autre ».
          ...(a.categoryId === "GENERAL" || a.categoryId === parsed.category ? { categoryId: parsed.category } : {}),
          classifiedBy: "OLLAMA",
          classifiedAt: new Date(),
          ...(summaryOk ? { summary, summaryBy: "OLLAMA" } : {}),
        },
      }),
    ]);
    enriched++;
  }
  return { enriched };
}
