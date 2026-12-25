import "server-only";
import { db } from "@/server/db";
import { pickPhoto, type SdbPlayer } from "@/features/players/photo-match";
import { seasonStart } from "./standings";

/**
 * Photos des joueurs : TheSportsDB (gratuit, clé de test publique, ≈ 30 requêtes par minute), une recherche par joueur,
 * gardée en base (table PlayerPhoto). Pas trouvée : nouvel essai après 30 jours.
 */
const API = "https://www.thesportsdb.com/api/v1/json/123/searchplayers.php";
const RETRY_MS = 30 * 86400_000;

export interface PhotoWanted {
  playerRef: string;
  name: string;
  team: string | null;
}

async function search(name: string): Promise<SdbPlayer[] | null> {
  try {
    const res = await fetch(`${API}?p=${encodeURIComponent(name.replace(/\s+/g, "_"))}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { player?: SdbPlayer[] | null };
    return data.player ?? [];
  } catch {
    return null;
  }
}

/** Photos déjà connues (base seulement, aucune requête externe) : pour afficher la page sans attendre. */
export async function knownPhotos(refs: string[]): Promise<Map<string, string>> {
  if (!refs.length) return new Map();
  const rows = await db.playerPhoto.findMany({ where: { playerRef: { in: refs }, url: { not: null } }, select: { playerRef: true, url: true } }).catch(() => []);
  return new Map(rows.map((r) => [r.playerRef, r.url!]));
}

/**
 * Photos connues des joueurs demandés ; les manquantes sont cherchées tout de suite (au plus `maxFetch`, dans le budget).
 * Une erreur de la source (limite atteinte) arrête les recherches sans rien enregistrer.
 */
export async function photosFor(list: PhotoWanted[], maxFetch = 4, budgetMs = 4000): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!list.length) return out;
  const rows = await db.playerPhoto.findMany({ where: { playerRef: { in: list.map((p) => p.playerRef) } } }).catch(() => null);
  // table absente ou base indisponible : pas de photos, la page s'affiche quand même
  if (!rows) return out;
  const known = new Map(rows.map((r) => [r.playerRef, r]));
  for (const r of rows) if (r.url) out.set(r.playerRef, r.url);
  const end = Date.now() + budgetMs;
  let fetched = 0;
  for (const p of list) {
    if (fetched >= maxFetch || Date.now() > end) break;
    const k = known.get(p.playerRef);
    if (k && (k.url || Date.now() - k.checkedAt.getTime() < RETRY_MS)) continue;
    const results = await search(p.name);
    fetched++;
    if (!results) break;
    const url = pickPhoto(results, p.name, p.team);
    await db.playerPhoto.upsert({ where: { playerRef: p.playerRef }, create: { playerRef: p.playerRef, url, checkedAt: new Date() }, update: { url, checkedAt: new Date() } }).catch(() => {});
    if (url) out.set(p.playerRef, url);
  }
  return out;
}

/** Mise à jour automatique : photos des joueurs les plus utilisés de la saison qui n'en ont pas encore. */
export async function photoBackfillStep(now = new Date(), max = 3): Promise<number> {
  const done = new Set((await db.playerPhoto.findMany({ select: { playerRef: true } })).map((r) => r.playerRef));
  const top = await db.playerMatchStat.groupBy({
    by: ["playerRef"],
    where: { match: { isDemo: false, kickoff: { gte: seasonStart(now) } } },
    _sum: { goals: true, assists: true },
    _count: { _all: true },
    orderBy: { _count: { playerRef: "desc" } },
    take: 400,
  });
  const todo = top.filter((t) => !done.has(t.playerRef)).slice(0, max);
  if (!todo.length) return 0;
  const info = await db.playerMatchStat.findMany({
    where: { playerRef: { in: todo.map((t) => t.playerRef) } },
    orderBy: { match: { kickoff: "desc" } },
    select: { playerRef: true, name: true, teamId: true },
  });
  const latest = new Map<string, { name: string; teamId: string }>();
  for (const i of info) if (!latest.has(i.playerRef)) latest.set(i.playerRef, i);
  const teams = new Map((await db.team.findMany({ where: { id: { in: [...latest.values()].map((l) => l.teamId) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  const found = await photosFor(
    todo.map((t) => ({ playerRef: t.playerRef, name: latest.get(t.playerRef)?.name ?? "", team: teams.get(latest.get(t.playerRef)?.teamId ?? "") ?? null })).filter((p) => p.name),
    max,
    4000,
  );
  return found.size;
}
