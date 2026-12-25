import type { EspnEvent } from "./espn";

/**
 * Direct par ESPN (JSON public, sans clé) : score, statut, minute et buteurs des matchs en cours, pour toutes les
 * compétitions suivies. football-data.org reste la source du calendrier et des classements ; ESPN ne fait que
 * mettre à jour les matchs déjà en base. Partie pure (testée) : lecture, rapprochement des matchs, buts.
 */

/** Ligue ESPN de chaque compétition suivie (codes internes). */
export const ESPN_SLUG: Record<string, string> = {
  PL: "eng.1",
  ELC: "eng.2",
  PD: "esp.1",
  SA: "ita.1",
  BL1: "ger.1",
  FL1: "fra.1",
  DED: "ned.1",
  PPL: "por.1",
  CL: "uefa.champions",
  FL2: "fra.2",
  BE1: "bel.1",
  DSL: "den.1",
  SPFL: "sco.1",
  SAU: "ksa.1",
  EL: "uefa.europa",
  ECL: "uefa.europa.conf",
  CDF: "fra.coupe_de_france",
  EFL: "eng.league_cup",
  FAC: "eng.fa",
  CDR: "esp.copa_del_rey",
  CIT: "ita.coppa_italia",
  DFB: "ger.dfb_pokal",
  KNVB: "ned.cup",
  TCP: "por.taca.portugal",
};

export interface LiveGoal {
  minute: number;
  side: "HOME" | "AWAY";
  player: string;
  detail: string | null;
}
export interface LiveUpdate {
  status: "SCHEDULED" | "LIVE" | "FINISHED" | "POSTPONED" | "CANCELLED";
  phase: "IN_PLAY" | "PAUSED" | "EXTRA_TIME" | "PENALTY_SHOOTOUT" | null;
  minute: number | null;
  injuryTime: number | null;
  homeScore: number | null;
  awayScore: number | null;
  goals: LiveGoal[];
}

type Detail = {
  type?: { text?: string };
  clock?: { displayValue?: string };
  team?: { id?: string };
  scoringPlay?: boolean;
  penaltyKick?: boolean;
  ownGoal?: boolean;
  shootout?: boolean;
  athletesInvolved?: { displayName?: string }[];
};

function statusOf(s: EspnEvent["status"]): Pick<LiveUpdate, "status" | "phase"> | null {
  const name = s.type.name;
  if (/POSTPONED|DELAYED/.test(name)) return { status: "POSTPONED", phase: null };
  if (/CANCEL|ABANDON|FORFEIT/.test(name)) return { status: "CANCELLED", phase: null };
  if (s.type.state === "pre") return { status: "SCHEDULED", phase: null };
  if (s.type.state === "post") return s.type.completed === false ? null : { status: "FINISHED", phase: null };
  if (s.type.state === "in") {
    if (/HALFTIME|END_OF/.test(name)) return { status: "LIVE", phase: "PAUSED" };
    if (/SHOOTOUT/.test(name)) return { status: "LIVE", phase: "PENALTY_SHOOTOUT" };
    if (/EXTRA|OVERTIME/.test(name)) return { status: "LIVE", phase: "EXTRA_TIME" };
    return { status: "LIVE", phase: "IN_PLAY" };
  }
  return null;
}

/** « 67' » → 67 ; « 90'+5' » → 90 (+5). */
export function clockOf(c: string | undefined) {
  const m = /^(\d{1,3})'(?:\+(\d{1,2})')?$/.exec((c ?? "").trim());
  if (!m) return { minute: null, extra: null };
  const minute = Number(m[1]);
  const extra = m[2] ? Number(m[2]) : null;
  return { minute: minute <= 130 ? minute : null, extra: extra !== null && extra <= 30 ? extra : null };
}

const score = (v: string | null | undefined) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n < 40 ? n : null;
};

