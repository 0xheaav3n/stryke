/**
 * Logos des clubs et des championnats suivis, depuis football-logos.cc (à lancer à la main, puis committer) :
 *   npx tsx scripts/fetch-logos.ts
 * Les clubs viennent des classements ESPN des championnats suivis et des coupes d'Europe ; chaque club est rapproché
 * par son nom d'un logo de la page de son pays. Écrit public/logos/** (PNG 128 px) et src/server/data-sources/crests.json
 * (noms, fichier, couleurs). Rien n'est deviné : un club sans correspondance sûre garde l'écusson de sa source.
 * Crédit obligatoire : « Logos : football-logos.cc » (voir README et l'application). Les logos restent la propriété
 * de leurs clubs et ligues : usage informatif, non commercial.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { nameSimilarity } from "../src/server/data-sources/real/names";
import { dominantColors } from "../src/features/matches/crest-colors";

const SITE = "https://football-logos.cc";
const ESPN = "https://site.api.espn.com/apis/v2/sports/soccer";
const ROOT = path.join(__dirname, "..");
const UA = { "User-Agent": "stryke-logos-script" };

/** Championnat : code Stryke, slug ESPN, pays sur football-logos.cc, page du logo du championnat. */
const LEAGUES: [code: string, espn: string, country: string | null, logo: string][] = [
  ["FL1", "fra.1", "france", "france/ligue-1"],
  ["FL2", "fra.2", "france", "france/ligue-2"],
  ["PL", "eng.1", "england", "england/english-premier-league"],
  ["ELC", "eng.2", "england", "england/efl-championship"],
  ["PD", "esp.1", "spain", "spain/la-liga"],
  ["SA", "ita.1", "italy", "italy/serie-a"],
  ["BL1", "ger.1", "germany", "germany/bundesliga"],
  ["PPL", "por.1", "portugal", "portugal/primeira-liga"],
  ["DED", "ned.1", "netherlands", "netherlands/eredivisie"],
  ["BE1", "bel.1", "belgium", "belgium/jupiler-pro-league"],
  ["DSL", "den.1", "denmark", "denmark/danish-super-liga"],
  ["SPFL", "sco.1", "scotland", "scotland/scottish-premiership"],
  ["SAU", "ksa.1", "saudi-arabia", "saudi-arabia/saudi-professional-league"],
  ["CL", "uefa.champions", null, "tournaments/uefa-champions-league"],
  ["EL", "uefa.europa", null, "tournaments/uefa-europa-league"],
  ["ECL", "uefa.europa.conf", null, "tournaments/uefa-conference-league"],
];
/** Pays cherchés pour les clubs des coupes d'Europe qui ne jouent pas dans un championnat suivi. */
const EXTRA = ["greece", "turkey", "austria", "switzerland", "czech-republic", "croatia", "serbia", "norway", "sweden", "poland", "ukraine", "cyprus", "israel", "hungary", "romania", "bulgaria", "slovakia", "slovenia", "azerbaijan", "kazakhstan", "republic-of-ireland", "northern-ireland", "wales", "finland", "iceland", "moldova", "armenia", "georgia", "bosnia-and-herzegovina", "north-macedonia", "albania", "kosovo", "lithuania", "latvia", "estonia", "faroe-islands", "malta", "luxembourg", "gibraltar", "andorra", "san-marino", "montenegro", "belarus", "russia"];

