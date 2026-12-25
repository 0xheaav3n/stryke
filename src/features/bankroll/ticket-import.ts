import { round2 } from "./calc";
import { resolveLegs, totalOdds, type LegStatus } from "./combo";

/**
 * Import de tickets joués chez un bookmaker (texte collé), pour les suivre dans la bankroll.
 *
 * Un ticket par bloc (lignes vides entre deux tickets) :
 *
 *   Combiné · 17/12 18:20 · mise 10,00 · gains 22,30
 *   Ajax Amsterdam – Getafe · Nombre de buts · Plus de 1,5 · 1,09 · gagné
 *   Atalanta – Mjallby · Résultat · Atalanta · 1,16 · gagné
 *
 * En-tête : « Combiné » ou « Simple », puis la date (jj/mm[/aaaa] [hh:mm]), la mise et, si le ticket est réglé, les
 * gains affichés par le bookmaker (bonus compris). Sélection : match, pari, choix, cote, résultat (gagné, perdu,
 * remboursé ; rien = en attente). Les séparateurs « · » et « | » sont acceptés.
 * Freebet : « Freebet » dans l'en-tête (« Combiné freebet · … » ou « Freebet · … ») ; les gains sont alors ceux du
 * bookmaker sans la mise offerte (mise × (cote − 1)).
 * Cashout : « Cashout » dans l'en-tête (« Combiné cashout · … · gains 2,12 ») : le ticket est clos au montant
 * récupéré, quel que soit ensuite le résultat des sélections (résultat compté : gains − mise).
 * Les paris courants sont traduits dans les noms de l'application (Résultat → 1X2, Nombre de buts → Plus/Moins…),
 * pour que le bilan du Lab reconnaisse un pronostic joué.
 */

export interface TicketLeg {
  home: string;
  away: string;
  matchLabel: string;
  market: string;
  selection: string;
  odds: number;
  status: LegStatus;
}
export interface Ticket {
  placedAt: Date;
  stake: number;
  /** gains affichés par le bookmaker (mise comprise), si le ticket est réglé */
  payout: number | null;
  legs: TicketLeg[];
  /** cote totale arrondie, comme dans l'application */
  odds: number;
  status: "PENDING" | "WON" | "LOST" | "VOID";
  settledOdds: number | null;
  /** mise offerte par le bookmaker */
  freebet: boolean;
  /** complément au gain (boost du bookmaker, arrondi de la cote) pour retrouver exactement ses gains ;
   *  pour un cashout, montant récupéré moins la mise */
  bonus: number | null;
  /** ticket clos avant la fin au montant proposé par le bookmaker */
  cashout: boolean;
}
export interface ImportResult {
  tickets: Ticket[];
  errors: string[];
}

const num = (s: string) => Number(s.replace(/\s/g, "").replace("€", "").replace(",", "."));
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function statusOf(s: string | undefined): LegStatus | null {
  const t = norm(s ?? "");
  if (!t || /^(en attente|en cours|attente)$/.test(t)) return "PENDING";
  if (/^(gagne|gagnee|valide|ok|oui)$/.test(t) || /[✓✅]/.test(s ?? "")) return "WON";
  if (/^(perdu|perdue|ko)$/.test(t) || /[✗❌]/.test(s ?? "")) return "LOST";
  if (/^(rembourse|remboursee|annule|annulee)$/.test(t)) return "VOID";
  return null;
}

