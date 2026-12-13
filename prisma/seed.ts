/**
 * Initialisation : agents, réglages de bankroll et sources d'actualité. Aucune donnée fictive n'est créée ;
 * les éventuels restes d'une ancienne démonstration sont supprimés.
 * Relançable : `npm run db:seed` (ne touche ni aux matchs réels, ni aux paris, ni aux articles collectés).
 */
import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";
import { purgeDemo } from "../src/server/data-sources/purge-demo";
import { AGENTS } from "../src/server/agents/definitions";
import { DEFAULT_INITIAL_CAPITAL } from "../src/lib/config";

const db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: process.env.DATABASE_URL ?? "file:./prisma/dev.db" }) });

async function main() {
  await db.bankrollSettings.upsert({ where: { id: 1 }, create: { id: 1, initialCapital: DEFAULT_INITIAL_CAPITAL }, update: {} });

  for (const a of AGENTS) {
    const data = { name: a.name, specialty: a.specialty, instructions: a.instructions, accent: a.accent, order: a.order };
    await db.agent.upsert({ where: { id: a.id }, create: { id: a.id, ...data }, update: data });
  }

  const purged = await purgeDemo(db);
  if (purged.matches || purged.bets || purged.debates) {
    console.log(`Anciennes données de démonstration supprimées (${purged.matches} matchs, ${purged.bets} paris, ${purged.debates} débats).`);
  }
  console.log("Base prête. Lancez une synchronisation depuis le Match Center.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
