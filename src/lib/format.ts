import { APP_LOCALE, APP_TIMEZONE, DEFAULT_CURRENCY } from "./config";

export function formatMoney(value: number, currency = DEFAULT_CURRENCY, signed = false) {
  const s = new Intl.NumberFormat(APP_LOCALE, {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(Math.abs(value));
  if (!signed) return value < 0 ? `-${s}` : s;
  if (value > 0) return `+${s}`;
  if (value < 0) return `−${s}`;
  return s;
}

/** ratio 0.125 -> "+12,5 %" ; null -> "—" */
export function formatPct(ratio: number | null, signed = true) {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  const s = new Intl.NumberFormat(APP_LOCALE, {
    style: "percent",
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  }).format(Math.abs(ratio));
  if (!signed) return ratio < 0 ? `-${s}` : s;
  if (ratio > 0) return `+${s}`;
  if (ratio < 0) return `−${s}`;
  return s;
}

export function formatOdds(v: number) {
  return new Intl.NumberFormat(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

export function formatTime(d: Date) {
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(d);
}

export function formatDay(d: Date) {
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIMEZONE, weekday: "short", day: "2-digit", month: "short" }).format(d);
}

export function formatDateTime(d: Date) {
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/** Clé de jour "YYYY-MM-DD" dans le fuseau de l'application. */
export function dayKey(d: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function formatRelative(d: Date, now: Date) {
  const diff = (d.getTime() - now.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(APP_LOCALE, { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  return rtf.format(Math.round(diff / 86400), "day");
}