const OU = /^(plus|moins) de (\d+(?:[.,]\d)?)$/i;
const ouSel = (s: string) => {
  const m = OU.exec(s.trim());
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1).toLowerCase()} de ${m[2]!.replace(".", ",")}` : null;
};

/** Pari du bookmaker → marché et code de l'application, quand une correspondance sûre existe. */
export function normalizeBet(home: string, away: string, market: string, selection: string): { market: string; selection: string } {
  const m = norm(market);
  const s = norm(selection);
  const side = (team: string) => {
    const t = norm(team);
    if (!t) return null;
    const h = norm(home), a = norm(away);
    if (t === h || h.includes(t) || t.includes(h)) return "1";
    if (t === a || a.includes(t) || t.includes(a)) return "2";
    return null;
  };
  if (m === "resultat" || m === "resultat du match" || m === "1n2" || m === "1x2") {
    if (s === "nul" || s === "match nul" || s === "x") return { market: "1X2", selection: "X" };
    const code = s === "1" || s === "2" ? s : side(selection);
    if (code) return { market: "1X2", selection: code };
  }
  if (m === "double chance") {
    // « Aston Villa ou match nul », « Lens ou Lille », « 1X »
    if (["1x", "x2", "12"].includes(s)) return { market: "Double chance", selection: s.toUpperCase() };
    const parts = selection.split(/\s+ou\s+/i).map((p) => p.trim());
    if (parts.length === 2) {
      const codes = parts.map((p) => (/^(match )?nul$/i.test(p) || p.toLowerCase() === "x" ? "X" : side(p)));
      if (codes.every(Boolean) && codes[0] !== codes[1]) {
        const set = new Set(codes);
        const sel = set.has("1") && set.has("X") ? "1X" : set.has("X") && set.has("2") ? "X2" : set.has("1") && set.has("2") ? "12" : null;
        if (sel) return { market: "Double chance", selection: sel };
      }
    }
  }
  if (m === "les 2 equipes marquent" || m === "les deux equipes marquent") {
    if (s === "oui" || s === "non") return { market: "Les deux équipes marquent", selection: s === "oui" ? "Oui" : "Non" };
  }
  const ou = ouSel(selection);
  if (ou && (m === "nombre de buts" || m === "nombre total de buts" || m === "plus moins")) {
    const line = ou.split(" de ")[1]!;
    if (/,5$/.test(line)) return { market: `Plus/Moins ${line}`, selection: ou };
  }
  const team = /^nombre de buts (?:de |d )(.+)$/.exec(m);
  if (ou && team) {
    const code = side(team[1]!);
    if (code) return { market: code === "1" ? "Buts domicile" : "Buts extérieur", selection: ou };
  }
  return { market: market.trim(), selection: selection.trim() };
}

function parseDate(header: string, now: Date): Date | null {
  const d = /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(header);
  if (!d) return null;
  const t = /(\d{1,2})\s*[h:]\s*(\d{2})/.exec(header.slice(d.index + d[0].length));
  const day = Number(d[1]), month = Number(d[2]);
  let year = d[3] ? Number(d[3].length === 2 ? `20${d[3]}` : d[3]) : now.getUTCFullYear();
  const hh = t ? Number(t[1]) : 12, mm = t ? Number(t[2]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hh > 23 || mm > 59) return null;
  // heure de Paris (UTC+1 en hiver, UTC+2 en été) : approximation suffisante pour l'ordre des paris
  const build = (y: number) => {
    const utc = Date.UTC(y, month - 1, day, hh, mm);
    const off = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Paris", timeZoneName: "shortOffset" }).formatToParts(new Date(utc)).find((p) => p.type === "timeZoneName")?.value;
    const h = Number(/GMT([+-]\d+)/.exec(off ?? "")?.[1] ?? 1);
    return new Date(utc - h * 3600_000);
  };
  let date = build(year);
  // sans année : un ticket « dans le futur » date de l'an passé
  if (!d[3] && date.getTime() > now.getTime() + 86400_000) date = build(--year);
  return date;
}

function parseBlock(lines: string[], now: Date, n: number): { ticket: Ticket | null; error: string | null } {
  const where = `Ticket ${n}`;
  const header = lines[0]!;
  if (!/^(combin|simple|freebet|free bet)/i.test(norm(header))) return { ticket: null, error: `${where} : la première ligne doit commencer par « Combiné », « Simple » ou « Freebet ».` };
  const freebet = /\bfree ?bet\b/.test(norm(header));
  const cashout = /\bcash ?out\b/.test(norm(header));
  const placedAt = parseDate(header, now);
  if (!placedAt) return { ticket: null, error: `${where} : date introuvable (ex. 17/12 16:39).` };
  const stakeM = /mise\s*:?\s*([\d\s]+(?:[.,]\d+)?)/i.exec(header);
  const stake = stakeM ? num(stakeM[1]!) : NaN;
  if (!(stake > 0)) return { ticket: null, error: `${where} : mise introuvable (ex. mise 5,00).` };
  const payM = /gains?\s*:?\s*([\d\s]+(?:[.,]\d+)?)/i.exec(header);
  const payout = payM ? num(payM[1]!) : null;

  const legs: TicketLeg[] = [];
  for (const [i, line] of lines.slice(1).entries()) {
    const parts = line.split(/\s+[·|]\s+|\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 4) return { ticket: null, error: `${where}, ligne ${i + 2} : il faut match · pari · choix · cote (· résultat).` };
    const [match, market, selection, oddsText, resultText] = parts as [string, string, string, string, string | undefined];
    const teams = match.split(/\s+[–—-]\s+|\s+vs\.?\s+/i);
    if (teams.length !== 2) return { ticket: null, error: `${where}, ligne ${i + 2} : écrivez le match « Équipe A – Équipe B ».` };
    const odds = num(oddsText);
    if (!(odds >= 1.01 && odds <= 1000)) return { ticket: null, error: `${where}, ligne ${i + 2} : cote invalide (« ${oddsText} »).` };
    const status = statusOf(resultText);
    if (!status) return { ticket: null, error: `${where}, ligne ${i + 2} : résultat inconnu (« ${resultText} ») : gagné, perdu ou remboursé.` };
    const [home, away] = teams.map((t) => t.trim()) as [string, string];
    legs.push({ home, away, matchLabel: `${home} – ${away}`, ...normalizeBet(home, away, market, selection), odds, status });
  }
  if (!legs.length) return { ticket: null, error: `${where} : aucune sélection sous l'en-tête.` };
  if (/^simple/i.test(norm(header)) && legs.length > 1) return { ticket: null, error: `${where} : un « Simple » n'a qu'une sélection.` };

  const odds = totalOdds(legs);
  if (cashout) {
    if (payout === null) return { ticket: null, error: `${where} : indiquez le montant récupéré au cashout (ex. gains 2,12).` };
    if (freebet) return { ticket: null, error: `${where} : cashout d'un freebet non pris en charge.` };
    return { ticket: { placedAt, stake, payout, legs, odds, status: "VOID", settledOdds: 1, freebet, bonus: round2(payout - stake), cashout }, error: null };
  }
  const r = resolveLegs(legs);
  let bonus: number | null = null;
  if (r.status === "WON" && payout !== null && r.effectiveOdds) {
    // freebet : le bookmaker ne rend pas la mise offerte
    const expected = stake * (r.effectiveOdds - (freebet ? 1 : 0));
    const extra = round2(payout - expected);
    // un boost reste petit devant le gain : un écart plus grand est une faute de frappe (mise, cote ou gains)
    if (extra < -0.05 || extra > 0.2 * expected)
      return { ticket: null, error: `${where} : gains de ${payout.toFixed(2).replace(".", ",")} € éloignés de ${freebet ? "mise × (cote − 1)" : "mise × cote"} (${expected.toFixed(2).replace(".", ",")} €). Vérifiez la mise, les cotes ou les gains.` };
    if (Math.abs(extra) >= 0.01) bonus = extra;
  }
  if (r.status === "LOST" && payout !== null && payout > 0)
    return { ticket: null, error: `${where} : une sélection est perdue mais les gains ne sont pas nuls.` };
  return { ticket: { placedAt, stake, payout, legs, odds, status: r.status, settledOdds: r.effectiveOdds, freebet, bonus, cashout }, error: null };
}

