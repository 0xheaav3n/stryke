import "server-only";
import { db } from "@/server/db";
import { dominantColors } from "@/features/matches/crest-colors";
import { localCrestColors } from "@/server/data-sources/crests";

/**
 * Couleurs d'un club, tirées une fois de son écusson puis gardées en base (Team.colors).
 * L'écusson est lu en 24 × 24 pixels (sharp, fourni avec Next.js). Échec (réseau, format, sharp absent) : "" en base,
 * la fiche garde alors un en-tête neutre.
 */
export async function crestColors(url: string): Promise<string[]> {
  if (url.startsWith("/logos/")) return localCrestColors(url) ?? [];
  if (!/^https:\/\//.test(url)) return [];
  const res = await fetch(url, { signal: AbortSignal.timeout(4_000) });
  if (!res.ok) return [];
  const input = Buffer.from(await res.arrayBuffer());
  const sharp = (await import("sharp")).default;
  const { data } = await sharp(input, { density: 72 }).resize(24, 24, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return dominantColors(data);
}

/** Couleurs des équipes demandées, lues au besoin (au plus quelques écussons par affichage). */
export async function teamColors(teams: { id: string; crestUrl: string | null; colors: string | null }[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  await Promise.all(
    teams.map(async (t) => {
      let colors = t.colors;
      if (colors === null && t.crestUrl) {
        const found = await crestColors(t.crestUrl).catch(() => []);
        colors = found.join(",");
        await db.team.update({ where: { id: t.id }, data: { colors } }).catch(() => null);
      }
      out[t.id] = colors ? colors.split(",") : [];
    }),
  );
  return out;
}
