/** Texte sans accents ni majuscules, pour chercher « atletico » et trouver « Atlético ». */
export const fold = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Surnoms courants : « barca » trouve Barcelona, « psg » trouve Paris Saint-Germain. */
const ALIASES: Record<string, string[]> = {
  barca: ["barcelona"], psg: ["paris saint-germain", "paris sg"], om: ["marseille"], ol: ["lyon"], asse: ["saint-etienne"], losc: ["lille"],
  atleti: ["atletico"], juve: ["juventus"], inter: ["internazionale", "inter"], milan: ["milan"], bayern: ["bayern"], bvb: ["dortmund"], gladbach: ["monchengladbach"],
  "man utd": ["manchester united"], "man united": ["manchester united"], "man city": ["manchester city"], spurs: ["tottenham"], wolves: ["wolverhampton"],
};

/** Score d'une correspondance : 0 = début du nom, 1 = début d'un mot, 2 = ailleurs, null = absent. */
export function matchScore(name: string, q: string): number | null {
  const w = fold(q);
  const alias = ALIASES[w];
  if (alias) {
    const s = alias.map((a) => baseScore(name, a)).filter((x): x is number => x !== null);
    if (s.length) return Math.min(...s);
  }
  return baseScore(name, q);
}

function baseScore(name: string, q: string): number | null {
  const n = fold(name), w = fold(q);
  if (!w) return null;
  if (n.startsWith(w)) return 0;
  if (n.split(/[\s\-'.]+/).some((part) => part.startsWith(w))) return 1;
  return n.includes(w) ? 2 : null;
}

/** Meilleurs résultats d'abord (début du nom, puis d'un mot), à égalité par ordre alphabétique. */
export function rankByName<T>(items: T[], q: string, nameOf: (x: T) => string | string[], limit: number): T[] {
  return items
    .map((x) => {
      const names = [nameOf(x)].flat();
      const scores = names.map((n) => matchScore(n, q)).filter((s): s is number => s !== null);
      return { x, s: scores.length ? Math.min(...scores) : null, n: names[0]! };
    })
    .filter((r) => r.s !== null)
    .sort((a, b) => a.s! - b.s! || a.n.localeCompare(b.n, "fr"))
    .slice(0, limit)
    .map((r) => r.x);
}
