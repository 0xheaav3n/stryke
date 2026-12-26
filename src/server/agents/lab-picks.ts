import { catalogue, compatible, type CatEntry } from "./catalogue";
import { settleByScore, legPick } from "@/features/bankroll/combo";
import { playerBets, type PlayerCandidate } from "@/features/matches/player-bets";

/**
 * Les pronos du Lab sur un match (partie pure, testée), sans regarder les cotes :
 * - probabilités du modèle de buts (forme, buts, tirs cadrés), corrigées par le calibrage ;
 * - confrontées aux séries des 10 derniers matchs des deux équipes ;
 * - trois paris : un prono sûr, une belle surprise (cote 1,80 à 3,20) et un pari joueur (tir cadré, buteur).
 * Les cotes n'interviennent qu'après : badge « valeur » quand le bookmaker paie plus que la chance du Lab, sinon
 * « cote minimale » à trouver. Corners et cartons laissés de côté (peu prévisibles, peu de données).
 */

export const ODDS_FLOOR = 1.2;
const SAFE_MIN_P = 0.6;
const SURPRISE_ODDS: [number, number] = [1.8, 3.2];
const SURPRISE_MIN_P = 0.32;
const VALUE_MIN = 0.03;
const SOT_MIN_P = 0.5;
const MIN_START_RATE = 0.7;

/** Marchés lisibles et logiques ; le reste du catalogue (scores exacts, écarts, mi-temps/fin…) n'est pas proposé. */
const LOGICAL = new Set([
  "1X2",
  "Double chance",
  "Plus/Moins 1,5",
  "Plus/Moins 2,5",
  "Plus/Moins 3,5",
  "Les deux équipes marquent",
  "Équipe marque",
  "Buts domicile",
  "Buts extérieur",
  "Sans encaisser",
  "Gagne sans encaisser",
  "Buts 1re mi-temps",
  "Buts 2e mi-temps",
  "Résultat + buts",
  "Double chance + buts",
  "Résultat + les deux marquent",
]);
/** marchés simples, préférés à chance égale */
const SIMPLE = new Set(["1X2", "Double chance", "Plus/Moins 1,5", "Plus/Moins 2,5", "Plus/Moins 3,5", "Les deux équipes marquent", "Équipe marque", "Buts domicile", "Buts extérieur"]);

export interface PastGame {
  gf: number;
  ga: number;
}

export interface PlayerIn extends PlayerCandidate {
  shotOnTarget: number;
  /** matchs joués avec au moins un tir cadré, sur les matchs joués */
  sot: { hit: number; n: number } | null;
}

export interface PicksInput {
  names: { home: string; away: string };
  /** buts attendus du modèle (sans les cotes) */
  lambdas: { home: number; away: number };
  /** correction du calibrage (modèle trop sûr de lui) */
  fix: (p: number) => number;
  games: { home: PastGame[]; away: PastGame[] };
  players: { home: PlayerIn[]; away: PlayerIn[] };
  odds: { market: string; selection: string; price: number }[];
}

export type PickKind = "sûr" | "surprise" | "joueur";

export interface Series {
  hit: number;
  n: number;
  text: string;
}

export interface LabPick {
  kind: PickKind;
  label: string;
  market: string;
  selection: string;
  p: number;
  /** meilleure cote relevée, sinon null */
  odds: number | null;
  /** cote minimale à trouver quand il n'y a pas de cote relevée */
  minOdds: number;
  /** p × cote − 1 quand la cote est relevée */
  value: number | null;
  series: Series | null;
  player?: { ref: string; name: string; side: "home" | "away" };
}

export interface Signal {
  label: string;
  p: number;
  text: string;
}

export interface LabPicks {
  verdict: string;
  picks: LabPick[];
  signals: Signal[];
}

/** Doublons et évidences écartés : « marque » plutôt que « plus de 0,5 but », pas de « moins de 2,5 » pour une équipe, mi-temps en « plus de » seulement. */
function allowed(e: { market: string; selection: string }) {
  if (!LOGICAL.has(e.market)) return false;
  if (e.market === "Buts domicile" || e.market === "Buts extérieur") return !e.selection.endsWith("0,5") && e.selection !== "Moins de 2,5";
  if (e.market.startsWith("Buts ") && e.market.includes("mi-temps")) return e.selection.startsWith("Plus");
  return true;
}

/** Score d'un prono sûr : la chance, confirmée par les séries ; au-delà de 78 % la cote devient trop basse pour plaire. */
const safeScore = (p: number, r: number, b: number) => 0.65 * p + 0.35 * r - 1.5 * Math.max(0, p - 0.78) + b;

export const minOddsFor = (p: number) => Math.ceil(((1 + VALUE_MIN) / p) * 100) / 100;
const pc = (p: number) => `${Math.round(p * 100)}\u00a0%`;

