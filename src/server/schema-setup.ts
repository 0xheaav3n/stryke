import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@libsql/client";
import { dbConfig } from "./db-url";
import { MIGRATIONS } from "./migrations-sql";

/**
 * Prépare la base au démarrage du serveur : applique les migrations manquantes (inscrites dans
 * `_prisma_migrations`, comme Prisma) puis l'initialisation minimale si la base est vide.
 * Rapide quand tout est à jour (une requête). Utile quand le build n'a pas préparé la base (Netlify).
 */
export async function ensureDatabase() {
  const client = createClient(dbConfig());
  try {
    await client.execute(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id" TEXT PRIMARY KEY NOT NULL, "checksum" TEXT NOT NULL, "finished_at" DATETIME, "migration_name" TEXT NOT NULL,
      "logs" TEXT, "rolled_back_at" DATETIME, "started_at" DATETIME NOT NULL DEFAULT current_timestamp,
      "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0)`);
    const done = new Set((await client.execute(`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`)).rows.map((r) => String(r.migration_name)));
    let applied = 0;
    for (const m of MIGRATIONS) {
      if (done.has(m.name)) continue;
      const started = new Date().toISOString();
      await client.executeMultiple(m.sql);
      await client.execute({
        sql: `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, started_at, applied_steps_count) VALUES (?, ?, ?, ?, ?, 1)`,
        args: [randomUUID(), createHash("sha256").update(m.sql).digest("hex"), new Date().toISOString(), m.name, started],
      });
      applied++;
    }
    if (applied) console.log(`[base] ${applied} migration(s) appliquée(s).`);
  } finally {
    client.close();
  }

  // Initialisation minimale (équivalent du seed) si la base est neuve.
  const { db } = await import("./db");
  if ((await db.agent.count()) === 0) {
    const { AGENTS } = await import("./agents/definitions");
    const { DEFAULT_INITIAL_CAPITAL } = await import("@/lib/config");
    await db.bankrollSettings.upsert({ where: { id: 1 }, create: { id: 1, initialCapital: DEFAULT_INITIAL_CAPITAL }, update: {} });
    for (const a of AGENTS) {
      const data = { name: a.name, specialty: a.specialty, instructions: a.instructions, accent: a.accent, order: a.order };
      await db.agent.upsert({ where: { id: a.id }, create: { id: a.id, ...data }, update: data });
    }
    console.log("[base] initialisation : agents et réglages créés.");
  }
}
