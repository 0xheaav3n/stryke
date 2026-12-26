import type { TableMatch } from "@/server/agents/analyst-report";

/**
 * « Pourquoi en 3 points » (partie pure, testée) : la forme des deux équipes, l'enjeu ou les absences, et le prix,
 * tirés des données déjà réunies pour la table. À défaut de données, les phrases des consultants.
 */
export interface WhyPoint {
  icon: "forme" | "enjeu" | "absences" | "prix" | "avis";
  label: string;
  text: string;
}

const section = (m: TableMatch, id: string) => m.data.find((d) => d.title.startsWith(`${id} ·`));
const usable = (status?: string) => status !== "Indisponible" && status !== "Non vérifié" && status !== "Incertain";
const firstSentence = (t: string) => (t.match(/^.+?[.!?](\s|$)/)?.[0] ?? t).trim();
const pct = (x: number) => `${Math.round(x * 100)} %`;
const n2 = (x: number) => x.toFixed(2).replace(".", ",");

export function whyPoints(m: TableMatch): WhyPoint[] {
  const out: WhyPoint[] = [];
  // forme : bilan sur 5 matchs des deux équipes (« Real Sociedad 4V 0N 1D · Osasuna 1V 2N 2D »)
  const form = section(m, "04");
  if (form && usable(form.status)) {
    const five = form.lines
      .map((l) => /^(.+), 5 derniers : (\d+V \d+N \d+D)/.exec(l))
      .filter((x): x is RegExpExecArray => !!x)
      .map((x) => `${x[1]} ${x[2]}`);
    if (five.length) out.push({ icon: "forme", label: "Forme", text: `${five.join(" · ")} (5 derniers)` });
  }
  // absences confirmées, sinon l'enjeu au classement
  const players = section(m, "03");
  const news = players && usable(players.status) ? players.lines.find((l) => /absences|compositions officielles/i.test(l) && !/non vérifiées|non publiées/.test(l)) : undefined;
  if (news) out.push({ icon: "absences", label: "Absences", text: news });
  else {
    const stakes = (section(m, "06")?.lines ?? []).filter((l) => /\(\d+e\) :/.test(l) && !/enjeu comptable limité/.test(l));
    if (stakes.length) out.push({ icon: "enjeu", label: "Enjeu", text: stakes.join(" · ") });
  }
  // prix : la cote contre la chance estimée
  const b = m.pick;
  if (b) {
    const text = b.unpriced
      ? `pas de cote relevée : ${pct(b.p)} de chances, à jouer à partir de ${n2(b.odds)}`
      : b.ev >= 0.02
        ? `cote ${n2(b.odds)} pour ${pct(b.p)} de chances : la cote paie ${Math.round(b.ev * 100)} % de plus que le risque`
        : b.ev > -0.02
          ? `cote ${n2(b.odds)} pour ${pct(b.p)} de chances : prix juste`
          : `cote ${n2(b.odds)} pour ${pct(b.p)} de chances : cote un peu basse, à prendre seulement en combiné`;
    out.push({ icon: "prix", label: "Prix", text });
  }
  // compléter avec les consultants (Scout, puis Atlas) quand les données manquent
  for (const id of ["SCOUT", "DATA_SCIENTIST", "CONTRARIAN"]) {
    if (out.length >= 3) break;
    const v = m.voices.find((x) => x.id === id);
    if (v?.text) out.splice(out.length - (b ? 1 : 0), 0, { icon: "avis", label: id === "CONTRARIAN" ? "Attention" : "À noter", text: firstSentence(v.text) });
  }
  return out.slice(0, 3);
}