/** Noms ESPN que le rapprochement ne tranche pas seul (homonymes) → page du club sur football-logos.cc. */
const MANUAL: Record<string, string> = {
  "Paris Saint-Germain": "france/paris-saint-germain",
  "Paris FC": "france/paris-fc",
  Lyon: "france/lyon",
  Brest: "france/brest",
  "Rodez Aveyron": "france/rodez-af",
  "AC Milan": "italy/milan",
  Internazionale: "italy/inter",
  "SC Freiburg": "germany/freiburg",
  "Eintracht Frankfurt": "germany/eintracht-frankfurt",
  "VfB Stuttgart": "germany/vfb-stuttgart",
  Braga: "portugal/sc-braga",
  "FC Porto": "portugal/fc-porto",
  Excelsior: "netherlands/excelsior-rotterdam",
  "F.C. København": "denmark/copenhagen",
  "Sønderjyske Fodbold": "denmark/sonderjyske",
  Lille: "france/lille",
  Lillestrom: "norway/lillestrom",
  "Slavia Prague": "czech-republic/slavia-praha",
  "Sparta Prague": "czech-republic/sparta-praha",
  // la page « deportivo » du site est celle d'Alavés
  "Alavés": "spain/deportivo",
  "Deportivo La Coruña": "spain/deportivo-la-coruna",
};

/** Nom réduit à ses mots utiles, pour l'égalité exacte (« Lille » ≠ « Lillestrøm »). */
export const plain = (n: string) => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

interface Entry { country: string; slug: string; name: string; img: Record<string, string> }

async function text(url: string) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}

/** Clubs et compétitions d'une page de pays : nom, slug et images (64 / 256 px). */
async function countryIndex(country: string): Promise<Entry[]> {
  const s = await text(`${SITE}/${country}/`);
  const img = new Map<string, Record<string, string>>();
  for (const m of s.matchAll(/https:\/\/assets\.football-logos\.cc\/logos\/([a-z0-9-]+)\/(\d+x\d+)\/([a-z0-9-]+)\.[0-9a-f]+\.png/g)) {
    const k = `${m[1]}/${m[3]}`;
    img.set(k, { ...img.get(k), [m[2]!]: m[0] });
  }
  const out: Entry[] = [];
  for (const m of s.matchAll(/"url":"https:\/\/football-logos\.cc\/([a-z0-9-]+)\/([a-z0-9-]+)\/","name":"([^"]+?)(?: Logo)?"/g)) {
    if (m[1] !== country) continue;
    out.push({ country, slug: m[2]!, name: m[3]!, img: img.get(`${country}/${m[2]}`) ?? {} });
  }
  return out;
}

/** Image 256 px d'un logo (depuis sa page si la page du pays ne la donne pas), variante blanche si demandée. */
async function bigImage(country: string, slug: string, white = false): Promise<string | null> {
  const s = await text(`${SITE}/${country}/${slug}/`);
  const want = white ? `${slug}--white` : slug;
  for (const size of ["256x256", "512x512", "700x700"]) {
    const re = new RegExp(`https://assets\\.football-logos\\.cc/logos/${country}/${size}/${want}\\.[0-9a-f]+\\.png`);
    const hit = re.exec(s)?.[0];
    if (hit) return hit;
  }
  return null;
}

async function savePng(url: string, file: string) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const png = await sharp(Buffer.from(await r.arrayBuffer())).resize(128, 128, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9, palette: true }).toBuffer();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, png);
  const { data } = await sharp(png).resize(24, 24, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return dominantColors(data);
}

interface EspnEntry { team: { id: string; displayName: string; shortDisplayName?: string; name?: string; location?: string } }
async function espnTeams(slug: string) {
  const d = JSON.parse(await text(`${ESPN}/${slug}/standings`)) as { children?: { standings?: { entries?: EspnEntry[] } }[] };
  return (d.children ?? []).flatMap((c) => c.standings?.entries ?? []).map((e) => e.team);
}

const NOT_CLUB = /league|liga|ligue|serie-|bundesliga|division|cup|eredivisie|premiership|championship|national-team|supercup|super-cup|trophee|regionalliga|promozione|flag/;

