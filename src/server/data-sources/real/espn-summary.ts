/**
 * Fiche d'un match terminé selon ESPN (`summary?event=ID`, JSON public, sans clé) : statistiques des deux équipes,
 * statistiques de chaque joueur entré en jeu, compositions et cartons. Partie pure (testée) : lecture seulement,
 * l'enregistrement est fait par `espn-details.ts`.
 * ESPN ne publie pas de note des joueurs ni leurs passes : seules les données réellement fournies sont gardées.
 */

export interface EspnSummary {
  header?: { id?: string; competitions?: { date?: string; competitors?: { homeAway?: string; score?: string | null; team?: { id?: string; displayName?: string; color?: string | null; alternateColor?: string | null } }[] }[] };
  boxscore?: { teams?: { homeAway?: string; team?: { id?: string }; statistics?: { name?: string; displayValue?: string | null }[] }[] };
  rosters?: {
    homeAway?: string;
    team?: { id?: string };
    formation?: string | null;
    roster?: {
      starter?: boolean;
      jersey?: string | null;
      subbedIn?: boolean;
      athlete?: { id?: string; displayName?: string };
      position?: { abbreviation?: string | null } | null;
      stats?: { name?: string; value?: number | null }[];
    }[];
  }[];
  keyEvents?: { type?: { type?: string }; clock?: { displayValue?: string | null }; team?: { id?: string } | null; participants?: { athlete?: { displayName?: string } | null }[] }[];
}

export type Side = "HOME" | "AWAY";

export interface TeamStatRow {
  key: string;
  label: string;
  home: number;
  away: number;
  unit: string | null;
}

export interface PlayerLine {
  side: Side;
  ref: string;
  name: string;
  /** GK | DF | MF | FW */
  position: string | null;
  number: number | null;
  starter: boolean;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  foulsCommitted: number;
  foulsSuffered: number;
  yellow: number;
  red: number;
  offsides: number;
}

export interface CardEvent {
  minute: number;
  side: Side;
  type: "YELLOW" | "RED";
  player: string;
}

export interface ParsedSummary {
  stats: TeamStatRow[];
  players: PlayerLine[];
  /** compositions : titulaires et remplaçants entrés en jeu, numéro et poste (« SUB » : remplaçant, poste non fourni) */
  lineups: { side: Side; name: string; number: number; position: string; starter: boolean }[];
  formations: { home: string | null; away: string | null };
  cards: CardEvent[];
  /** couleurs officielles des deux clubs (« #rrggbb »), principale puis secondaire */
  colors: { home: string[]; away: string[] };
}

/** Statistiques d'équipe gardées, mêmes clés que celles de Flashscore (fiche du match, Lab). */
const TEAM_STATS: Record<string, { key: string; label: string; unit: string | null }> = {
  possessionPct: { key: "possession", label: "Possession", unit: " %" },
  totalShots: { key: "shots", label: "Tirs", unit: null },
  shotsOnTarget: { key: "shots_on_target", label: "Tirs cadrés", unit: null },
  wonCorners: { key: "corners", label: "Corners", unit: null },
  foulsCommitted: { key: "fouls", label: "Fautes", unit: null },
  yellowCards: { key: "yellow_cards", label: "Cartons jaunes", unit: null },
  redCards: { key: "red_cards", label: "Cartons rouges", unit: null },
  offsides: { key: "offsides", label: "Hors-jeu", unit: null },
  saves: { key: "saves", label: "Arrêts du gardien", unit: null },
  blockedShots: { key: "blocked_shots", label: "Tirs contrés", unit: null },
  passPct: { key: "pass_accuracy", label: "Passes réussies", unit: " %" },
  totalTackles: { key: "tackles", label: "Tacles", unit: null },
  interceptions: { key: "interceptions", label: "Interceptions", unit: null },
};

/** Poste ESPN (« CD-L », « CM-R », « LM », « CF-L »…) → GK | DF | MF | FW ; remplaçant (« SUB ») : inconnu. */
export function positionOf(abbr: string | null | undefined): string | null {
  const a = (abbr ?? "").toUpperCase().replace(/-[LR]$/, "");
  if (a === "G" || a === "GK") return "GK";
  if (/^(D|CD|LB|RB|LWB|RWB|SW)$/.test(a)) return "DF";
  if (/^(M|CM|DM|AM|LM|RM)$/.test(a)) return "MF";
  if (/^(F|FW|CF|ST|LW|RW|LF|RF|SS)$/.test(a)) return "FW";
  return null;
}

const num = (v: string | number | null | undefined) => {
  const n = typeof v === "number" ? v : v == null ? NaN : Number(String(v).replace(",", ".").replace("%", ""));
  return Number.isFinite(n) ? n : null;
};

