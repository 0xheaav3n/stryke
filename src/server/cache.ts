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
