import { isAuthenticated } from "@/server/auth/guard";
import { connection } from "next/server";
import { db } from "@/server/db";
import { dbConfig } from "@/server/db-url";
import { isServerless } from "@/server/runtime";

/**
 * Diagnostic (connexion requise) : base utilisée, tables, clés présentes (jamais leurs valeurs).
 * `?probe=N` attend N secondes pour mesurer la durée maximale d'une requête chez l'hébergeur.
 */
export async function GET(req: Request) {
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  await connection();
  const probe = Math.min(60, Math.max(0, Number(new URL(req.url).searchParams.get("probe") ?? 0) || 0));
  if (probe) {
    const t0 = Date.now();
    await new Promise((r) => setTimeout(r, probe * 1000));
    return Response.json({ probe, waitedMs: Date.now() - t0 });
  }
  const cfg = dbConfig();
  const has = (k: string) => Boolean(process.env[k]?.trim());
  let database: Record<string, unknown>;
  const t0 = Date.now();
  try {
    const [matches, odds, teams, agents, migrations] = await Promise.all([
      db.match.count(),
      db.oddsQuote.count(),
      db.team.count(),
      db.agent.count(),
      db.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*) AS n FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`),
    ]);
    // données du Lab : listes de buteurs (nombre de joueurs ou erreur) et cotes des marchés étendus
    const lists = await db.appState.findMany({ where: { key: { startsWith: "scorers:" } } });
    const scorers = Object.fromEntries(
      lists.map((l) => {
        try {
          const j = JSON.parse(l.value) as { rows?: unknown[]; error?: string };
          return [l.key.slice(8), j.error ?? j.rows?.length ?? 0];
        } catch {
          return [l.key.slice(8), "illisible"];
        }
      }),
    );
    const extended = Object.fromEntries((await db.oddsQuote.groupBy({ by: ["market"], where: { market: { in: ["Buteur", "Double chance", "Les deux équipes marquent"] } }, _count: true })).map((g) => [g.market, g._count]));
    // mise à jour automatique : avancement du calendrier, dernières cotes par compétition, crédits (aucune clé)
    const rs = await db.appState.findUnique({ where: { key: "auto-refresh" } });
    const r = rs ? (JSON.parse(rs.value) as { liveAt?: string; calendar?: { idx: number; steps: { kind: string; code?: string }[]; startedAt: string; completedAt: string | null } | null; oddsAt?: Record<string, string>; oddsRemaining?: number | null; lastError?: string | null }) : null;
    const refresh = r && {
      liveAt: r.liveAt,
      calendar: r.calendar && { idx: r.calendar.idx, total: r.calendar.steps.length, next: r.calendar.steps[r.calendar.idx] ?? null, startedAt: r.calendar.startedAt, completedAt: r.calendar.completedAt },
      oddsAt: r.oddsAt,
      oddsRemaining: r.oddsRemaining,
      lastError: r.lastError,
    };
    // analyste du Lab : cotes Betclic en base, et dernière réponse brute de l'IA (`?analyst=1`, pour diagnostic)
    const betclic = Object.fromEntries((await db.oddsQuote.groupBy({ by: ["market"], where: { betclic: { not: null } }, _count: true })).map((g) => [g.market, g._count]));
    const raw = new URL(req.url).searchParams.get("analyst") ? await db.appState.findUnique({ where: { key: "analyst-raw" } }) : null;
    const analyst = raw ? JSON.parse(raw.value) : undefined;
    database = { ok: true, matches, odds, teams, agents, migrations: Number(migrations[0]?.n ?? 0), latencyMs: Date.now() - t0, scorers, extended, refresh, betclic, analyst };
  } catch (e) {
    database = { ok: false, error: e instanceof Error ? e.message.slice(0, 300) : String(e) };
  }
  return Response.json(
    {
      serverless: isServerless(),
      region: process.env.AWS_REGION ?? null,
      database: { kind: cfg.remote ? "turso" : "fichier local", ...database },
      keys: {
        TURSO_DATABASE_URL: has("TURSO_DATABASE_URL"),
        TURSO_AUTH_TOKEN: has("TURSO_AUTH_TOKEN"),
        FOOTBALL_DATA_TOKEN: has("FOOTBALL_DATA_TOKEN"),
        ODDS_API_KEY: has("ODDS_API_KEY"),
        GROQ_API_KEY: has("GROQ_API_KEY"),
        APP_PASSWORD: has("APP_PASSWORD"),
      },
    },
    { headers: { "cache-control": "no-store" } },
  );
}