/** « 45'+2' » → 45 ; « 84' » → 84 */
export const minuteOf = (clock: string | null | undefined) => {
  const m = /^(\d+)/.exec(clock ?? "");
  return m ? Number(m[1]) : null;
};

const hexColor = (c: string | null | undefined) => (c && /^[0-9a-f]{6}$/i.test(c) ? `#${c.toLowerCase()}` : null);
const teamColorsOf = (t?: { color?: string | null; alternateColor?: string | null }) => [hexColor(t?.color), hexColor(t?.alternateColor)].filter((c): c is string => !!c);

export function parseSummary(s: EspnSummary): ParsedSummary | null {
  const comp = s.header?.competitions?.[0];
  const homeId = comp?.competitors?.find((c) => c.homeAway === "home")?.team?.id;
  const awayId = comp?.competitors?.find((c) => c.homeAway === "away")?.team?.id;
  if (!homeId || !awayId) return null;
  const sideOf = (teamId?: string, homeAway?: string): Side | null => (teamId === homeId || homeAway === "home" ? "HOME" : teamId === awayId || homeAway === "away" ? "AWAY" : null);

  // statistiques d'équipe : seulement les lignes connues des deux côtés
  const values: Record<Side, Map<string, number>> = { HOME: new Map(), AWAY: new Map() };
  for (const t of s.boxscore?.teams ?? []) {
    const side = sideOf(t.team?.id, t.homeAway);
    if (!side) continue;
    for (const st of t.statistics ?? []) {
      const v = num(st.displayValue);
      if (st.name && v !== null) values[side].set(st.name, v);
    }
  }
  const stats: TeamStatRow[] = [];
  for (const [name, def] of Object.entries(TEAM_STATS)) {
    let h = values.HOME.get(name);
    let a = values.AWAY.get(name);
    if (h === undefined || a === undefined) continue;
    // ESPN donne la réussite des passes en part (0,8) : affichée en pourcentage
    if (name === "passPct" && h <= 1 && a <= 1) {
      h = Math.round(h * 100);
      a = Math.round(a * 100);
    }
    stats.push({ ...def, home: h, away: a });
  }

  const players: PlayerLine[] = [];
  const lineups: ParsedSummary["lineups"] = [];
  const formations = { home: null as string | null, away: null as string | null };
  for (const r of s.rosters ?? []) {
    const side = sideOf(r.team?.id, r.homeAway);
    if (!side) continue;
    if (side === "HOME") formations.home = r.formation ?? null;
    else formations.away = r.formation ?? null;
    for (const p of r.roster ?? []) {
      const st = new Map((p.stats ?? []).map((x) => [x.name ?? "", x.value ?? 0]));
      const played = (st.get("appearances") ?? 0) > 0 || p.starter || p.subbedIn;
      const id = p.athlete?.id;
      const name = p.athlete?.displayName?.trim();
      if (!played || !id || !name) continue;
      const position = positionOf(p.position?.abbreviation);
      const number = num(p.jersey ?? null);
      const n = (k: string) => Math.max(0, Math.round(st.get(k) ?? 0));
      players.push({
        side,
        ref: `espn:${id}`,
        name,
        position,
        number,
        starter: !!p.starter,
        goals: n("totalGoals"),
        assists: n("goalAssists"),
        shots: n("totalShots"),
        shotsOnTarget: n("shotsOnTarget"),
        foulsCommitted: n("foulsCommitted"),
        foulsSuffered: n("foulsSuffered"),
        yellow: n("yellowCards"),
        red: n("redCards"),
        offsides: n("offsides"),
      });
      lineups.push({ side, name, number: number ?? 0, position: position ?? "SUB", starter: !!p.starter });
    }
  }

  const cards: CardEvent[] = [];
  for (const e of s.keyEvents ?? []) {
    const type = e.type?.type === "yellow-card" ? "YELLOW" : e.type?.type === "red-card" || e.type?.type === "yellow-red-card" ? "RED" : null;
    const side = sideOf(e.team?.id ?? undefined);
    const minute = minuteOf(e.clock?.displayValue);
    const player = e.participants?.[0]?.athlete?.displayName?.trim();
    if (type && side && minute !== null && player) cards.push({ minute, side, type, player });
  }
  const colors = {
    home: teamColorsOf(comp?.competitors?.find((c) => c.homeAway === "home")?.team),
    away: teamColorsOf(comp?.competitors?.find((c) => c.homeAway === "away")?.team),
  };
  return { stats, players, lineups, formations, cards, colors };
}