async function main() {
  const countries = [...new Set([...LEAGUES.map((l) => l[2]).filter((c): c is string => !!c), ...EXTRA])];
  const index = new Map<string, Entry[]>();
  for (const c of countries) {
    try {
      index.set(c, (await countryIndex(c)).filter((e) => !NOT_CLUB.test(e.slug)));
    } catch (e) {
      console.warn("pays ignoré", c, (e as Error).message);
    }
  }

  const crests = new Map<string, { country: string; slug: string; names: Set<string>; espn: Set<string>; file: string; colors: string[] }>();
  const missed: string[] = [];
  for (const [code, espn, country] of LEAGUES) {
    const teams = await espnTeams(espn);
    for (const t of teams) {
      const names = [t.displayName, t.shortDisplayName].filter((n): n is string => !!n);
      const pool = country ? index.get(country) ?? [] : [...index.values()].flat();
      const manual = MANUAL[t.displayName] ? [...index.values()].flat().find((e) => `${e.country}/${e.slug}` === MANUAL[t.displayName]) : undefined;
      const exact = pool.filter((e) => names.some((n) => plain(n) === plain(e.name)));
      const scored = manual ? [{ e: manual, s: 1 }] : exact.length === 1 ? [{ e: exact[0]!, s: 1 }] : pool
        .map((e) => ({ e, s: Math.max(...names.map((n) => nameSimilarity(n, e.name)), ...names.map((n) => nameSimilarity(n, e.slug.replace(/-/g, " ")))) }))
        .filter((x) => x.s >= (country ? 0.75 : 0.85))
        .sort((a, b) => b.s - a.s);
      const best = scored[0];
      if (!best || (scored[1] && scored[1].s > best.s - 0.03 && scored[1].e.slug !== best.e.slug)) {
        missed.push(`${code} ${t.displayName}${scored.length ? ` (ambigu : ${scored.slice(0, 3).map((x) => `${x.e.name} ${x.s.toFixed(2)}`).join(", ")})` : ""}`);
        continue;
      }
      const key = `${best.e.country}/${best.e.slug}`;
      const known = crests.get(key);
      if (known) {
        names.forEach((n) => known.names.add(n));
        known.espn.add(t.id);
        continue;
      }
      const url = best.e.img["256x256"] ?? (await bigImage(best.e.country, best.e.slug));
      if (!url) {
        missed.push(`${code} ${t.displayName} (pas d'image)`);
        continue;
      }
      const file = `/logos/clubs/${key}.png`;
      const colors = await savePng(url, path.join(ROOT, "public", file));
      crests.set(key, { country: best.e.country, slug: best.e.slug, names: new Set([best.e.name, ...names]), espn: new Set([t.id]), file, colors });
    }
    console.log(code, teams.length, "clubs");
  }

  const leagues: Record<string, string> = {};
  for (const [code, , , page] of LEAGUES) {
    const [c, slug] = page.split("/") as [string, string];
    const url = (await bigImage(c, slug, true)) ?? (await bigImage(c, slug));
    if (!url) {
      missed.push(`logo ${code}`);
      continue;
    }
    await savePng(url, path.join(ROOT, "public", `logos/leagues/${code}.png`));
    leagues[code] = `/logos/leagues/${code}.png`;
  }

  // un surnom porté par deux clubs (« Sparta ») ou trompeur ne sert pas au rapprochement
  const BLOCK = new Set(["Deportivo"]);
  const seen = new Map<string, number>();
  for (const c of crests.values()) for (const n of new Set([...c.names].map(plain))) seen.set(n, (seen.get(n) ?? 0) + 1);
  for (const c of crests.values()) for (const n of [...c.names]) if (BLOCK.has(n) || seen.get(plain(n))! > 1) c.names.delete(n);

  const out = {
    source: "football-logos.cc",
    clubs: [...crests.values()].sort((a, b) => a.file.localeCompare(b.file)).map((c) => ({ country: c.country, names: [...c.names], espn: [...c.espn].sort(), file: c.file, colors: c.colors })),
    leagues,
  };
  await writeFile(path.join(ROOT, "src/server/data-sources/crests.json"), `${JSON.stringify(out, null, 1)}\n`);
  console.log(`${out.clubs.length} logos de clubs, ${Object.keys(leagues).length} logos de championnats`);
  if (missed.length) console.log(`Sans correspondance sûre (${missed.length}) :\n  ${missed.join("\n  ")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
