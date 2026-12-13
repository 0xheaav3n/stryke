import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { activeEngine, activeEngineStatus } from "@/server/agents/engines";
import { EngineRateLimitError } from "@/server/agents/engines/errors";
import { categoryWeight } from "./categories";

/**
 * « L'essentiel » : les informations utiles des dernières 48 h, réécrites en points courts par l'IA
 * à partir des titres et extraits collectés UNIQUEMENT. Chaque point reste rattaché à son article
 * (source, date, lien) ; un point sans article valide est écarté par l'application.
 */

const KEY = "news-digest";
export const DIGEST_KINDS = ["ABSENCE", "RETOUR", "COMPO", "MERCATO", "FORME", "CONTEXTE"] as const;
export type DigestKind = (typeof DIGEST_KINDS)[number];

export interface DigestItem {
  kind: DigestKind;
  team: string;
  text: string;
  articleId: string;
  source: string;
  url: string;
  publishedAt: string | null;
  teamIds: string[];
}
/** Incrémenté quand les règles changent : le résumé est alors refait sans attendre. */
const DIGEST_VERSION = 3;

export interface Digest {
  v?: number;
  generatedAt: string;
  basedOn: number;
  items: DigestItem[];
}

const OutSchema = z.object({
  items: z
    .array(
      z.object({
        ref: z.string(),
        kind: z.enum(DIGEST_KINDS).catch("CONTEXTE"),
        team: z.string().trim().max(60),
        text: z.string().trim().min(8).max(200),
      }),
    )
    .max(14),
});

const jsonSchema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        properties: {
          ref: { type: "string", description: "Référence de l'article source : A1, A2…" },
          kind: { type: "string", enum: [...DIGEST_KINDS] },
          team: { type: "string", maxLength: 60, description: "Club concerné" },
          text: { type: "string", maxLength: 160, description: "Le fait, en une phrase courte et concrète (12 à 20 mots)." },
        },
        required: ["ref", "kind", "team", "text"],
      },
    },
  },
  required: ["items"],
};

const SYSTEM = `Tu rédiges « L'essentiel » d'une application de football pour un parieur pressé.
À partir de la liste d'articles (titre + extrait), retiens 6 à 12 faits concrets et utiles avant un match : blessures, absences, retours, compositions, suspensions, changements d'entraîneur, forme, transferts importants.
Règles impératives :
- Chaque point reprend UNIQUEMENT ce que dit l'article cité (ref A#). N'ajoute aucun nom, chiffre ou durée absent du titre ou de l'extrait.
- Une rumeur reste une rumeur : écris « selon <média> » ou « pourrait ».
- Une phrase courte, TOUJOURS en français (traduis les articles en anglais ou en espagnol), sans jargon. Pas de doublon : un même fait ne figure qu'une fois.
- « team » = le club concerné, tel qu'indiqué dans « clubs : » de l'article cité. Si l'article ne précise pas le club du fait, ignore-le.
- Varie : au plus 2 points par club, et couvre plusieurs clubs et championnats.
- « team » = le club que le fait concerne directement (ex. un joueur de l'OM qui revient → l'OM, même si l'article parle du match contre Lyon).
- Uniquement des faits concrets (qui est absent, qui revient, qui joue, qui signe, résultat marquant). Ignore les opinions, chroniques et titres vagues.
- Ignore les articles sans intérêt sportif (vidéos, jeux, publicité, autres sports).
Réponds uniquement au format JSON demandé.`;

export async function getDigest(): Promise<Digest | null> {
  const row = await db.appState.findUnique({ where: { key: KEY } });
  if (!row) return null;
  try {
    return JSON.parse(row.value) as Digest;
  } catch {
    return null;
  }
}

