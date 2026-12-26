import "server-only";
import webpush from "web-push";
import { db } from "@/server/db";
import { DEFAULT_PREFS, betNote, liveNotes, type Note, type NotifyPrefs, type WatchState, type WatchedMatch } from "@/features/notify/events";
import { betProfit } from "@/features/bankroll/calc";
import { legPick } from "@/features/bankroll/combo";
import { getFavorites } from "./favorites";

/**
 * Notifications web push (gratuites, clés VAPID) : buts, coups d'envoi, fins de match et cartons rouges des matchs
 * où j'ai un pari en cours ou que joue une de mes équipes, rappel 1 h avant, pari gagné ou perdu.
 * Appelé à la fin de chaque mise à jour automatique des scores. Sans clés VAPID : rien.
 */
export function vapidPublicKey() {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || process.env.VAPID_PUBLIC_KEY?.trim() || null;
}
function ready() {
  const pub = vapidPublicKey(), priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || "mailto:notifications@stryke.invalid", pub, priv);
  return true;
}

const KEY = "push-watch";
type State = WatchState & { bets: string[] };

export const parsePrefs = (s: string | null | undefined): NotifyPrefs => {
  try {
    return { ...DEFAULT_PREFS, ...(JSON.parse(s || "{}") as Partial<NotifyPrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
};

export async function sendToAll(notes: Note[]) {
  if (!notes.length || !ready()) return 0;
  const subs = await db.pushSubscription.findMany();
  let sent = 0;
  for (const s of subs) {
    const prefs = parsePrefs(s.prefs);
    for (const n of notes) {
      if (!prefs[n.kind]) continue;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(n), { TTL: n.kind === "reminder" ? 3600 : 900, urgency: n.kind === "goal" ? "high" : "normal" });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        // abonnement expiré ou retiré par le téléphone
        if (code === 404 || code === 410) {
          await db.pushSubscription.delete({ where: { endpoint: s.endpoint } }).catch(() => {});
          break;
        }
      }
    }
  }
  return sent;
}

export async function pushTick(now = new Date()) {
  if (!ready()) return 0;
  if (!(await db.pushSubscription.count())) return 0;
  const row = await db.appState.findUnique({ where: { key: KEY } });
  let prev: State = { scores: {}, reds: [], reminded: [], bets: [] };
  try {
    if (row) prev = { ...prev, ...(JSON.parse(row.value) as Partial<State>) };
  } catch {
    // état illisible : on repart de zéro
  }
  const teamIds = [...((await getFavorites().catch(() => null))?.teams ?? [])];
  const [legs, favMatches] = await Promise.all([
    db.betLeg.findMany({ where: { status: "PENDING", matchId: { not: null }, bet: { status: "PENDING", isDemo: false } }, select: { matchId: true, market: true, selection: true, matchLabel: true } }),
    teamIds.length
      ? db.match.findMany({ where: { isDemo: false, kickoff: { gte: new Date(now.getTime() - 3 * 3600_000), lte: new Date(now.getTime() + 70 * 60_000) }, OR: [{ homeTeamId: { in: teamIds } }, { awayTeamId: { in: teamIds } }] }, select: { id: true } })
      : [],
  ]);
  const ids = [...new Set([...legs.map((l) => l.matchId!), ...favMatches.map((m) => m.id)])];
  const matches = ids.length
    ? await db.match.findMany({
        where: { id: { in: ids }, kickoff: { gte: new Date(now.getTime() - 4 * 3600_000), lte: new Date(now.getTime() + 70 * 60_000) } },
        select: { id: true, status: true, homeScore: true, awayScore: true, minute: true, kickoff: true, homeTeamId: true, awayTeamId: true, homeTeam: { select: { shortName: true, name: true } }, awayTeam: { select: { shortName: true, name: true } }, events: { where: { type: { in: ["GOAL", "RED"] } }, orderBy: { minute: "asc" }, select: { id: true, type: true, side: true, player: true, minute: true } } },
      })
    : [];
  const watched: WatchedMatch[] = matches.map((m) => ({
    id: m.id,
    home: m.homeTeam.shortName || m.homeTeam.name,
    away: m.awayTeam.shortName || m.awayTeam.name,
    status: m.status,
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    minute: m.minute,
    kickoff: m.kickoff,
    legs: legs.filter((l) => l.matchId === m.id).map((l) => ({ market: l.market, selection: l.selection, label: legPick(l.matchLabel, l.market, l.selection) })),
    favorite: teamIds.includes(m.homeTeamId) || teamIds.includes(m.awayTeamId),
    events: m.events,
  }));
  const { notes, next } = liveNotes(watched, prev, now);
  // paris réglés depuis le dernier passage (au premier passage : on note sans envoyer)
  const settled = await db.bet.findMany({
    where: { isDemo: false, status: { in: ["WON", "LOST"] }, settledAt: { gte: new Date(now.getTime() - 6 * 3600_000) } },
    select: { id: true, kind: true, status: true, market: true, selection: true, matchLabel: true, odds: true, settledOdds: true, stake: true, bonus: true, freebet: true, legs: { select: { id: true } } },
  });
  const first = !row;
  for (const b of settled) {
    if (prev.bets.includes(b.id)) continue;
    if (!first) notes.push(betNote({ id: b.id, status: b.status, profit: betProfit(b), label: b.kind === "COMBO" ? `Combiné x${b.legs.length}` : legPick(b.matchLabel, b.market, b.selection) }));
  }
  const state: State = { ...next, bets: [...new Set([...prev.bets, ...settled.map((b) => b.id)])].slice(-100) };
  const v = JSON.stringify(state);
  await db.appState.upsert({ where: { key: KEY }, create: { key: KEY, value: v }, update: { value: v } });
  return sendToAll(notes);
}
