/**
 * Combiné sur un même match (partie pure, testée). Les sélections d'un même match ne sont pas indépendantes :
 * « plus de 2,5 buts » et « les deux équipes marquent » vont souvent ensemble. Leur chance commune se lit dans la
 * grille des scores (somme des scores qui les remplissent toutes), pas en multipliant les chances une à une.
 */

export interface Pick {
  id: string;
  group: string;
  label: string;
  /** vrai si le score (buts domicile, buts extérieur) remplit la sélection */
  test: (h: number, a: number) => boolean;
  /** marché et sélection de l'application, pour retrouver la cote */
  market?: string;
  selection?: string;
}

const ou = (line: number) => [
  { id: `o${line}`, label: `Plus de ${String(line).replace(".", ",")} buts`, test: (h: number, a: number) => h + a > line, market: `Plus/Moins ${String(line).replace(".", ",")}`, selection: `Plus de ${String(line).replace(".", ",")}` },
  { id: `u${line}`, label: `Moins de ${String(line).replace(".", ",")} buts`, test: (h: number, a: number) => h + a < line, market: `Plus/Moins ${String(line).replace(".", ",")}`, selection: `Moins de ${String(line).replace(".", ",")}` },
];

/** Sélections proposées pour un match (noms des équipes dans les libellés). */
export function picksFor(home: string, away: string): Pick[] {
  return [
    { id: "1", group: "Résultat", label: home, test: (h, a) => h > a, market: "1X2", selection: "1" },
    { id: "X", group: "Résultat", label: "Match nul", test: (h, a) => h === a, market: "1X2", selection: "X" },
    { id: "2", group: "Résultat", label: away, test: (h, a) => h < a, market: "1X2", selection: "2" },
    { id: "1X", group: "Double chance", label: `${home} ou nul`, test: (h, a) => h >= a, market: "Double chance", selection: "1X" },
    { id: "X2", group: "Double chance", label: `${away} ou nul`, test: (h, a) => h <= a, market: "Double chance", selection: "X2" },
    { id: "12", group: "Double chance", label: "Pas de nul", test: (h, a) => h !== a, market: "Double chance", selection: "12" },
    ...[1.5, 2.5, 3.5].flatMap(ou).map((p) => ({ ...p, group: "Buts" })),
    { id: "btts", group: "Les deux marquent", label: "Les deux marquent", test: (h, a) => h > 0 && a > 0, market: "Les deux équipes marquent", selection: "Oui" },
    { id: "nbtts", group: "Les deux marquent", label: "Une équipe ne marque pas", test: (h, a) => h === 0 || a === 0, market: "Les deux équipes marquent", selection: "Non" },
    { id: "h05", group: "Buts par équipe", label: `${home} marque`, test: (h) => h > 0 },
    { id: "h15", group: "Buts par équipe", label: `${home} marque 2+`, test: (h) => h > 1 },
    { id: "a05", group: "Buts par équipe", label: `${away} marque`, test: (_h, a) => a > 0 },
    { id: "a15", group: "Buts par équipe", label: `${away} marque 2+`, test: (_h, a) => a > 1 },
    { id: "hcs", group: "Buts par équipe", label: `${home} n'encaisse pas`, test: (_h, a) => a === 0 },
    { id: "acs", group: "Buts par équipe", label: `${away} n'encaisse pas`, test: (h) => h === 0 },
  ];
}

const share = (matrix: number[][], f: (h: number, a: number) => boolean) => {
  let p = 0;
  matrix.forEach((row, i) => row.forEach((v, j) => (f(i, j) ? (p += v) : 0)));
  return p;
};

export interface SameMatchPrice {
  /** chance que toutes les sélections passent ensemble */
  joint: number;
  /** chance de chacune */
  each: number[];
  /** produit des chances : ce que donnerait un combiné de matchs indépendants */
  naive: number;
  /** combiné impossible (sélections contradictoires) */
  impossible: boolean;
}

export function priceSameMatch(matrix: number[][], picks: Pick[]): SameMatchPrice {
  const each = picks.map((p) => share(matrix, p.test));
  const joint = share(matrix, (h, a) => picks.every((p) => p.test(h, a)));
  return { joint, each, naive: each.reduce((a, p) => a * p, 1), impossible: picks.length > 0 && joint < 1e-6 };
}
