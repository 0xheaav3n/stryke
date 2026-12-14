import "server-only";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { followedMatchWhere } from "./scope";
import { scanMatch, settlePick, type PickKind, type ScanResult } from "@/server/agents/scan";

const KEY = "scan-picks";
const HORIZON_MS = 36 * 3600_000;
const KEEP_MS = 60 * 86400_000;

/** Avis enregistré avant le match : il ne change plus ensuite, pour un bilan honnête. */
interface StoredPick {
  kind: PickKind;
  label: string;
  p: number;
  odds: number | null;
  match: string;
  kickoff: string;
  at: string;
}

export interface ScanCard extends ScanResult {
  competition: string;
  kickoff: Date;
  home: { name: string; shortName: string; crest: string | null };
  away: { name: string; shortName: string; crest: string | null };
}

export interface ScanRecord {
  won: number;
  lost: number;
  /** derniers avis réglés, du plus récent au plus ancien */
  recent: { match: string; label: string; won: boolean; kickoff: Date }[];
}

async function readPicks(): Promise<Record<string, StoredPick>> {
  const row = await db.appState.findUnique({ where: { key: KEY } });
  try {
    return row ? (JSON.parse(row.value) as Record<string, StoredPick>) : {};
  } catch {
    return {};
  }
}

/**
 * Scan des matchs des 36 prochaines heures (compétitions suivies) : un avis par match quand les chiffres
 * le justifient, à partir des 7 derniers matchs à domicile / à l'extérieur en base. Le premier avis donné
 * pour un match est gardé pour le bilan ; il n'est plus modifié une fois enregistré.
 */
export async function getScan(now = new Date()): Promise<{ cards: ScanCard[]; scanned: number; record: ScanRecord }> {
  if (ACTIVE_PROVIDER_ID !== "real") return { cards: [], scanned: 0, record: { won: 0, lost: 0, recent: [] } };
  const upcoming = await db.match.findMany({
    where: { source: "real", status: "SCHEDULED", kickoff: { gt: now, lte: new Date(now.getTime() + HORIZON_MS) }, ...followedMatchWhere() },
    include: { homeTeam: true, awayTeam: true, competition: { select: { name: true } }, odds: true },
    orderBy: { kickoff: "asc" },
    take: 30,
  });
  const history = async (teamId: string) =>
    (
      await db.match.findMany({
        where: { source: "real", status: "FINISHED", kickoff: { lt: now }, homeScore: { not: null }, awayScore: { not: null }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
        select: { kickoff: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
        orderBy: { kickoff: "desc" },
        take: 20,
      })
    ).map((g) => ({ ...g, homeScore: g.homeScore!, awayScore: g.awayScore! }));

  const cards: ScanCard[] = [];
  for (const m of upcoming) {
    const [homeGames, awayGames] = await Promise.all([history(m.homeTeamId), history(m.awayTeamId)]);
    const r = scanMatch({
      matchId: m.id,
      home: { id: m.homeTeamId, name: m.homeTeam.name },
      away: { id: m.awayTeamId, name: m.awayTeam.name },
      homeGames,
      awayGames,
      odds: m.odds.map((o) => ({ market: o.market, selection: o.selection, price: o.price, bookmaker: o.bookmaker, avgPrice: o.avgPrice })),
    });
    if (r)
      cards.push({
        ...r,
        competition: m.competition.name,
        kickoff: m.kickoff,
        home: { name: m.homeTeam.name, shortName: m.homeTeam.shortName, crest: m.homeTeam.crestUrl },
        away: { name: m.awayTeam.name, shortName: m.awayTeam.shortName, crest: m.awayTeam.crestUrl },
      });
  }

  // enregistrement des nouveaux avis (avant le coup d'envoi) et nettoyage des anciens
  const picks = await readPicks();
  let dirty = false;
  for (const c of cards)
    if (!picks[c.matchId]) {
      picks[c.matchId] = { kind: c.pick.kind, label: c.pick.label, p: c.pick.p, odds: c.pick.odds, match: `${c.home.name} – ${c.away.name}`, kickoff: c.kickoff.toISOString(), at: now.toISOString() };
      dirty = true;
    }
  for (const [id, p] of Object.entries(picks))
    if (now.getTime() - new Date(p.kickoff).getTime() > KEEP_MS) {
      delete picks[id];
      dirty = true;
    }
  if (dirty) {
    const value = JSON.stringify(picks);
    await db.appState.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } }).catch(() => {});
  }
  // l'avis affiché est celui enregistré (stable), avec la cote du moment
  const shown = cards.map((c) => {
    const p = picks[c.matchId];
    return p && p.kind !== c.pick.kind ? { ...c, pick: { ...c.pick, label: p.label, kind: p.kind, p: p.p } } : c;
  });

  // bilan : avis dont le match est terminé
  const ids = Object.keys(picks);
  const done = ids.length
    ? await db.match.findMany({ where: { id: { in: ids }, status: "FINISHED" }, select: { id: true, homeScore: true, awayScore: true, kickoff: true } })
    : [];
  const settled = done
    .map((d) => ({ d, p: picks[d.id]!, res: settlePick(picks[d.id]!.kind, d.homeScore, d.awayScore) }))
    .filter((x) => x.res !== null)
    .sort((a, b) => b.d.kickoff.getTime() - a.d.kickoff.getTime());
  return {
    cards: shown,
    scanned: upcoming.length,
    record: {
      won: settled.filter((x) => x.res === "WON").length,
      lost: settled.filter((x) => x.res === "LOST").length,
      recent: settled.slice(0, 8).map((x) => ({ match: x.p.match, label: x.p.label, won: x.res === "WON", kickoff: x.d.kickoff })),
    },
  };
}
