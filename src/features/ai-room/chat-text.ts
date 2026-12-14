/** Lecture des interventions du Lab (partagé entre composants serveur et client). */

/** Ce que chaque spécialiste regarde, en trois mots. */
export const ROLE: Record<string, string> = {
  DATA_SCIENTIST: "fiabilité des chiffres",
  SCOUT: "actus et terrain",
  QUANT: "les cotes",
  CONTRARIAN: "l'avocat du diable",
  CHAIRMAN: "décide",
};

export interface Vote {
  kind: "POUR" | "CONTRE" | "VETO" | "ANNULER" | "REEVALUER";
  pick: string;
  match: string | null;
  odds: string | null;
  reason: string;
}

/** Nettoyage des anciennes interventions (écrites avec des références et des sigles). */
export function tidy(s: string) {
  return s
    .replace(/\b(PRUDENT|EQUILIBRE|AUDACIEUX)\b/g, (t) => ({ PRUDENT: "Prudent", EQUILIBRE: "Équilibré", AUDACIEUX: "Audacieux" })[t]!)
    .replace(/\b(DATA SCIENTIST|DATA|SCOUT|QUANT|CONTRARIAN|CHAIRMAN)\b/g, (t) => (t === "DATA" ? "Data" : t.charAt(0) + t.slice(1).toLowerCase().replace(" s", " S")))
    // « sur M1 », « C1, C2 et C3 » : la référence et le mot qui l'introduit disparaissent ensemble
    .replace(/(?:\s+(?:sur|de|du|pour|avec|et|les|des))?\s+[CMN]\d+(?:\s*(?:,|et)\s*[CMN]\d+)*\b/g, "")
    .replace(/\s*\((?:M|C)\d+\)/g, "")
    .replace(/\s*\(N\d+(?:[,;][^)]*)?\)/g, "")
    .replace(/\b[CMN]\d+\b\s*/g, "")
    .replace(/p_march[ée]/gi, "le marché")
    .replace(/p_mod[èe]le/gi, "le modèle")
    .replace(/p_retenue/gi, "notre estimation")
    .replace(/\bEV\b/g, "rentabilité")
    .replace(/(\d)\s?pts\b/g, "$1 points")
    .replace(/@\s?(\d+[,.]\d+)/g, "à $1")
    .replace(/(L'Équipe|RMC Sport|So Foot|BBC Sport|Sky Sports|ESPN|The Guardian|The Athletic)\s+\(?\1\)?/g, "$1")
    .replace(/(\d+) chances? sur 10/g, (_, n: string) => `${Number(n) * 10} % de chances`)
    .replace(/moins d'1 chance sur 10/g, "moins de 10 % de chances")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();
}

const VOTE_LINE = /^(Pour|Contre|Veto|Annule|Réévalue) (.+?) — (.+)$/;
const KIND: Record<string, Vote["kind"]> = { Pour: "POUR", Contre: "CONTRE", Veto: "VETO", Annule: "ANNULER", "Réévalue": "REEVALUER" };

/** Découpe une intervention : argument, fait éventuel, votes, notes. */
export function parseMessage(content: string) {
  const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);
  const head = tidy(lines[0] ?? "");
  const points: string[] = [];
  const votes: Vote[] = [];
  const notes: string[] = [];
  for (const l of lines.slice(1)) {
    const v = VOTE_LINE.exec(l);
    if (v) {
      const parts = v[2]!.split(" · ");
      let pick = tidy(parts[0]!);
      let odds = parts.length >= 3 ? parts[parts.length - 1]! : null;
      if (!odds) {
        // ancien format : « C9 Swansea (M3) @1,50 »
        const m = /à (\d+,\d+)$/.exec(pick);
        if (m) {
          odds = m[1]!;
          pick = pick.slice(0, m.index).trim();
        }
      }
      votes.push({ kind: KIND[v[1]!]!, pick, match: parts.length >= 3 ? parts[1]! : null, odds, reason: tidy(v[3]!) });
    } else if (l.startsWith("•")) points.push(tidy(l.slice(1)));
    else notes.push(tidy(l.replace(/^\((.*)\)$/, "$1")));
  }
  return { head, points, votes, notes };
}

