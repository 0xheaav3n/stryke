import manifest from "./crests.json";
import { tokens } from "./real/names";

/**
 * Logos à jour des clubs suivis (fichiers dans public/logos, récupérés par scripts/fetch-logos.ts).
 * Source : football-logos.cc — crédit obligatoire, affiché dans l'application. Les logos restent la propriété
 * de leurs clubs : usage informatif, non commercial.
 * Club ESPN (coupes, championnats ESPN) : par son identifiant ESPN seulement, jamais par le nom (un club amateur de
 * coupe ne prend pas le logo d'un homonyme). Club football-data (grands championnats) : par le nom, sans ambiguïté
 * (nom identique, sinon mêmes mots utiles et candidat unique). Sinon il garde l'écusson de sa source.
 */

interface Club {
  country: string;
  names: string[];
  /** identifiants ESPN du club */
  espn: string[];
  file: string;
  colors: string[];
}
const CLUBS = manifest.clubs as Club[];
export const CREST_SOURCE = manifest.source;
/** Empreinte de la liste : un changement relance la mise à jour des clubs déjà en base. */
export const CRESTS_VERSION = `${CLUBS.length}-${CLUBS.reduce((a, c) => (a * 31 + c.file.length + c.names.length) % 1_000_003, 7)}`;

const plain = (n: string) =>
  n
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Pays tel qu'en base (anglais pour football-data, français pour ESPN) → dossier du site. */
const COUNTRY: Record<string, string> = {
  france: "france", england: "england", angleterre: "england", spain: "spain", espagne: "spain", italy: "italy", italie: "italy",
  germany: "germany", allemagne: "germany", portugal: "portugal", netherlands: "netherlands", "pays bas": "netherlands",
  belgium: "belgium", belgique: "belgium", denmark: "denmark", danemark: "denmark", scotland: "scotland", ecosse: "scotland",
  "saudi arabia": "saudi-arabia", "arabie saoudite": "saudi-arabia",
};

/** Mots génériques qui ne distinguent pas un club (« Olympique », « Stade », années de fondation…). */
const GENERIC = new Set(["olympique", "stade", "racing", "sporting", "real", "athletic", "association", "sportive", "union", "ogc", "losc", "aj", "fk", "sk", "if", "bk", "kv", "krc", "kaa", "rsc", "vfb", "vfl", "tsg", "ss", "us", "afc", "cfc", "sc", "ac"]);
const words = (n: string) => tokens(n).filter((t) => !GENERIC.has(t) && !/^\d+$/.test(t));
const wordEq = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a)));
function sameWords(a: string, b: string) {
  const wa = words(a), wb = words(b);
  return wa.length > 0 && wb.length > 0 && wa.every((x) => wb.some((y) => wordEq(x, y))) && wb.every((y) => wa.some((x) => wordEq(x, y)));
}

const byEspn = new Map<string, Club>();
for (const c of CLUBS) for (const id of c.espn) byEspn.set(id, c);

const byPlain = new Map<string, Club[]>();
for (const c of CLUBS) for (const n of new Set(c.names.map(plain))) byPlain.set(n, [...(byPlain.get(n) ?? []), c]);

function find(names: string[], country: string | null): Club | null {
  const folder = country ? COUNTRY[plain(country)] : undefined;
  const inCountry = (c: Club) => !folder || c.country === folder;
  // 1. nom identique (« Lille » ≠ « Lillestrøm »)
  const exact = [...new Set(names.flatMap((n) => byPlain.get(plain(n)) ?? []))].filter(inCountry);
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) return null;
  // 2. mêmes mots utiles des deux côtés (« Olympique de Marseille » = « Marseille », mais « Lyon-La Duchère » ≠ « Lyon »)
  const hits = CLUBS.filter(inCountry).filter((c) => names.some((n) => c.names.some((v) => sameWords(n, v))));
  return hits.length === 1 ? hits[0]! : null;
}

/** Logo à jour d'un club (chemin servi par l'application), ou null. */
export function localCrest(team: { ref?: string | null; name: string; shortName?: string | null; aliases?: string[] | string | null; country?: string | null }): string | null {
  const espn = /^es-t-(.+)$/.exec(team.ref ?? "");
  if (espn) return byEspn.get(espn[1]!)?.file ?? null;
  const aliases = Array.isArray(team.aliases) ? team.aliases : (team.aliases ?? "").split("|");
  const names = [team.name, team.shortName ?? "", ...aliases].map((n) => n.trim()).filter((n) => n.length >= 3);
  return names.length ? (find(names, team.country ?? null)?.file ?? null) : null;
}

/** Couleurs précalculées d'un logo local. */
export function localCrestColors(file: string): string[] | null {
  return CLUBS.find((c) => c.file === file)?.colors ?? null;
}

/**
 * Met les logos à jour sur les clubs déjà en base (une fois par version de la liste) : nouveau logo et couleurs
 * recalculées. Rend le nombre de clubs modifiés.
 */
export async function applyLocalCrests(db: {
  team: {
    findMany: (a: { where: { source: string }; select: { id: true; sourceRef: true; name: true; shortName: true; aliases: true; country: true; crestUrl: true } }) => Promise<{ id: string; sourceRef: string; name: string; shortName: string; aliases: string | null; country: string | null; crestUrl: string | null }[]>;
    update: (a: { where: { id: string }; data: { crestUrl: string; colors: string } }) => Promise<unknown>;
  };
}): Promise<number> {
  const teams = await db.team.findMany({ where: { source: "real" }, select: { id: true, sourceRef: true, name: true, shortName: true, aliases: true, country: true, crestUrl: true } });
  let n = 0;
  for (const t of teams) {
    const file = localCrest({ ref: t.sourceRef, name: t.name, shortName: t.shortName, aliases: t.aliases, country: t.country });
    if (!file || file === t.crestUrl) continue;
    await db.team.update({ where: { id: t.id }, data: { crestUrl: file, colors: (localCrestColors(file) ?? []).join(",") } });
    n++;
  }
  return n;
}
