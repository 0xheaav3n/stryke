import type { PropRate, Totals } from "./logic";

/**
 * Comparaison de deux joueurs (partie pure, testée) : une ligne par statistique, le meilleur des deux signalé
 * (le moins de cartons est le meilleur ; égalité : aucun).
 */
export interface CompareSide {
  season: Totals;
  props: PropRate[];
  /** chance de marquer au prochain match (modèle joueurs), null si inconnue */
  nextScore: number | null;
}
export interface CompareRow {
  label: string;
  a: string;
  b: string;
  better: "a" | "b" | null;
}

const n1 = (x: number) => x.toFixed(1).replace(".", ",");
const per = (x: number, n: number) => (n ? x / n : 0);

export function compareRows(a: CompareSide, b: CompareSide): CompareRow[] {
  const row = (label: string, va: number | null, vb: number | null, fmt: (x: number) => string, lowerBetter = false): CompareRow => {
    const better = va == null || vb == null || Math.abs(va - vb) < 1e-9 ? null : (va > vb) !== lowerBetter ? "a" : "b";
    return { label, a: va == null ? "—" : fmt(va), b: vb == null ? "—" : fmt(vb), better };
  };
  const prop = (s: CompareSide, key: string) => s.props.find((p) => p.key === key)?.last10 ?? { hits: 0, n: 0 };
  const ga = prop(a, "goal"), gb = prop(b, "goal");
  return [
    row("Matchs joués", a.season.played, b.season.played, String),
    row("Buts", a.season.goals, b.season.goals, String),
    row("Passes décisives", a.season.assists, b.season.assists, String),
    row("Buts par match", per(a.season.goals, a.season.played), per(b.season.goals, b.season.played), (x) => x.toFixed(2).replace(".", ",")),
    row("Tirs par match", per(a.season.shots, a.season.played), per(b.season.shots, b.season.played), n1),
    row("Tirs cadrés par match", per(a.season.shotsOnTarget, a.season.played), per(b.season.shotsOnTarget, b.season.played), n1),
    row("Fautes subies par match", per(a.season.foulsSuffered, a.season.played), per(b.season.foulsSuffered, b.season.played), n1),
    { ...row("A marqué (10 derniers)", ga.n ? ga.hits / ga.n : null, gb.n ? gb.hits / gb.n : null, () => ""), a: ga.n ? `${ga.hits}/${ga.n}` : "—", b: gb.n ? `${gb.hits}/${gb.n}` : "—" },
    row("Cartons", a.season.yellow + a.season.red, b.season.yellow + b.season.red, String, true),
    row("Buteur au prochain match", a.nextScore, b.nextScore, (x) => `${Math.round(x * 100)} %`),
  ];
}
