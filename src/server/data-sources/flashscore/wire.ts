/**
 * Format des flux Flashscore, traduit depuis omkarcloud/flashscore-scraper (licence MIT, flashscore/parsers.py).
 *
 * Les flux ne sont pas du JSON : « ~ » sépare les enregistrements, « ¬ » les paires, « ÷ » la clé de la valeur.
 *   SA÷1¬~ZA÷SPAIN: LaLiga¬ZB÷176¬…¬~AA÷GGiPsLP1¬AD÷1789673400¬AE÷Malaga¬…
 * Un enregistrement avec « ZA » est l'en-tête d'une compétition ; il vaut pour les matchs (« AA ») qui le suivent.
 * Fonctions pures, sans réseau : testées sur des réponses réelles capturées (__fixtures__).
 */

export type FsRecord = Record<string, string>;

/** Corps qui signifient « pas de données » (et non une erreur). */
export const EMPTY_BODIES = new Set(["", "0", "A1÷¬~"]);

/** Enregistrements « ~ » de paires « ¬ » CLÉ÷VALEUR. Une clé répétée garde sa première valeur. */
export function parseRecords(text: string | null | undefined): FsRecord[] {
  const out: FsRecord[] = [];
  for (const chunk of (text ?? "").split("~")) {
    const rec: FsRecord = {};
    for (const pair of chunk.split("¬")) {
      const i = pair.indexOf("÷");
      if (i < 0) continue;
      const key = pair.slice(0, i);
      if (!(key in rec)) rec[key] = pair.slice(i + 1);
    }
    if (Object.keys(rec).length) out.push(rec);
  }
  return out;
}

/** Espaces normalisés ; "", "-", "?" et tirets deviennent null. */
export function clean(v: string | null | undefined): string | null {
  if (v == null) return null;
  const t = v.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  return ["", "-", "–", "—", "?", "N/A", "n/a"].includes(t) ? null : t;
}

/** "0.55" / "6,5" / "38%" / "81% (281/346)" → premier nombre lu. */
export function toFloat(v: string | null | undefined): number | null {
  const t = clean(v);
  const m = t?.match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const x = Number(m[0].replace(",", "."));
  return Number.isFinite(x) ? x : null;
}

export type FsStatus = "scheduled" | "live" | "finished" | null;
const STATUS: Record<string, FsStatus> = { "1": "scheduled", "2": "live", "3": "finished" };

export interface FsListMatch {
  id: string;
  kickoff: Date;
  status: FsStatus;
  home: string;
  away: string;
  homeFull: string | null;
  awayFull: string | null;
  competition: string | null;
  homeScore: number | null;
  awayScore: number | null;
}

/** Liste de matchs (programme du jour, résultats d'une compétition) → matchs de football avec leur compétition. */
export function parseMatchList(text: string | null | undefined): FsListMatch[] {
  let header: FsRecord | null = null;
  const out: FsListMatch[] = [];
  for (const r of parseRecords(text)) {
    if ("ZA" in r) {
      header = r;
      continue;
    }
    if (!("AA" in r)) continue;
    const id = clean(r.AA);
    const seconds = Number(r.AD);
    const home = clean(r.AE), away = clean(r.AF);
    if (!id || !home || !away || !Number.isFinite(seconds) || seconds <= 0) continue;
    const score = (v: string | undefined) => {
      const x = toFloat(v);
      return x === null ? null : Math.trunc(x);
    };
    out.push({
      id,
      kickoff: new Date(seconds * 1000),
      status: STATUS[r.AB ?? ""] ?? null,
      home,
      away,
      homeFull: clean(r.FH),
      awayFull: clean(r.FK),
      competition: clean(header?.ZA),
      homeScore: score(r.AG),
      awayScore: score(r.AH),
    });
  }
  return out;
}

/**
 * Statistiques retenues, dans l'ordre d'affichage : nom Flashscore → clé stable, libellé français, unité.
 * Les autres lignes du flux sont ignorées (l'affichage reste homogène d'un match à l'autre).
 */
export const STAT_MAP: Record<string, { key: string; label: string; unit: string | null }> = {
  "Expected goals (xG)": { key: "xg", label: "Buts attendus (xG)", unit: null },
  "xG on target (xGOT)": { key: "xgot", label: "xG des tirs cadrés (xGOT)", unit: null },
  "Ball possession": { key: "possession", label: "Possession", unit: " %" },
  "Total shots": { key: "shots", label: "Tirs", unit: null },
  "Shots on target": { key: "shots_on_target", label: "Tirs cadrés", unit: null },
  "Big chances": { key: "big_chances", label: "Grosses occasions", unit: null },
  "Shots inside the box": { key: "shots_in_box", label: "Tirs dans la surface", unit: null },
  "Touches in opposition box": { key: "box_touches", label: "Ballons touchés dans la surface adverse", unit: null },
  "Expected assists (xA)": { key: "xa", label: "Passes décisives attendues (xA)", unit: null },
  "Corner kicks": { key: "corners", label: "Corners", unit: null },
  Passes: { key: "pass_accuracy", label: "Passes réussies", unit: " %" },
  "Goalkeeper saves": { key: "saves", label: "Arrêts du gardien", unit: null },
  Fouls: { key: "fouls", label: "Fautes", unit: null },
  Offsides: { key: "offsides", label: "Hors-jeu", unit: null },
  "Yellow cards": { key: "yellow_cards", label: "Cartons jaunes", unit: null },
  "Red cards": { key: "red_cards", label: "Cartons rouges", unit: null },
};
const ORDER = Object.keys(STAT_MAP);

export interface FsStat {
  key: string;
  label: string;
  home: number;
  away: number;
  unit: string | null;
}

/**
 * Flux de statistiques d'un match (df_st_…) → statistiques de la période demandée (« Match » = match entier).
 * Une même statistique peut apparaître dans plusieurs catégories (« Top stats », « Shots ») : la première compte.
 */
export function parseMatchStats(text: string | null | undefined, period = "Match"): FsStat[] {
  let current: string | null = null;
  const found = new Map<string, FsStat>();
  for (const r of parseRecords(text)) {
    if ("SE" in r) {
      current = clean(r.SE);
      continue;
    }
    if (!("SG" in r) || (current ?? "Match") !== period) continue;
    const def = STAT_MAP[clean(r.SG) ?? ""];
    if (!def || found.has(def.key)) continue;
    const home = toFloat(r.SH), away = toFloat(r.SI);
    if (home === null || away === null) continue;
    found.set(def.key, { ...def, home, away });
  }
  return [...found.values()].sort((a, b) => ORDER.findIndex((n) => STAT_MAP[n]!.key === a.key) - ORDER.findIndex((n) => STAT_MAP[n]!.key === b.key));
}

/** Signature des flux (« feed_sign ») publiée dans chaque page du site. */
export function findFeedSign(html: string): string | null {
  return html.match(/feed_sign["']?\s*[:=]\s*["']([A-Za-z0-9_-]{4,32})["']/)?.[1] ?? null;
}
