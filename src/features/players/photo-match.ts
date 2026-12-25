/** Choix de la bonne fiche TheSportsDB pour un joueur (partie pure, testée). */

export interface SdbPlayer {
  strPlayer?: string | null;
  strTeam?: string | null;
  strSport?: string | null;
  strCutout?: string | null;
  strThumb?: string | null;
}

const fold = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const GENERIC = new Set(["fc", "cf", "ac", "sc", "cd", "ud", "rc", "ss", "as", "club", "de", "real", "sporting", "united", "city", "the"]);
const words = (v: string) => fold(v).split(" ").filter((w) => w.length > 1 && !GENERIC.has(w));

/** Même club : un mot significatif en commun (« Racing de Santander » / « Racing Santander »). */
export function sameClub(a: string, b: string) {
  const wa = new Set(words(a));
  return words(b).some((w) => wa.has(w));
}

/**
 * Photo d'un joueur parmi les résultats de recherche : football, même nom (sans accents), même club si plusieurs
 * homonymes ; détourée de préférence. Null si rien de sûr.
 */
export function pickPhoto(results: SdbPlayer[], name: string, team: string | null): string | null {
  const want = fold(name);
  const soccer = results.filter((p) => p.strSport === "Soccer" && p.strPlayer && fold(p.strPlayer) === want && (p.strCutout || p.strThumb));
  const byClub = team ? soccer.filter((p) => p.strTeam && sameClub(p.strTeam, team)) : [];
  const chosen = byClub.length === 1 ? byClub[0] : soccer.length === 1 ? soccer[0] : null;
  return chosen ? (chosen.strCutout || chosen.strThumb)! : null;
}

/** Version légère d'une image TheSportsDB (« tiny » ≈ 14 Ko pour les listes, « small » ≈ 46 Ko pour la fiche). */
export const photoSize = (url: string, size: "tiny" | "small") => (url.includes("thesportsdb.com/images/") ? `${url}/${size}` : url);
