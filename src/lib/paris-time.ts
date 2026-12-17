/** Minutes écoulées depuis minuit, heure de Paris (heure d'été comprise). */
export function parisMinutes(now: Date) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now).split(":").map(Number);
  return h! * 60 + m!;
}
