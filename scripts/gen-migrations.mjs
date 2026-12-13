/**
 * Copie les migrations Prisma dans src/server/migrations-sql.ts pour que l'application puisse créer
 * ses tables elle-même au démarrage (hébergement où le build ne lance pas scripts/db-prepare.mjs).
 * À relancer après chaque `prisma migrate dev` : `npm run db:embed` (un test vérifie la synchronisation).
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = "prisma/migrations";
const list = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort()
  .map((name) => ({ name, sql: readFileSync(join(dir, name, "migration.sql"), "utf8") }));
writeFileSync(
  "src/server/migrations-sql.ts",
  `// Fichier généré par scripts/gen-migrations.mjs : ne pas modifier à la main.\nexport const MIGRATIONS: { name: string; sql: string }[] = ${JSON.stringify(list, null, 2)};\n`,
);
console.log(`${list.length} migrations copiées dans src/server/migrations-sql.ts`);