export function parseTickets(text: string, now = new Date()): ImportResult {
  const blocks = text
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length);
  const tickets: Ticket[] = [];
  const errors: string[] = [];
  blocks.forEach((b, i) => {
    const { ticket, error } = parseBlock(b, now, i + 1);
    if (ticket) tickets.push(ticket);
    if (error) errors.push(error);
  });
  if (!blocks.length) errors.push("Rien à importer : collez au moins un ticket.");
  return { tickets, errors };
}

const GENERIC = new Set(["club", "real", "united", "city", "sporting", "athletic", "atletico", "olympique", "racing", "inter", "dynamo", "dinamo", "lokomotiv", "union", "royal", "stade", "calcio", "football"]);

/**
 * Rapprochement d'un nom d'équipe du bookmaker avec celui de la base (« Atalanta Bergame » / « Atalanta BC ») : un mot
 * distinctif en commun. Les deux équipes d'un même match doivent correspondre, ce qui écarte les faux rapprochements.
 */
export function teamMatches(a: string, b: string) {
  const words = (s: string) => norm(s).split(" ").filter((w) => w.length >= 4 && !GENERIC.has(w));
  const x = words(a), y = words(b);
  if (norm(a) === norm(b)) return true;
  return x.some((w) => y.some((v) => v === w || (w.length >= 5 && v.length >= 5 && (v.startsWith(w) || w.startsWith(v)))));
}
