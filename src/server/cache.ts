import "server-only";
import { revalidateTag } from "next/cache";

/**
 * Cache des lectures de données football (matchs, classements, direct) : les pages s'affichent sans
 * attendre la base distante. Invalidé dès que la mise à jour automatique apporte du nouveau.
 */
export const FOOTBALL_TAG = "football";

export function invalidateFootball() {
  try {
    revalidateTag(FOOTBALL_TAG, { expire: 0 });
  } catch {
    // hors requête (tâche de fond locale) : le cache expire de lui-même au bout de quelques minutes
  }
}

export const NEWS_TAG = "news";

export function invalidateNews() {
  try {
    revalidateTag(NEWS_TAG, { expire: 0 });
  } catch {
    /* hors requête */
  }
}

/** Bankroll (paris, capital) et analyses du Lab : invalidées par chaque écriture correspondante. */
export const BANKROLL_TAG = "bankroll";
export const LAB_TAG = "lab";

export function invalidateTag(tag: string) {
  try {
    revalidateTag(tag, { expire: 0 });
  } catch {
    /* hors requête */
  }
}
