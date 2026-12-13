/**
 * Prépare la base en ligne (Turso) avant le build : applique les migrations Prisma manquantes,
 * puis l'initialisation (agents, réglages, sources). Lancé par `npm run build`.
 *
 * - Sans TURSO_DATABASE_URL (usage local) : ne fait rien, la base locale se gère avec `npm run setup`.
 * - Les migrations appliquées sont inscrites dans la table `_prisma_migrations`, comme le fait Prisma.
 * - Le jeton Turso n'est jamais affiché.
 */
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { createClient } from "@libsql/client";

const url = process.env.TURSO_DATABASE_URL?.trim();
if (!url) {
  console.log("[db] TURSO_DATABASE_URL absent : base locale, rien à préparer ici.");
  process.exit(0);
}
if (!/^(libsql|https|wss?):\/\/|^file:/.test(url)) {
  console.error("[db] TURSO_DATABASE_URL invalide : elle doit commencer par libsql:// (copiez l'URL de la base dans Turso).");
  process.exit(1);
}
const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
if (!authToken && !url.startsWith("file:")) {
  console.error("[db] TURSO_AUTH_TOKEN manquant : créez un jeton dans Turso (Create Token) et ajoutez-le dans Netlify.");
  process.exit(1);
}

const db = createClient({ url, authToken });
const dir = "prisma/migrations";

try {
  await db.execute(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "checksum" TEXT NOT NULL,
    "finished_at" DATETIME,
    "migration_name" TEXT NOT NULL,
    "logs" TEXT,
    "rolled_back_at" DATETIME,
    "started_at" DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0
  )`);
  const done = new Set((await db.execute(`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`)).rows.map((r) => r.migration_name));
  const names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  let applied = 0;
  for (const name of names) {
    if (done.has(name)) continue;
    const sql = readFileSync(join(dir, name, "migration.sql"), "utf8");
    const started = new Date().toISOString();
    await db.executeMultiple(sql);
    await db.execute({
      sql: `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, started_at, applied_steps_count) VALUES (?, ?, ?, ?, ?, 1)`,
      args: [randomUUID(), createHash("sha256").update(sql).digest("hex"), new Date().toISOString(), name, started],
    });
    applied++;
    console.log(`[db] migration appliquée : ${name}`);
  }
  console.log(applied ? `[db] ${applied} migration(s) appliquée(s) sur Turso.` : "[db] Turso à jour, aucune migration à appliquer.");
} catch (e) {
  console.error(`[db] Échec de la préparation de la base Turso : ${e instanceof Error ? e.message : e}`);
  process.exit(1);
} finally {
  db.close();
}

// Initialisation idempotente (agents, réglages de bankroll) : même script que `npm run db:seed`.
execSync("npx tsx prisma/seed.ts", { stdio: "inherit" });
