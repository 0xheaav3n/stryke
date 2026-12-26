import "server-only";
import { db } from "@/server/db";
import { betProfit } from "@/features/bankroll/calc";
import { legPick } from "@/features/bankroll/combo";
import { lastWeekMonday, weekDays, weekReport, type WeekBet } from "@/features/bankroll/week-report";
import { labSettledLegs } from "./lab-advice";

/** Bilan d'une semaine (lundi donné, sinon la dernière semaine complète). */
export async function getWeekReport(monday: string | undefined, now = new Date()) {
  const mon = monday && /^\d{4}-\d{2}-\d{2}$/.test(monday) ? monday : lastWeekMonday(now);
  const days = weekDays(mon);
  const from = new Date(`${days[0]}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 1);
  const to = new Date(`${days[6]}T23:59:59Z`);
  to.setUTCDate(to.getUTCDate() + 1);
  const [rows, lab] = await Promise.all([
    db.bet.findMany({
      where: { isDemo: false, status: { in: ["WON", "LOST"] }, OR: [{ settledAt: { gte: from, lte: to } }, { settledAt: null, placedAt: { gte: from, lte: to } }] },
      select: { id: true, kind: true, market: true, selection: true, matchLabel: true, odds: true, settledOdds: true, stake: true, bonus: true, freebet: true, status: true, settledAt: true, placedAt: true, legs: { select: { id: true } } },
    }),
    labSettledLegs(now).catch(() => []),
  ]);
  const bets: WeekBet[] = rows.map((b) => ({
    id: b.id,
    kind: b.kind,
    market: b.market,
    label: b.kind === "COMBO" ? `Combiné x${b.legs.length}` : legPick(b.matchLabel, b.market, b.selection),
    odds: b.settledOdds ?? b.odds,
    stake: b.freebet ? 0 : b.stake,
    status: b.status,
    profit: betProfit(b),
    at: b.settledAt ?? b.placedAt,
  }));
  return weekReport(bets, lab, mon);
}
