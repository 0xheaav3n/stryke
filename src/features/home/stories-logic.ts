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
  pick: { label: string; probability: number | null; odds: number; why?: string | null; result?: PickResult } | null;
  /** autres pronos du Lab sur ce match (belle surprise, joueur), avec leur résultat */
  others?: { label: string; odds: number; result: PickResult }[];
}

/** Résultat d'un prono : null tant qu'il n'est pas réglé */
export type PickResult = "WON" | "LOST" | "VOID" | null;

/** Le trio du Lab : les trois pronos sûrs les plus probables du billet de midi, en un combiné. */
export interface TrioStory {
  legs: {
    matchId: string;
    /** ISO */
    kickoff: string;
    matchLabel: string;
    competition: string;
    market: string;
    selection: string;
    label: string;
    odds: number;
    probability: number | null;
    result: PickResult;
    status: string;
    minute: number | null;
    score: [number, number] | null;
    home: Pick<StoryTeam, "name" | "short" | "crest" | "color">;
    away: Pick<StoryTeam, "name" | "short" | "crest" | "color">;
  }[];
  odds: number;
  probability: number | null;
}

/** État du trio : perdu dès qu'un prono perd, validé quand tous passent (un remboursé ne compte pas). */
export function trioState(legs: { result: PickResult }[]): { won: number; lost: number; pending: number; state: "WON" | "LOST" | "PENDING" } {
  const won = legs.filter((l) => l.result === "WON").length;
  const lost = legs.filter((l) => l.result === "LOST").length;
  const pending = legs.filter((l) => l.result == null).length;
  return { won, lost, pending, state: lost ? "LOST" : pending ? "PENDING" : "WON" };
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

/** Série en cours à la fin de la forme : « VVV » → 3 victoires ; « NDD » → 3 matchs sans victoire. */
function run(form: string) {
  if (!form) return { wins: 0, winless: 0 };
  let wins = 0, winless = 0;
  for (const r of [...form].reverse()) {
    if (r === "V" && !winless) wins++;
    else if (r !== "V" && !wins) winless++;
    else break;
  }
  return { wins, winless };
}

/** Première phrase d'un texte, si elle est courte. */
function firstSentence(text: string | null | undefined, max = 90) {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  const one = t.split(/(?<=[.!?])\s/)[0] ?? "";
  return one && one.length <= max ? one.replace(/[.]$/, "") : null;
}

/** Deux raisons courtes au plus pour la story : séries en cours, puis l'argument du Lab s'il tient en une ligne. */
export function storyReasons(s: Pick<MatchStory, "home" | "away" | "pick">): string[] {
  const out: string[] = [];
  for (const t of [s.home, s.away]) {
    const r = run(t.form);
    if (r.wins >= 3) out.push(`⚡ ${t.name} : ${r.wins} victoires de suite`);
    else if (r.winless >= 3) out.push(`📉 ${t.name} : ${r.winless} matchs sans victoire`);
  }
  const why = firstSentence(s.pick?.why);
  if (why) out.unshift(`🧠 ${why}`);
  return out.slice(0, 2);
}

/** Avantage du prono sur la cote : chance × cote − 1 (null si inconnu). */
export function edge(pick: MatchStory["pick"]) {
  return pick?.probability != null ? pick.probability * pick.odds - 1 : null;
}

/** Points pris sur la forme (V = 3, N = 1). */
export const formPoints = (form: string) => [...form].reduce((a, r) => a + (r === "V" ? 3 : r === "N" ? 1 : 0), 0);