/** Côté concerné par une sélection (« Barcelona marque »), ou null pour le match entier. */
export function sideOf(market: string, selection: string): "home" | "away" | null {
  const first = selection.split("|")[0]!;
  if (market === "Buts domicile") return "home";
  if (market === "Buts extérieur") return "away";
  if (["1X2", "Résultat + buts", "Résultat + les deux marquent", "Équipe marque", "Sans encaisser", "Gagne sans encaisser"].includes(market)) return first === "1" ? "home" : first === "2" ? "away" : null;
  if (market === "Double chance" || market === "Double chance + buts") return first === "1X" ? "home" : first === "X2" ? "away" : null;
  return null;
}

/**
 * Série d'une sélection sur les derniers matchs : chaque match passé de l'équipe à domicile est rejoué comme si elle
 * recevait, chaque match de l'équipe à l'extérieur comme si elle se déplaçait. null : marché non réglable au score.
 */
export function seriesOf(market: string, selection: string, input: Pick<PicksInput, "names" | "games">): Series | null {
  const count = (games: PastGame[], asHome: boolean) => {
    let hit = 0, n = 0;
    for (const g of games) {
      const r = asHome ? settleByScore(market, selection, g.gf, g.ga) : settleByScore(market, selection, g.ga, g.gf);
      if (!r) return null;
      n++;
      if (r === "WON") hit++;
    }
    return { hit, n };
  };
  const h = count(input.games.home, true), a = count(input.games.away, false);
  if (!h || !a || h.n + a.n === 0) return null;
  const side = sideOf(market, selection);
  if (side) {
    const own = side === "home" ? h : a;
    const team = side === "home" ? input.names.home : input.names.away;
    if (!own.n) return null;
    return { hit: h.hit + a.hit, n: h.n + a.n, text: `${own.hit} des ${own.n} derniers matchs de ${team}` };
  }
  return { hit: h.hit + a.hit, n: h.n + a.n, text: `${input.names.home} ${h.hit}/${h.n} · ${input.names.away} ${a.hit}/${a.n}` };
}

interface Option extends CatEntry {
  series: Series | null;
  odds: number | null;
  value: number | null;
  shown: number;
}

const rate = (o: Option) => (o.series ? o.series.hit / o.series.n : o.p);

/** Phrase de verdict à partir du prono sûr. */
export function verdictOf(o: { market: string; selection: string; label: string }, names: { home: string; away: string }) {
  const side = sideOf(o.market, o.selection);
  const team = side === "home" ? names.home : side === "away" ? names.away : "";
  const plus = o.selection.includes("Plus");
  switch (o.market) {
    case "1X2":
      return o.selection === "X" ? "Match très serré : le nul tient la corde." : `${team} devrait gagner.`;
    case "Double chance":
      return o.selection === "12" ? "Il y aura un vainqueur." : `${team} ne devrait pas perdre.`;
    case "Plus/Moins 1,5":
    case "Plus/Moins 2,5":
    case "Plus/Moins 3,5":
      return plus ? "Le match devrait avoir des buts." : "Match fermé : peu de buts attendus.";
    case "Les deux équipes marquent":
      return o.selection === "Oui" ? "Les deux équipes devraient marquer." : "Une des deux équipes devrait rester muette.";
    case "Équipe marque":
      return `${team} devrait marquer.`;
    case "Buts domicile":
    case "Buts extérieur":
      return plus ? `${team} marque, et pas qu'une fois.` : `${team} devrait avoir du mal à marquer.`;
    case "Sans encaisser":
      return `${team} peut garder sa cage inviolée.`;
    default:
      return `Le Lab mise sur : ${o.label.charAt(0).toLowerCase()}${o.label.slice(1)}.`;
  }
}