/** État d'un match ESPN : statut, minute, score et buts (tirs au but exclus). */
export function liveUpdateOf(e: EspnEvent): LiveUpdate | null {
  const c = e.competitions?.[0];
  const st = statusOf(e.status);
  const home = c?.competitors.find((x) => x.homeAway === "home");
  const away = c?.competitors.find((x) => x.homeAway === "away");
  if (!c || !st || !home || !away) return null;
  const { minute, extra } = st.status === "LIVE" && st.phase !== "PAUSED" ? clockOf(e.status.displayClock) : { minute: null, extra: null };
  const details = ((c as { details?: Detail[] }).details ?? []).filter((d) => d.scoringPlay && !d.shootout);
  const goals: LiveGoal[] = details.flatMap((d) => {
    const at = clockOf(d.clock?.displayValue);
    const player = d.athletesInvolved?.[0]?.displayName?.trim();
    const side = d.team?.id === home.team.id ? "HOME" : d.team?.id === away.team.id ? "AWAY" : null;
    if (at.minute === null || !player || !side) return [];
    const kind = d.ownGoal ? "contre son camp" : d.penaltyKick ? "penalty" : null;
    return [{ minute: at.minute, side, player: player.slice(0, 80), detail: [at.extra ? `${at.minute}'+${at.extra}` : null, kind].filter(Boolean).join(" · ") || null }];
  });
  const pre = st.status === "SCHEDULED" || st.status === "POSTPONED" || st.status === "CANCELLED";
  return {
    ...st,
    minute,
    injuryTime: extra,
    homeScore: pre ? null : score(home.score),
    awayScore: pre ? null : score(away.score),
    goals,
  };
}

/** Nom d'équipe réduit à ses mots distinctifs (accents, préfixes et suffixes de club retirés). */
export function teamKey(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["fc", "cf", "ac", "afc", "sc", "ssc", "as", "us", "ss", "sv", "vfb", "vfl", "tsg", "fk", "sl", "club", "de", "del", "calcio", "1", "cd", "ca", "rc", "rcd", "ud", "hotspur", "albion", "wanderers"].includes(w));
}

/** Deux noms désignent la même équipe : un mot distinctif commun, ou l'un contient l'autre. */
export function sameTeam(a: string, b: string, aliases: string[] = []) {
  for (const x of [a, ...aliases]) {
    const ka = teamKey(x), kb = teamKey(b);
    if (!ka.length || !kb.length) {
      if (x.toLowerCase() === b.toLowerCase()) return true;
      continue;
    }
    if (ka.some((w) => w.length >= 3 && kb.includes(w))) return true;
    const ja = ka.join(""), jb = kb.join("");
    if (ja.length >= 4 && jb.length >= 4 && (ja.includes(jb) || jb.includes(ja))) return true;
  }
  return false;
}

export interface DbLiveMatch {
  id: string;
  sourceRef: string;
  kickoff: Date;
  home: { name: string; aliases: string[] };
  away: { name: string; aliases: string[] };
}

/** Événement ESPN d'un match en base : même identifiant (matchs venus d'ESPN), sinon même horaire (±20 min) et mêmes équipes. */
export function findEvent(m: DbLiveMatch, events: EspnEvent[]): EspnEvent | null {
  if (m.sourceRef.startsWith("es-")) return events.find((e) => `es-${e.id}` === m.sourceRef) ?? null;
  return (
    events.find((e) => {
      if (Math.abs(new Date(e.date).getTime() - m.kickoff.getTime()) > 20 * 60_000) return false;
      const c = e.competitions?.[0];
      const h = c?.competitors.find((x) => x.homeAway === "home")?.team;
      const a = c?.competitors.find((x) => x.homeAway === "away")?.team;
      const names = (t?: { displayName?: string; shortDisplayName?: string }) => [t?.displayName, t?.shortDisplayName].filter((x): x is string => !!x);
      return names(h).some((n) => sameTeam(m.home.name, n, m.home.aliases)) && names(a).some((n) => sameTeam(m.away.name, n, m.away.aliases));
    }) ?? null
  );
}

const RANK: Record<string, number> = { SCHEDULED: 0, LIVE: 1, FINISHED: 2 };

/**
 * Garde-fou entre sources : un match ne revient jamais en arrière (terminé → en cours → à venir) et, en cours,
 * son score ne recule pas (une source en différé ne peut pas effacer un but déjà affiché).
 * Renvoie l'état à enregistrer.
 */
export interface Progress {
  status: string;
  homeScore: number | null;
  awayScore: number | null;
}
export function keepProgress(existing: Progress | null, incoming: Progress): Progress {
  if (!existing || !(existing.status in RANK) || !(incoming.status in RANK)) return incoming;
  if (RANK[incoming.status]! < RANK[existing.status]!) return existing;
  if (incoming.status === "LIVE" && existing.status === "LIVE") {
    const before = (existing.homeScore ?? 0) + (existing.awayScore ?? 0);
    const after = (incoming.homeScore ?? 0) + (incoming.awayScore ?? 0);
    if (after < before) return { ...incoming, homeScore: existing.homeScore, awayScore: existing.awayScore };
  }
  return incoming;
}
