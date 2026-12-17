/**
 * Conseils sur un pari en préparation (simple ou combiné), en mots simples. Ils éclairent, ils n'interdisent rien :
 * la décision reste à l'utilisateur.
 */
export interface AdviceLeg {
  matchId: string | null;
  /** pronostic en clair (« Victoire de l'Inter ») */
  label: string;
  odds: number;
  /** chance selon nos chiffres, si la table a étudié ce pari */
  p: number | null;
  confiance: "forte" | "moyenne" | "faible" | null;
}
export interface Advice {
  tone: "ok" | "warn" | "info";
  text: string;
}

const n2 = (x: number) => x.toFixed(2).replace(".", ",");

export function comboAdvice(legs: AdviceLeg[], pool: AdviceLeg[] = []): { tips: Advice[]; suggest: AdviceLeg | null } {
  const tips: Advice[] = [];
  if (!legs.length) return { tips, suggest: null };
  const total = legs.reduce((a, l) => a * l.odds, 1);
  const inSlip = new Set(legs.map((l) => l.matchId).filter(Boolean));
  const suggest = pool.filter((p) => p.confiance === "forte" && p.matchId && !inSlip.has(p.matchId) && p.odds >= 1.3).sort((a, b) => (b.p ?? 0) - (a.p ?? 0))[0] ?? null;

  if (legs.length === 1) {
    const l = legs[0]!;
    if (l.confiance === "faible") tips.push({ tone: "warn", text: "Confiance faible : un simple à petite mise, ou rien." });
    if (l.odds < 1.5) tips.push({ tone: "info", text: `Cote ${n2(l.odds)} en simple : le gain est modeste. L'associer à un autre pronostic solide peut le valoriser.` });
    else if (l.confiance === "forte") tips.push({ tone: "ok", text: "Pronostic en confiance forte : il tient très bien seul." });
    return { tips, suggest: l.odds < 1.5 ? suggest : null };
  }

  if (legs.every((l) => l.p !== null)) {
    const joint = legs.reduce((a, l) => a * l.p!, 1);
    tips.push({ tone: joint >= 0.35 ? "ok" : joint >= 0.2 ? "info" : "warn", text: `Environ ${Math.round(joint * 100)} % de chances que tout passe, selon nos chiffres (cote totale ${n2(total)}).` });
  }
  const weak = legs.filter((l) => l.confiance === "faible");
  if (weak.length) tips.push({ tone: "warn", text: `${weak.map((l) => l.label).join(", ")} : confiance faible, c'est le maillon fragile.` });
  const tiny = legs.filter((l) => l.odds < 1.25);
  if (tiny.length) tips.push({ tone: "info", text: `${tiny.map((l) => l.label).join(", ")} : cote sous 1,25, elle ajoute peu au gain mais peut tout faire perdre.` });
  if (legs.length > 4) tips.push({ tone: "warn", text: "Plus de 4 sélections : chaque match ajoute un risque et la marge des bookmakers se cumule." });
  if (total < 1.8) tips.push({ tone: "info", text: `Cote totale ${n2(total)} : le gain reste faible pour le risque de plusieurs matchs.` });
  if (legs.length <= 3 && legs.every((l) => l.confiance === "forte")) tips.push({ tone: "ok", text: "Combiné cohérent : uniquement des pronostics en confiance forte." });
  return { tips, suggest: legs.length < 4 ? suggest : null };
}
