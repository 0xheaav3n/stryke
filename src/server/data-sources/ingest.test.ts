import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaClient } from "@/generated/prisma/client";
import { writeSnapshot } from "./ingest";
import type { ProviderSnapshot } from "@/server/validation/provider";

/** Écriture groupée contre une vraie base libSQL (fichier temporaire migré comme en production). */
let dir: string;
let db: PrismaClient;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "stryke-ingest-"));
  const url = `file:${join(dir, "test.db")}`;
  execSync("node scripts/db-prepare.mjs", { env: { ...process.env, TURSO_DATABASE_URL: url }, stdio: "ignore" });
  db = new PrismaClient({ adapter: new PrismaLibSql({ url }) });
}, 120_000);

afterAll(async () => {
  await db?.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const kickoff = new Date("2026-12-14T20:00:00.000Z");
const base: ProviderSnapshot = {
  competitions: [{ ref: "fd-comp-PL", name: "Premier League", country: "England" }],
  teams: [
    { ref: "fd-team-57", name: "Arsenal FC", shortName: "Arsenal", country: "England", aliases: ["ARS"], crest: "https://example.org/57.png" },
    { ref: "fd-team-61", name: "Chelsea FC", shortName: "Chelsea", country: "England" },
  ],
  matches: [
    {
      ref: "fd-1", competitionRef: "fd-comp-PL", homeTeamRef: "fd-team-57", awayTeamRef: "fd-team-61", kickoff, status: "SCHEDULED",
      round: "16", venue: null, homeScore: null, awayScore: null, stats: [], events: [], lineups: [],
      odds: [{ market: "1X2", selection: "1", price: 1.95, bookmaker: "Betclic", avgPrice: 1.92, books: 2 }],
    },
  ],
  standings: [{ competitionRef: "fd-comp-PL", teamRef: "fd-team-57", position: 1, played: 15, won: 11, draw: 3, lost: 1, goalsFor: 30, goalsAgainst: 10, points: 36, form: "W,W,D" }],
} as unknown as ProviderSnapshot;

describe("writeSnapshot (écritures groupées)", () => {
  it("enregistre, relit les dates à l'identique et remplace les cotes", async () => {
    const t1 = new Date("2026-12-13T10:00:00.000Z");
    await writeSnapshot(db, base, { source: "real", isDemo: false, fetchedAt: t1 });
    const m = await db.match.findUniqueOrThrow({ where: { id: "real:fd-1" }, include: { odds: true } });
    expect(m.kickoff.toISOString()).toBe(kickoff.toISOString());
    expect(m.oddsFetchedAt?.toISOString()).toBe(t1.toISOString());
    expect(m.odds).toHaveLength(1);
    expect(m.isDemo).toBe(false);
    // les filtres de date de Prisma fonctionnent sur les valeurs écrites en lot
    expect(await db.match.count({ where: { kickoff: { gte: new Date("2026-12-14T00:00:00Z"), lt: new Date("2026-12-15T00:00:00Z") } } })).toBe(1);

    // Deuxième passage : score mis à jour, cotes non fournies (null) donc conservées, écusson gardé si absent
    const t2 = new Date("2026-12-14T23:00:00.000Z");
    const next = structuredClone(base) as ProviderSnapshot;
    next.matches[0] = { ...next.matches[0], status: "FINISHED", homeScore: 2, awayScore: 1, odds: null, kickoff } as ProviderSnapshot["matches"][number];
    next.teams[0] = { ...next.teams[0], crest: undefined, aliases: undefined } as ProviderSnapshot["teams"][number];
    await writeSnapshot(db, next, { source: "real", isDemo: false, fetchedAt: t2 });
    const m2 = await db.match.findUniqueOrThrow({ where: { id: "real:fd-1" }, include: { odds: true } });
    expect([m2.status, m2.homeScore, m2.awayScore]).toEqual(["FINISHED", 2, 1]);
    expect(m2.odds).toHaveLength(1);
    expect(m2.oddsFetchedAt?.toISOString()).toBe(t1.toISOString());
    const team = await db.team.findUniqueOrThrow({ where: { id: "real:fd-team-57" } });
    // Arsenal a un logo à jour (football-logos.cc), prioritaire sur l'écusson de la source
    expect(team.crestUrl).toBe("/logos/clubs/england/arsenal.png");
    expect(team.aliases).toBe("ARS");

    // Cotes vides fournies : les anciennes disparaissent
    const third = structuredClone(next) as ProviderSnapshot;
    third.matches[0] = { ...third.matches[0], odds: [], kickoff } as ProviderSnapshot["matches"][number];
    await writeSnapshot(db, third, { source: "real", isDemo: false, fetchedAt: t2 });
    expect(await db.oddsQuote.count()).toBe(0);
    expect(await db.standing.count()).toBe(1);
  });
});
