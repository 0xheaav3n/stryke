import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Écritures groupées : une requête SQL pour des centaines de lignes au lieu d'une par ligne.
 * Indispensable avec une base distante (Turso) où chaque requête est un aller-retour réseau.
 */

export type SqlValue = string | number | boolean | Date | null | undefined;
export type SqlRow = Record<string, SqlValue>;

/** Même format que celui écrit par Prisma (adaptateur libSQL) : ISO avec « +00:00 ». */
export const sqlDate = (d: Date) => d.toISOString().replace("Z", "+00:00");

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

function toParam(v: SqlValue): string | number | null {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return sqlDate(v);
  if (typeof v === "boolean") return v ? 1 : 0;
  return v;
}

/** Une instruction et ses paramètres. */
export interface Statement {
  sql: string;
  params: (string | number | null)[];
}

/**
 * INSERT … ON CONFLICT DO UPDATE pour un lot de lignes de même forme.
 * `keepIfNull` : colonnes dont une valeur absente ne doit pas effacer la valeur déjà enregistrée.
 */
export function upsertStatements(table: string, rows: SqlRow[], conflict: string[], opts: { keepIfNull?: string[]; chunk?: number } = {}): Statement[] {
  if (!rows.length) return [];
  const cols = Object.keys(rows[0]);
  const keep = new Set(opts.keepIfNull ?? []);
  const updates = cols
    .filter((c) => !conflict.includes(c))
    .map((c) => (keep.has(c) ? `${q(c)} = COALESCE(excluded.${q(c)}, ${q(table)}.${q(c)})` : `${q(c)} = excluded.${q(c)}`));
  const size = opts.chunk ?? Math.max(1, Math.floor(8000 / cols.length));
  const out: Statement[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const part = rows.slice(i, i + size);
    const values = part.map(() => `(${cols.map(() => "?").join(", ")})`).join(", ");
    out.push({
      sql: `INSERT INTO ${q(table)} (${cols.map(q).join(", ")}) VALUES ${values} ON CONFLICT (${conflict.map(q).join(", ")}) DO ${updates.length ? `UPDATE SET ${updates.join(", ")}` : "NOTHING"}`,
      params: part.flatMap((r) => cols.map((c) => toParam(r[c]))),
    });
  }
  return out;
}

/** INSERT simple d'un lot de lignes. */
export function insertStatements(table: string, rows: SqlRow[], chunk?: number): Statement[] {
  if (!rows.length) return [];
  const cols = Object.keys(rows[0]);
  const size = chunk ?? Math.max(1, Math.floor(8000 / cols.length));
  const out: Statement[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const part = rows.slice(i, i + size);
    out.push({
      sql: `INSERT INTO ${q(table)} (${cols.map(q).join(", ")}) VALUES ${part.map(() => `(${cols.map(() => "?").join(", ")})`).join(", ")}`,
      params: part.flatMap((r) => cols.map((c) => toParam(r[c]))),
    });
  }
  return out;
}

/** DELETE … WHERE col IN (…), découpé en lots. */
export function deleteInStatements(table: string, col: string, values: string[], chunk = 500, extra?: { sql: string; params: (string | number)[] }): Statement[] {
  const out: Statement[] = [];
  for (let i = 0; i < values.length; i += chunk) {
    const part = values.slice(i, i + chunk);
    out.push({ sql: `DELETE FROM ${q(table)} WHERE ${q(col)} IN (${part.map(() => "?").join(", ")})${extra ? ` AND ${extra.sql}` : ""}`, params: [...part, ...(extra?.params ?? [])] });
  }
  return out;
}

/** UPDATE … SET col = ? WHERE key IN (…). */
export function updateInStatements(table: string, set: SqlRow, keyCol: string, keys: string[], chunk = 500): Statement[] {
  const cols = Object.keys(set);
  const out: Statement[] = [];
  for (let i = 0; i < keys.length; i += chunk) {
    const part = keys.slice(i, i + chunk);
    out.push({
      sql: `UPDATE ${q(table)} SET ${cols.map((c) => `${q(c)} = ?`).join(", ")} WHERE ${q(keyCol)} IN (${part.map(() => "?").join(", ")})`,
      params: [...cols.map((c) => toParam(set[c])), ...part],
    });
  }
  return out;
}

/** Exécute les instructions dans une seule transaction (tout ou rien). */
export async function runStatements(db: PrismaClient, statements: Statement[]) {
  if (!statements.length) return;
  await db.$transaction(statements.map((s) => db.$executeRawUnsafe(s.sql, ...s.params)));
}
