import { betType, bilanLine, type LabLeg } from "./lab-bilan";

/**
 * Bilan de la semaine (partie pure, testée) : du lundi au dimanche (heure de Paris), mes paris réglés contre les
 * pronostics du Lab, mon meilleur pari, le résultat jour par jour et ce qu'il faut retenir.
 */
export interface WeekBet {
  id: string;
  kind: string;
  market: string;
  label: string;
  odds: number;
  stake: number;
  status: string;
  profit: number;
  at: Date;
}

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
export const parisDayKey = (d: Date) => DAY.format(d);
const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Lundi (clé AAAA-MM-JJ) de la semaine qui contient `now` (heure de Paris). */
export function mondayOf(now: Date): string {
  const key = parisDayKey(now);
  const dow = (new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7; // lundi = 0
  return addDays(key, -dow);
}
/** Dernière semaine complète : celle d'avant la semaine en cours. */
export const lastWeekMonday = (now: Date) => addDays(mondayOf(now), -7);
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

export function weekReport(bets: WeekBet[], lab: LabLeg[], monday: string) {
  const days = weekDays(monday);
  const inWeek = <T extends { at?: Date; createdAt?: Date }>(x: T) => days.includes(parisDayKey((x.at ?? x.createdAt)!));
  const mine = bets.filter((b) => (b.status === "WON" || b.status === "LOST") && inWeek(b));
  const staked = mine.reduce((a, b) => a + b.stake, 0);
  const profit = Math.round(mine.reduce((a, b) => a + b.profit, 0) * 100) / 100;
  const best = [...mine].filter((b) => b.profit > 0).sort((a, b) => b.profit - a.profit)[0] ?? null;
  const perDay = days.map((d) => {
    const list = mine.filter((b) => parisDayKey(b.at) === d);
    return { day: d, profit: Math.round(list.reduce((a, b) => a + b.profit, 0) * 100) / 100, n: list.length };
  });
  // à retenir : le type de pari qui m'a le plus rapporté, et celui qui m'a le plus coûté
  const byType = new Map<string, { n: number; won: number; profit: number }>();
  for (const b of mine) {
    const t = b.kind === "COMBO" ? "Combinés" : betType(b.market) === "Autres" ? "Autres paris" : `Paris « ${betType(b.market).toLowerCase()} »`;
    const x = byType.get(t) ?? { n: 0, won: 0, profit: 0 };
    x.n++;
    x.won += Number(b.status === "WON");
    x.profit += b.profit;
    byType.set(t, x);
  }
  const types = [...byType.entries()].sort((a, b) => b[1].profit - a[1].profit);
  const notes: string[] = [];
  const top = types[0];
  if (top && top[1].profit > 0) notes.push(`${top[0]} : ${top[1].won}/${top[1].n} gagnés, ${money(top[1].profit)}.`);
  const worst = types.at(-1);
  if (worst && worst !== top && worst[1].profit < 0) notes.push(`${worst[0]} : ${money(worst[1].profit)}, à surveiller.`);
  const labWeek = lab.filter(inWeek);
  return {
    monday,
    sunday: days[6]!,
    me: { n: mine.length, won: mine.filter((b) => b.status === "WON").length, profit, roi: staked ? profit / staked : null },
    lab: bilanLine(labWeek),
    best,
    perDay,
    notes,
  };
}
export type WeekReport = ReturnType<typeof weekReport>;

function money(x: number) {
  return `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2).replace(".", ",")} €`;
}
