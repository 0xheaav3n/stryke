/**
 * Rattachement d'un texte aux équipes connues. Prudence avant tout : un nom ambigu
 * (« Manchester », « Paris », « Nice ») n'est pas rattaché ; aucune association n'est forcée.
 */
import { norm } from "./categories";

export interface TeamNames {
  id: string;
  names: string[];
}

/** Surnoms usuels (clé : forme normalisée du surnom ; valeur : jeton présent dans le nom officiel). */
const NICKNAMES: Record<string, string[]> = {
  psg: ["paris saint germain"],
  om: ["marseille"],
  ol: ["lyon", "lyonnais"],
  losc: ["lille"],
  barca: ["barcelona"],
  "man utd": ["manchester united"],
  "man united": ["manchester united"],
  "man city": ["manchester city"],
  spurs: ["tottenham"],
  juve: ["juventus"],
  bayern: ["bayern"],
  "atletico madrid": ["atletico"],
  atletico: ["atletico"],
  "real madrid": ["real madrid"],
  "inter milan": ["internazionale", "inter"],
  "ac milan": ["milan"],
  bvb: ["dortmund"],
  "dortmund": ["dortmund"],
  "the gunners": ["arsenal"],
  "les verts": ["saint etienne"],
};

/** Mots trop ambigus pour suffire seuls à identifier un club. */
const AMBIGUOUS = new Set(["nice", "paris", "manchester", "real", "united", "city", "inter", "athletic", "sporting", "racing", "union", "olympique", "milan", "madrid", "lens"]);
const STOP = new Set(["fc", "cf", "afc", "ac", "as", "sc", "ssc", "club", "de", "del", "la", "le", "the", "calcio", "cd", "ud", "sd", "rc", "rcd", "sv", "1", "and", "football", "futbol", "hotspur", "sad", "of", "us", "ogc", "stade", "olympique", "fk", "sk"]);

function phrases(name: string): string[] {
  const words = norm(name).trim().split(" ").filter(Boolean);
  const core = words.filter((w) => !STOP.has(w));
  const out = new Set<string>();
  if (words.length) out.add(words.join(" "));
  if (core.length) out.add(core.join(" "));
  return [...out].filter((p) => p.length >= 3);
}

export interface TeamHit {
  teamId: string;
  alias: string;
  confidence: number;
}

/** Équipes clairement citées dans le texte. */
export function linkTeams(text: string, teams: TeamNames[]): TeamHit[] {
  const t = norm(text);
  const hits = new Map<string, TeamHit>();
  const byPhrase = new Map<string, Set<string>>();
  const add = (phrase: string, teamId: string) => {
    const set = byPhrase.get(phrase) ?? new Set<string>();
    set.add(teamId);
    byPhrase.set(phrase, set);
  };
  for (const team of teams) for (const n of team.names) for (const p of phrases(n)) add(p, team.id);
  for (const [nick, targets] of Object.entries(NICKNAMES)) {
    for (const team of teams) {
      const all = team.names.map((n) => norm(n)).join(" ");
      if (targets.some((tg) => all.includes(` ${tg} `) || all.includes(` ${tg}`))) add(nick, team.id);
    }
  }
  for (const [phrase, ids] of byPhrase) {
    if (!t.includes(` ${phrase} `)) continue;
    const single = !phrase.includes(" ");
    if (single && (AMBIGUOUS.has(phrase) || phrase.length < 4) && !NICKNAMES[phrase]) continue;
    if (ids.size !== 1) continue; // le même nom désigne plusieurs équipes : on n'associe pas
    const teamId = [...ids][0];
    const confidence = single ? 0.75 : 0.95;
    const prev = hits.get(teamId);
    if (!prev || prev.confidence < confidence) hits.set(teamId, { teamId, alias: phrase, confidence });
  }
  return [...hits.values()];
}

/** Vrai si le nom apparaît littéralement dans le texte (garde-fou contre les entités inventées). */
export function appearsIn(name: string, text: string) {
  const n = norm(name).trim();
  return n.length >= 3 && norm(text).includes(` ${n} `);
}