export function labPicks(input: PicksInput): LabPicks | null {
  const { lambdas, names } = input;
  if (!(lambdas.home > 0 && lambdas.away > 0)) return null;
  const label = `${names.home} – ${names.away}`;
  const quote = (m: string, s: string) => input.odds.find((q) => q.market === m && q.selection === s)?.price ?? null;
  const options: Option[] = catalogue(lambdas.home, lambdas.away)
    .filter(allowed)
    .map((e) => {
      const p = input.fix(e.p);
      const odds = quote(e.market, e.selection);
      return { ...e, p, series: seriesOf(e.market, e.selection, input), odds, value: odds ? p * odds - 1 : null, shown: odds ?? minOddsFor(p) };
    })
    .filter((o) => o.p > 0.02 && o.p < 0.97);
  const toPick = (o: Option, kind: PickKind): LabPick => ({ kind, label: legPick(label, o.market, o.selection), market: o.market, selection: o.selection, p: o.p, odds: o.odds, minOdds: minOddsFor(o.p), value: o.value, series: o.series });
  const ok = (a: Option, b: Option | undefined) => !b || (a.market !== b.market && compatible(lambdas.home, lambdas.away, a, b));
  const appeal = (o: Option) => (/^(1X2|Résultat \+|Les deux équipes marquent$|Plus\/Moins [23],5$)/.test(o.market) && !o.selection.includes("Moins") && o.selection !== "Non" ? 0.05 : 0) - (o.selection.includes("Moins") ? 0.04 : 0);
  const bonus = (o: Option) => (SIMPLE.has(o.market) ? 0.03 : 0) + (o.value != null && o.value >= VALUE_MIN ? 0.06 : 0);

  // prono sûr : la chance d'abord, confirmée par les séries, à une cote d'au moins 1,20
  const safe = options
    .filter((o) => o.p >= SAFE_MIN_P && o.shown >= ODDS_FLOOR && rate(o) >= 0.5)
    .sort((a, b) => safeScore(b.p, rate(b), bonus(b)) - safeScore(a.p, rate(a), bonus(a)))[0];
  // belle surprise : une cote de 1,80 à 3,20, la valeur d'abord quand elle existe, puis la chance
  const surprise = options
    .filter((o) => o.p >= SURPRISE_MIN_P && o.shown >= SURPRISE_ODDS[0] && o.shown <= SURPRISE_ODDS[1] && rate(o) >= 0.45 && ok(o, safe))
    .sort((a, b) => b.p + 0.2 * rate(b) + 1.5 * Math.max(0, b.value ?? 0) + bonus(b) + appeal(b) - (a.p + 0.2 * rate(a) + 1.5 * Math.max(0, a.value ?? 0) + bonus(a) + appeal(a)))[0];

  // joueur : buteur avec une vraie cote qui paie (garde-fous), sinon le tir cadré le plus sûr d'un titulaire
  const all = [...input.players.home.map((p) => ({ ...p, side: "home" as const })), ...input.players.away.map((p) => ({ ...p, side: "away" as const }))];
  let player: LabPick | null = null;
  const scorer = playerBets(input.players, 1)[0];
  if (scorer) {
    player = { kind: "joueur", label: `${scorer.name} buteur`, market: "Buteur", selection: scorer.name, p: scorer.p, odds: scorer.odds, minOdds: minOddsFor(scorer.p), value: scorer.value, series: null, player: { ref: scorer.playerRef, name: scorer.name, side: scorer.side } };
  } else {
    const shooter = all
      .filter((p) => (p.startRate ?? 0) >= MIN_START_RATE && p.shotOnTarget >= SOT_MIN_P && minOddsFor(p.shotOnTarget) >= ODDS_FLOOR && (!p.sot || p.sot.n < 3 || p.sot.hit / p.sot.n >= 0.5))
      .sort((a, b) => b.shotOnTarget - a.shotOnTarget)[0];
    if (shooter)
      player = {
        kind: "joueur",
        label: `${shooter.name} : 1 tir cadré ou plus`,
        market: "Tir cadré",
        selection: shooter.name,
        p: shooter.shotOnTarget,
        odds: null,
        minOdds: minOddsFor(shooter.shotOnTarget),
        value: null,
        series: shooter.sot && shooter.sot.n ? { ...shooter.sot, text: `au moins un tir cadré dans ${shooter.sot.hit} de ses ${shooter.sot.n} derniers matchs` } : null,
        player: { ref: shooter.playerRef, name: shooter.name, side: shooter.side },
      };
  }

  const picks: LabPick[] = [];
  if (safe) picks.push(toPick(safe, "sûr"));
  if (surprise) picks.push(toPick(surprise, "surprise"));
  if (player) picks.push(player);
  // pas de joueur : un deuxième prono, compatible avec les deux autres
  if (picks.length < 3) {
    const extra = options
      .filter((o) => o !== safe && o !== surprise && o.p >= 0.5 && o.shown >= ODDS_FLOOR && ok(o, safe) && ok(o, surprise))
      .sort((a, b) => safeScore(b.p, rate(b), bonus(b)) - safeScore(a.p, rate(a), bonus(a)))[0];
    if (extra) picks.push(toPick(extra, extra.p >= SAFE_MIN_P ? "sûr" : "surprise"));
  }

  // signaux : ce qui ressort le plus, un par marché, sans les évidences (plus de 90 %)
  const seen = new Set<string>();
  const signals: Signal[] = [];
  for (const o of options.filter((x) => x.p >= 0.5 && x.p <= 0.9 && x.series && rate(x) >= 0.5).sort((a, b) => 0.6 * b.p + 0.4 * rate(b) - (0.6 * a.p + 0.4 * rate(a)))) {
    if (seen.has(o.market)) continue;
    seen.add(o.market);
    signals.push({ label: legPick(label, o.market, o.selection), p: o.p, text: o.series!.text });
    if (signals.length >= 5) break;
  }
  if (player?.market === "Tir cadré" && player.series) signals.push({ label: player.label, p: player.p, text: player.series.text });
  signals.sort((a, b) => b.p - a.p);

  const verdict = safe ? verdictOf(toPick(safe, "sûr"), names) : "Match difficile à lire : le Lab n'a pas de prono net.";
  return { verdict, picks, signals };
}

/** « Lab 74 % · 8 des 10 derniers matchs de Barcelona » */
export const pickLine = (p: LabPick) => `Lab ${pc(p.p)}${p.series ? ` · ${p.series.text}` : ""}`;
