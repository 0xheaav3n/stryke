/**
 * Détection des répétitions (fonctions pures) : un modèle local peut reformuler la même intervention
 * à chaque tour. L'application le mesure plutôt que de laisser le débat tourner en rond.
 */

function words(text: string) {
  return new Set(
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9%.,]+/g, " ")
      .split(" ")
      .filter((w) => w.length >= 4),
  );
}

/** Similarité de Jaccard entre deux textes (0 = rien en commun, 1 = mêmes mots). */
export function similarity(a: string, b: string) {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

export const REPEAT_THRESHOLD = 0.55;

/** Vrai si le texte reprend pour l'essentiel l'un des textes précédents. */
export function isRepeat(text: string, previous: string[], threshold = REPEAT_THRESHOLD) {
  return previous.some((p) => similarity(text, p) >= threshold);
}

/** Index du texte précédent le plus proche s'il dépasse le seuil, sinon -1. */
export function repeatSource(text: string, previous: string[], threshold = REPEAT_THRESHOLD) {
  let best = -1;
  let bestScore = threshold;
  previous.forEach((p, i) => {
    const s = similarity(text, p);
    if (s >= bestScore) {
      best = i;
      bestScore = s;
    }
  });
  return best;
}
