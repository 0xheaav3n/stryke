/** Un écran des stories du jour (données prêtes à afficher, sans accès serveur). */
export interface MatchStory {
  id: string;
  competition: string;
  /** ISO */
  kickoff: string;
  status: string;
  minute: number | null;
  score: [number, number] | null;
  home: StoryTeam;
  away: StoryTeam;
  probs: [number, number, number] | null;
  pick: { label: string; probability: number | null; odds: number } | null;
}

export interface StoryTeam {
  name: string;
  short: string;
  crest: string | null;
  color: string;
  /** 5 derniers résultats, du plus ancien au plus récent : « VNDVV » */
  form: string;
}

export const STORIES_SEEN_KEY = "stryke-stories-seen";
/** Durée d'un écran avant de passer au suivant */
export const STORY_MS = 6000;

/** Les stories s'ouvrent seules à la première ouverture du jour, s'il y a des matchs. */
export function shouldAutoOpen(seen: string | null, today: string, count: number) {
  return count > 0 && seen !== today;
}

/** Toucher à gauche (premier tiers) : écran précédent ; ailleurs : suivant. Renvoie -1 pour fermer après le dernier. */
export function nextIndex(index: number, count: number, x: number, width: number) {
  if (x < width / 3) return Math.max(0, index - 1);
  return index + 1 < count ? index + 1 : -1;
}

/** « dans 3 h 05 », « dans 12 min », ou null si le match a commencé. */
export function countdown(kickoff: Date, now: Date) {
  const left = kickoff.getTime() - now.getTime();
  if (left <= 0) return null;
  if (left < 3600_000) return `dans ${Math.max(1, Math.round(left / 60_000))} min`;
  const h = Math.floor(left / 3600_000);
  const m = Math.round((left % 3600_000) / 60_000);
  return `dans ${h} h ${String(m === 60 ? 59 : m).padStart(2, "0")}`;
}
