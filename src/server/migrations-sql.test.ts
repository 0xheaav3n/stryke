import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MIGRATIONS } from "./migrations-sql";

describe("migrations intégrées", () => {
  it("correspondent exactement à prisma/migrations (sinon : npm run db:embed)", () => {
    const dir = "prisma/migrations";
    const names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    expect(MIGRATIONS.map((m) => m.name)).toEqual(names);
    for (const m of MIGRATIONS) expect(m.sql).toBe(readFileSync(join(dir, m.name, "migration.sql"), "utf8"));
  });
});
