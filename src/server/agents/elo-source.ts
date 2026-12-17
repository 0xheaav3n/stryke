import "server-only";
import { db } from "@/server/db";
import { parseClubElo, type EloRow } from "./elo";

/**
 * Classement ClubElo du jour (api.clubelo.com, gratuit, sans clé), lu au plus une fois par jour et gardé en base :
 * si le site ne répond pas, le dernier classement de moins d'une semaine sert. Aucune erreur ne remonte : sans Elo,
 * le dossier l'indique simplement.
 */
const KEY = "clubelo";
const MAX_AGE_DAYS = 7;
let memo: { day: string; rows: EloRow[] } | null = null;
/** Après un échec, on ne réessaie pas avant 30 minutes (sinon chaque match du dossier attendrait le site). */
let failedAt = 0;
const RETRY_MS = 30 * 60_000;

const dayOf = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

let inflight: Promise<EloRow[]> | null = null;

export function clubEloRows(now = new Date()): Promise<EloRow[]> {
  // les dossiers d'un lot sont construits en parallèle : une seule lecture pour tous
  inflight ??= load(now).finally(() => (inflight = null));
  return inflight;
}

async function load(now: Date): Promise<EloRow[]> {
  const day = dayOf(now);
  if (memo?.day === day) return memo.rows;
  const saved = await db.appState.findUnique({ where: { key: KEY } }).catch(() => null);
  let cached: { day: string; rows: EloRow[] } | null = null;
  try {
    cached = saved ? (JSON.parse(saved.value) as { day: string; rows: EloRow[] }) : null;
  } catch {
    cached = null;
  }
  if (cached?.day === day && cached.rows.length) return (memo = cached).rows;
  const fallback = () => {
    const age = cached ? (Date.parse(day) - Date.parse(cached.day)) / 86400_000 : Infinity;
    return cached && age <= MAX_AGE_DAYS ? cached.rows : [];
  };
  if (Date.now() - failedAt < RETRY_MS) return fallback();
  for (const base of ["http://api.clubelo.com", "https://api.clubelo.com"]) {
    try {
      const res = await fetch(`${base}/${day}`, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
      if (!res.ok) continue;
      const rows = parseClubElo(await res.text()).filter((r) => r.level <= 2);
      if (rows.length < 100) continue;
      memo = { day, rows };
      const value = JSON.stringify(memo);
      await db.appState.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } }).catch(() => {});
      return rows;
    } catch {
      // site injoignable : on essaie l'autre adresse, puis le dernier classement gardé
    }
  }
  failedAt = Date.now();
  return fallback();
}
