/**
 * « À savoir » : les chiffres clés d'un match, écrits en phrases simples à partir des seules données réelles en base
 * (résultats, classement, buteurs de la saison, cotes). Aucune donnée n'est inventée : un fait sans donnée est omis.
 */

export interface FactStanding {
  teamId: string;
  position: number;
  played: number;
  won: number;
  draw: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

export interface FactResult {
  kickoff: Date;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number | null;
  awayScore: number | null;
  /** nom de l'adversaire, pour les confrontations */
  homeName?: string;
  awayName?: string;
  competition?: string;
}

export interface FactInput {
  now: Date;
  kickoff: Date;
  home: { id: string; name: string };
  away: { id: string; name: string };
  /** classement complet de la compétition du match (vide pour une coupe) */
  table: FactStanding[];
  /** 5 derniers matchs de chaque équipe, du plus récent au plus ancien */
  homeForm: FactResult[];
  awayForm: FactResult[];
  /** matchs de la saison dans la compétition : bilan à domicile de l'équipe qui reçoit, à l'extérieur du visiteur */
  season: FactResult[];
  /** meilleurs buteurs de la saison de chaque équipe */
  homeScorers: { name: string; goals: number; penalties: number }[];
  awayScorers: { name: string; goals: number; penalties: number }[];
  /** cotes 1X2 moyennes (1, X, 2) */
  odds1x2: { home: number; draw: number; away: number } | null;
  /** confrontations directes, de la plus récente à la plus ancienne */
  h2h: FactResult[];
}

export interface KeyFact {
  /** thème, pour l'icône : forme, classement, buts, terrain, buteur, repos, cotes, duel */
  kind: "form" | "table" | "goals" | "venue" | "scorer" | "rest" | "odds" | "h2h";
  text: string;
  source: string;
}

const dec = (n: number) => n.toFixed(1).replace(".", ",");
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

function score(r: FactResult, teamId: string) {
  const home = r.homeTeamId === teamId;
  const gf = (home ? r.homeScore : r.awayScore) ?? 0;
  const ga = (home ? r.awayScore : r.homeScore) ?? 0;
  return { gf, ga, res: gf > ga ? "V" : gf < ga ? "D" : "N" };
}

/** Forme : bilan des 5 derniers matchs, et la série en cours si elle est marquante (3 matchs ou plus). */
function formFact(name: string, teamId: string, rows: FactResult[]): string | null {
  const done = rows.filter((r) => r.homeScore != null && r.awayScore != null);
  if (done.length < 3) return null;
  const s = done.map((r) => score(r, teamId));
  const w = s.filter((x) => x.res === "V").length;
  const d = s.filter((x) => x.res === "N").length;
  const l = s.filter((x) => x.res === "D").length;
  const gf = s.reduce((a, x) => a + x.gf, 0);
  const ga = s.reduce((a, x) => a + x.ga, 0);
  const parts = [w && plural(w, "victoire"), d && plural(d, "nul"), l && plural(l, "défaite")].filter(Boolean).join(", ");
  let streak = "";
  const first = s[0].res;
  let n = 0;
  while (n < s.length && s[n].res === first) n++;
  const unbeaten = s.findIndex((x) => x.res === "D");
  const winless = s.findIndex((x) => x.res === "V");
  if (n >= 3) streak = first === "V" ? ` : ${n} victoires de suite` : first === "D" ? ` : ${n} défaites de suite` : ` : ${n} nuls de suite`;
  else if (unbeaten === -1 && s.length >= 4) streak = " : invaincu";
  else if (winless === -1 && s.length >= 4) streak = " : aucune victoire";
  else if (unbeaten >= 3) streak = ` : invaincu depuis ${unbeaten} matchs`;
  else if (winless >= 3) streak = ` : sans victoire depuis ${winless} matchs`;
  return `${name} sur ses ${done.length} derniers matchs : ${parts} (${gf} buts marqués, ${ga} encaissés)${streak}.`;
}

/** Rang d'une valeur dans le classement (1 = la plus haute, ou la plus basse si `low`). */
function rankOf(table: FactStanding[], teamId: string, f: (s: FactStanding) => number, low = false) {
  const sorted = [...table].filter((s) => s.played > 0).sort((a, b) => (low ? f(a) - f(b) : f(b) - f(a)));
  const i = sorted.findIndex((s) => s.teamId === teamId);
  return i < 0 ? null : { rank: i + 1, of: sorted.length };
}

function goalsFact(name: string, teamId: string, table: FactStanding[]): string | null {
  const s = table.find((x) => x.teamId === teamId);
  if (!s || s.played < 4) return null;
  const att = rankOf(table, teamId, (x) => x.goalsFor / x.played);
  const def = rankOf(table, teamId, (x) => x.goalsAgainst / x.played, true);
  if (!att || !def) return null;
  const n = att.of;
  // seulement les extrêmes : top 3 ou 3 derniers du championnat
  const label = (r: number, what: string) =>
    n < 10 ? "" : r <= 3 ? ` (${r === 1 ? "meilleure" : `${r}e meilleure`} ${what})` : r > n - 3 ? ` (${r === n ? "pire" : `${n - r + 1}e pire`} ${what})` : "";
  return `${name} marque ${dec(s.goalsFor / s.played)} but${s.goalsFor / s.played >= 2 ? "s" : ""} par match${label(att.rank, "attaque")} et en encaisse ${dec(s.goalsAgainst / s.played)}${label(def.rank, "défense")}.`;
}

function venueFact(name: string, teamId: string, season: FactResult[], side: "home" | "away"): string | null {
  const rows = season
    .filter((r) => (side === "home" ? r.homeTeamId : r.awayTeamId) === teamId && r.homeScore != null && r.awayScore != null)
    .sort((a, b) => b.kickoff.getTime() - a.kickoff.getTime())
    .slice(0, 6);
  if (rows.length < 3) return null;
  const s = rows.map((r) => score(r, teamId));
  const w = s.filter((x) => x.res === "V").length;
  const d = s.filter((x) => x.res === "N").length;
  const l = s.filter((x) => x.res === "D").length;
  const pts = (w * 3 + d) / rows.length;
  return `${name} sur ses ${rows.length} derniers matchs ${side === "home" ? "à domicile" : "à l'extérieur"} : ${w} V, ${d} N, ${l} D (${dec(pts)} point${pts >= 2 ? "s" : ""} par match).`;
}

function scorerFact(name: string, list: FactInput["homeScorers"]): string | null {
  const top = [...list].sort((a, b) => b.goals - a.goals).filter((p) => p.goals >= 2).slice(0, 2);
  if (!top.length) return null;
  const p = (x: (typeof top)[number]) => `${x.name} (${plural(x.goals, "but")}${x.penalties ? ` dont ${x.penalties} sur penalty` : ""})`;
  return `Buteurs de ${name} : ${top.map(p).join(", ")}.`;
}

function restFact(name: string, form: FactResult[], kickoff: Date): string | null {
  const last = form[0];
  if (!last) return null;
  const days = Math.floor((kickoff.getTime() - last.kickoff.getTime()) / 86400_000);
  return days >= 0 && days <= 3 ? `${name} a joué il y a ${plural(days, "jour")} seulement${last.competition ? ` (${last.competition})` : ""} : peu de récupération.` : null;
}

function oddsFact(i: FactInput): string | null {
  const o = i.odds1x2;
  if (!o) return null;
  const inv = [1 / o.home, 1 / o.draw, 1 / o.away];
  const sum = inv.reduce((a, b) => a + b, 0);
  const [ph, pd, pa] = inv.map((x) => Math.round((x / sum) * 100));
  const fav = ph >= pa ? { n: i.home.name, p: ph } : { n: i.away.name, p: pa };
  const gap = Math.abs(ph - pa);
  const verdict = gap < 8 ? "Match très ouvert selon les bookmakers" : fav.p >= 60 ? `${fav.n} nettement favori selon les bookmakers` : `${fav.n} favori selon les bookmakers`;
  return `${verdict} : ${i.home.name} ${ph} %, nul ${pd} %, ${i.away.name} ${pa} %.`;
}

function h2hFact(i: FactInput): string | null {
  const rows = i.h2h.filter((r) => r.homeScore != null && r.awayScore != null);
  if (!rows.length) return null;
  const s = rows.map((r) => score(r, i.home.id));
  const w = s.filter((x) => x.res === "V").length;
  const d = s.filter((x) => x.res === "N").length;
  const l = s.filter((x) => x.res === "D").length;
  const last = rows[0];
  const lastTxt = `${last.homeName ?? ""} ${last.homeScore}-${last.awayScore} ${last.awayName ?? ""}`.trim();
  return `Face à face (${plural(rows.length, "match")}) : ${i.home.name} ${w} V, ${d} N, ${l} D ; dernier : ${lastTxt} (${last.kickoff.toLocaleDateString("fr-FR", { month: "short", year: "numeric", timeZone: "Europe/Paris" })}).`;
}

export function buildKeyFacts(i: FactInput): KeyFact[] {
  const out: KeyFact[] = [];
  const push = (kind: KeyFact["kind"], text: string | null, source: string) => text && out.push({ kind, text, source });
  push("odds", oddsFact(i), "moyenne des bookmakers");
  const hs = i.table.find((s) => s.teamId === i.home.id);
  const as = i.table.find((s) => s.teamId === i.away.id);
  if (hs && as) {
    const gap = Math.abs(hs.points - as.points);
    push("table", `${i.home.name} ${hs.position}e (${hs.points} pts) contre ${i.away.name} ${as.position}e (${as.points} pts)${gap ? ` : ${plural(gap, "point")} d'écart` : " : à égalité de points"}.`, "classement");
  }
  push("form", formFact(i.home.name, i.home.id, i.homeForm), "résultats");
  push("form", formFact(i.away.name, i.away.id, i.awayForm), "résultats");
  push("venue", venueFact(i.home.name, i.home.id, i.season, "home"), "résultats");
  push("venue", venueFact(i.away.name, i.away.id, i.season, "away"), "résultats");
  push("goals", goalsFact(i.home.name, i.home.id, i.table), "classement");
  push("goals", goalsFact(i.away.name, i.away.id, i.table), "classement");
  push("scorer", scorerFact(i.home.name, i.homeScorers), "buteurs de la saison");
  push("scorer", scorerFact(i.away.name, i.awayScorers), "buteurs de la saison");
  push("rest", restFact(i.home.name, i.homeForm, i.kickoff), "calendrier");
  push("rest", restFact(i.away.name, i.awayForm, i.kickoff), "calendrier");
  push("h2h", h2hFact(i), "confrontations");
  return out;
}