/** Reconstruit le résumé si de nouveaux articles sont arrivés et qu'il date de plus de `minAgeMs` (2 h : économise le quota gratuit). Renvoie true si mis à jour. */
export async function refreshDigest(minAgeMs = 2 * 60 * 60_000): Promise<boolean> {
  const status = await activeEngineStatus();
  if (!status.ready) return false;
  const now = new Date();
  const since = new Date(now.getTime() - 48 * 3600_000);
  const prev = await getDigest();
  const latest = await db.newsArticle.findFirst({ where: { classifiedBy: { not: null } }, orderBy: { fetchedAt: "desc" }, select: { fetchedAt: true } });
  if (!latest) return false;
  if (prev && prev.v === DIGEST_VERSION && (latest.fetchedAt <= new Date(prev.generatedAt) || now.getTime() - new Date(prev.generatedAt).getTime() < minAgeMs)) return false;

  const rows = await db.newsArticle.findMany({
    where: { mediaType: "ARTICLE", OR: [{ publishedAt: { gte: since } }, { publishedAt: null, fetchedAt: { gte: since } }] },
    orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }],
    take: 120,
    select: { id: true, title: true, excerpt: true, categoryId: true, confirmation: true, publishedAt: true, canonicalUrl: true, source: { select: { name: true } }, entities: { select: { teamId: true, team: { select: { name: true } } } } },
  });
  // priorité aux articles qui touchent un club suivi et ont un effet sportif (blessure, compo…)
  const scored = rows
    .map((r) => ({ r, score: (r.entities.some((e) => e.teamId) ? 2 : 0) + categoryWeight(r.categoryId) + (r.confirmation <= "C" ? 1 : 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 45);
  if (!scored.length) return false;
  const refs = new Map(scored.map((x, i) => [`A${i + 1}`, x.r]));
  const prompt = [...refs.entries()]
    .map(([ref, a]) => {
      const clubs = [...new Set(a.entities.flatMap((e) => (e.team ? [e.team.name] : [])))].join(", ");
      return `${ref} [${a.source.name}${clubs ? ` · clubs : ${clubs}` : ""}] ${a.title}${a.excerpt ? ` — ${a.excerpt.slice(0, 220)}` : ""}`;
    })
    .join("\n");

  let raw: unknown;
  try {
    raw = await activeEngine().engine.completeJson({ system: SYSTEM, prompt: `ARTICLES (48 dernières heures) :\n${prompt}`, schema: jsonSchema, temperature: 0.2, light: true });
  } catch (e) {
    if (e instanceof EngineRateLimitError) return false;
    throw e;
  }
  const parsed = OutSchema.safeParse(raw);
  if (!parsed.success) return false;
  const seen = new Set<string>();
  const items: DigestItem[] = [];
  for (const it of parsed.data.items) {
    const a = refs.get(it.ref.trim().toUpperCase());
    if (!a) continue; // point sans article réel : écarté
    // le club du point doit être l'un de ceux que l'article cite (pas de fait attribué au mauvais club)
    const clubs = a.entities.flatMap((e) => (e.team ? [e.team.name] : []));
    const t = fold(it.team);
    const club = clubs.find((c) => fold(c).includes(t) || t.includes(fold(c)) || significant(c).has(t.split(" ")[0] ?? ""));
    if (!club) continue;
    // variété : un point par article, deux par club
    if (items.some((p) => p.articleId === a.id) || items.filter((p) => p.team === club).length >= 2) continue;
    const key = `${it.team.toLowerCase()}|${it.text.toLowerCase().slice(0, 40)}`;
    if (seen.has(key)) continue;
    // même fait repris par deux médias : même club, même type, au moins 3 mots significatifs en commun
    const words = significant(it.text);
    if (items.some((p) => p.kind === it.kind && p.team.toLowerCase() === it.team.toLowerCase() && [...significant(p.text)].filter((w) => words.has(w)).length >= 3)) continue;
    seen.add(key);
    items.push({
      kind: it.kind,
      team: club,
      text: it.text,
      articleId: a.id,
      source: a.source.name,
      url: a.canonicalUrl,
      publishedAt: a.publishedAt?.toISOString() ?? null,
      teamIds: [...new Set(a.entities.flatMap((e) => (e.teamId ? [e.teamId] : [])))],
    });
  }
  const digest: Digest = { v: DIGEST_VERSION, generatedAt: now.toISOString(), basedOn: scored.length, items };
  const value = JSON.stringify(digest);
  await db.appState.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
  return true;
}

const significant = (t: string) => new Set(t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 4));

const fold = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
