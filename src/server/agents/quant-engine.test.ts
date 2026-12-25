import { describe, expect, it } from "vitest";
import {
  shotRates,
  blendShots,
  buildCandidates,
  decisivePlayers,
  buildTicket,
  devig,
  devigProportional,
  kellyStake,
  leagueBase,
  modelProbability,
  scoreModel,
  tallyVotes,
  teamRates,
  type Candidate,
  type PastMatch,
  findPlayer,
  scorerProbability,
} from "./quant-engine";

const now = new Date("2026-12-13T12:00:00Z");
const day = (n: number) => new Date(now.getTime() - n * 86400_000);

function league(): PastMatch[] {
  const out: PastMatch[] = [];
  // A fort à domicile, B faible ; 30 matchs « neutres » pour la ligue
  for (let i = 0; i < 30; i++) out.push({ date: day(i + 1), homeId: `X${i}`, awayId: `Y${i}`, homeGoals: 2, awayGoals: 1 });
  for (let i = 0; i < 6; i++) out.push({ date: day(i * 7 + 2), homeId: "A", awayId: `Z${i}`, homeGoals: 3, awayGoals: 0 });
  for (let i = 0; i < 6; i++) out.push({ date: day(i * 7 + 3), homeId: `W${i}`, awayId: "B", homeGoals: 2, awayGoals: 0 });
  return out;
}

describe("moteur quantitatif", () => {
  it("retire la marge (Shin : davantage sur l'outsider)", () => {
    const { probs, margin } = devig([1.4, 4.5, 8]);
    expect(probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(margin).toBeGreaterThan(0);
    const prop = devigProportional([1.4, 4.5, 8]).probs;
    expect(probs[0]).toBeGreaterThan(prop[0]!);
    expect(probs[2]).toBeLessThan(prop[2]!);
    // sans marge, rien ne change
    expect(devig([2, 2]).probs).toEqual([0.5, 0.5]);
  });

  it("modèle : matrice normalisée, équipe forte favorite, rapprochement vers la ligue", () => {
    const past = league();
    const base = leagueBase(past);
    expect(base.home).toBeGreaterThan(base.away);
    const a = teamRates("A", past, base, now);
    const b = teamRates("B", past, base, now);
    expect(a.n).toBe(6);
    // attaque nettement au-dessus de la moyenne, mais rapprochée de 1 (6 matchs seulement)
    expect(a.attack).toBeGreaterThan(1.2);
    expect(a.attack).toBeLessThan(3 / base.home);
    expect(b.attack).toBeLessThan(1);
    // le bilan de la saison complète l'historique
    const withSeason = teamRates("B", past, base, now, { played: 15, goalsFor: 30, goalsAgainst: 10 });
    expect(withSeason.attack).toBeGreaterThan(b.attack);
    expect(withSeason.n).toBe(21);
    const m = scoreModel(a, b, base);
    const total = m.matrix.flat().reduce((x, y) => x + y, 0);
    expect(total).toBeCloseTo(1, 8);
    const p1 = modelProbability(m, "1X2", "1")!;
    const px = modelProbability(m, "1X2", "X")!;
    const p2 = modelProbability(m, "1X2", "2")!;
    expect(p1 + px + p2).toBeCloseTo(1, 8);
    expect(p1).toBeGreaterThan(0.6);
    const over = modelProbability(m, "Plus/Moins 2,5", "Plus de 2,5")!;
    expect(over + modelProbability(m, "Plus/Moins 2,5", "Moins de 2,5")!).toBeCloseTo(1, 8);
    expect(modelProbability(m, "Plus/Moins 3,5", "Plus de 3,5")!).toBeLessThan(over);
  });

  it("candidats : probabilité du marché, valeur seulement si le modèle confirme et la cote est récente", () => {
    const past = league();
    const base = leagueBase(past);
    const model = scoreModel(teamRates("A", past, base, now), teamRates("B", past, base, now), base);
    const odds = (fetchedAt: Date) => [
      { market: "1X2", selection: "1", price: 1.9, avgPrice: 1.8, bookmaker: "Winamax", winamax: 1.9, fetchedAt },
      { market: "1X2", selection: "X", price: 3.8, avgPrice: 3.6, bookmaker: "Betclic", fetchedAt },
      { market: "1X2", selection: "2", price: 4.6, avgPrice: 4.4, bookmaker: "Unibet", fetchedAt },
    ];
    const fresh = buildCandidates([{ ref: "M1", id: "m1", label: "A – B", home: "A", away: "B", competition: "L", kickoff: now, odds: odds(now), model }], now);
    const c1 = fresh.find((c) => c.selection === "1")!;
    expect(c1.ref).toMatch(/^C\d+$/);
    expect(c1.pFinal).toBe(c1.pMarket);
    expect(c1.pModel).not.toBeNull();
    expect(c1.ev).toBeCloseTo(c1.pFinal * 1.9 - 1, 10);
    expect(c1.value).toBe(c1.ev > 0.03 && c1.pModel! > c1.pMarket);
    const stale = buildCandidates([{ ref: "M1", id: "m1", label: "A – B", home: "A", away: "B", competition: "L", kickoff: now, odds: odds(day(2)), model }], now);
    expect(stale.every((c) => !c.value)).toBe(true);
    // sans modèle : la probabilité retenue est celle du marché
    const noModel = buildCandidates([{ ref: "M1", id: "m1", label: "A – B", home: "A", away: "B", competition: "L", kickoff: now, odds: odds(now), model: null }], now);
    expect(noModel[0]!.pFinal).toBe(noModel[0]!.pMarket);
  });

  it("votes : un vote par spécialiste et par candidat, le veto exclut", () => {
    const t = tallyVotes([
      { agentId: "QUANT", candidate: "C1", vote: "CONTRE", reason: "" },
      { agentId: "QUANT", candidate: "C1", vote: "POUR", reason: "" },
      { agentId: "DATA_SCIENTIST", candidate: "C1", vote: "POUR", reason: "" },
      { agentId: "SCOUT", candidate: "C2", vote: "VETO", reason: "N1" },
    ]);
    expect(t.get("C1")).toMatchObject({ score: 2, veto: false });
    expect(t.get("C2")).toMatchObject({ score: -1, veto: true });
  });

  it("ticket : niveaux dans leurs fourchettes, une sélection par match, veto respecté, options différentes", () => {
    const mk = (ref: string, matchId: string, odds: number, p: number): Candidate => ({
      ref, matchRef: matchId, matchId, matchLabel: `${matchId} – x`, competition: "L", market: "1X2", selection: "1",
      odds, bookmaker: "W", winamax: null, books: 5, pMarket: p, pModel: p, pFinal: p, ev: p * odds - 1, value: false, fresh: true, margin: 0.05,
    });
    const cands = [mk("C1", "m1", 1.5, 0.64), mk("C2", "m1", 2.4, 0.4), mk("C3", "m2", 1.45, 0.66), mk("C4", "m3", 1.8, 0.53), mk("C5", "m4", 2.2, 0.44), mk("C6", "m5", 1.3, 0.74)];
    const support = tallyVotes([{ agentId: "SCOUT", candidate: "C3", vote: "VETO", reason: "N2" }]);
    const t = buildTicket(cands, support);
    expect(t.map((o) => o.tier)).toEqual(["PRUDENT", "EQUILIBRE", "AUDACIEUX"]);
    for (const o of t) {
      expect(new Set(o.legs.map((l) => l.matchId)).size).toBe(o.legs.length);
      expect(o.legs.some((l) => l.ref === "C3")).toBe(false);
    }
    const prudent = t[0]!;
    expect(prudent.odds).toBeGreaterThanOrEqual(1.4);
    expect(prudent.odds).toBeLessThan(1.95);
    expect(prudent.p).toBeGreaterThanOrEqual(0.55);
    expect(t[2]!.legs.length).toBeGreaterThanOrEqual(2);
    expect(t[2]!.odds).toBeGreaterThanOrEqual(3.6);
    expect(new Set(t.map((o) => o.legs.map((l) => l.ref).sort().join("+"))).size).toBe(3);
  });

  it("le soutien des spécialistes départage deux options proches", () => {
    const mk = (ref: string, matchId: string, odds: number, p: number): Candidate => ({
      ref, matchRef: matchId, matchId, matchLabel: matchId, competition: "L", market: "1X2", selection: "1",
      odds, bookmaker: "W", winamax: null, books: 5, pMarket: p, pModel: p, pFinal: p, ev: p * odds - 1, value: false, fresh: true, margin: 0.05,
    });
    const cands = [mk("C1", "m1", 1.6, 0.6), mk("C2", "m2", 1.62, 0.59)];
    const plain = buildTicket(cands, new Map())[0]!;
    expect(plain.legs[0]!.ref).toBe("C1");
    const voted = buildTicket(cands, tallyVotes([{ agentId: "QUANT", candidate: "C2", vote: "POUR", reason: "" }, { agentId: "CONTRARIAN", candidate: "C1", vote: "CONTRE", reason: "" }]))[0]!;
    expect(voted.legs[0]!.ref).toBe("C2");
  });

  it("mise : quart de Kelly plafonné à 2 %, nulle sans avantage", () => {
    expect(kellyStake(0.5, 1.8, 1000)).toBe(0);
    expect(kellyStake(0.6, 2, 1000)).toBe(20); // Kelly 20 % → quart 5 % → plafond 2 %
    expect(kellyStake(0.52, 2, 1000)).toBe(10); // Kelly 4 % → quart 1 %
  });
});

describe("marchés étendus", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const at = new Date("2026-12-14T11:00:00Z");
  const model = { lambdaHome: 1.8, lambdaAway: 0.9, matrix: [] as number[][], sampleHome: 10, sampleAway: 10 };
  it("buteur : joueur retrouvé malgré l'orthographe, probabilité = 1 − e^(−λ × part)", () => {
    const players = [{ name: "Kylian Mbappé", side: "home" as const, goals: 10, penalties: 2, share: 0.4 }];
    expect(findPlayer("K. Mbappe", players)?.goals).toBe(10);
    expect(findPlayer("Ethan Mbappe", players)).toBeNull();
    expect(scorerProbability(model, players[0]!)).toBeCloseTo(1 - Math.exp(-0.72), 6);
  });
  it("double chance : probabilités ramenées à une somme de 2, buteurs limités et annotés", () => {
    const m = {
      ref: "M1", id: "m1", label: "A – B", home: "A", away: "B", competition: "L", kickoff: now, model: null,
      scorers: [{ name: "Jean Dupont", side: "home" as const, goals: 8, penalties: 0, share: 0.3 }],
      odds: [
        { market: "Double chance", selection: "1X", price: 1.25, avgPrice: 1.22, bookmaker: "X (UK)", fetchedAt: at },
        { market: "Double chance", selection: "X2", price: 2.2, avgPrice: 2.1, bookmaker: "X (UK)", fetchedAt: at },
        { market: "Double chance", selection: "12", price: 1.3, avgPrice: 1.28, bookmaker: "X (UK)", fetchedAt: at },
        { market: "Buteur", selection: "Jean Dupont", price: 2.6, avgPrice: 2.5, bookmaker: "Y (UK)", fetchedAt: at },
      ],
    };
    const c = buildCandidates([m], now);
    const dc = c.filter((x) => x.market === "Double chance");
    expect(dc.reduce((a, x) => a + x.pMarket, 0)).toBeCloseTo(2, 6);
    const sc = c.find((x) => x.market === "Buteur")!;
    expect(sc.pMarket).toBeCloseTo(0.4 / 1.15, 6); // 1 / cote moyenne 2,5, marge estimée de 15 % retirée
    expect(sc.pModel).toBeNull(); // pas de modèle de match : pas de probabilité modèle
    expect(sc.info).toMatch(/8 buts/);
  });
});

describe("decisivePlayers", () => {
  const model = { lambdaHome: 1.6, lambdaAway: 1.0 } as Parameters<typeof scorerProbability>[0];
  const m = {
    ref: "M1", id: "m1", label: "A – B", home: "A", away: "B", competition: "X", kickoff: new Date(), odds: [], model,
    scorers: [
      { name: "Star A", side: "home" as const, goals: 10, penalties: 2, share: 0.4 },
      { name: "Rare", side: "away" as const, goals: 2, penalties: 0, share: 0.9 },
    ],
  };
  it("propose le buteur le plus probable quand aucune cote buteur n'existe, sans cote inventée", () => {
    const out = decisivePlayers([m], []);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: "Star A", team: "A", goals: 10 });
    expect(out[0].p).toBeCloseTo(1 - Math.exp(-1.6 * 0.4), 5);
  });
  it("ne propose rien si le marché buteur est déjà ouvert pour ce match", () => {
    expect(decisivePlayers([m], [{ matchId: "m1", market: "Buteur" } as never])).toEqual([]);
  });
});

describe("force par les tirs cadrés", () => {
  const day = (i: number) => new Date(Date.UTC(2026, 10, 1 + i));
  const now = day(60);
  // 30 matchs : « A » cadre 8 tirs par match et en concède 2, les autres 4 partout
  const shots = Array.from({ length: 30 }, (_, i) =>
    i % 3 === 0 ? { date: day(i), homeId: "A", awayId: `T${i}`, homeSot: 8, awaySot: 2 } : { date: day(i), homeId: `T${i}`, awayId: `U${i}`, homeSot: 4, awaySot: 4 },
  );
  it("équipe qui cadre plus que la moyenne : attaque > 1, défense < 1", () => {
    const r = shotRates("A", shots, now)!;
    expect(r.n).toBe(10);
    expect(r.attack).toBeGreaterThan(1.3);
    expect(r.defense).toBeLessThan(0.8);
    expect(shotRates("A", shots.slice(0, 10), now)).toBeNull();
  });
  it("mélange géométrique, réduit quand peu de matchs ont des tirs", () => {
    const goals = { attack: 1, defense: 1, n: 10 };
    const full = blendShots(goals, { attack: 2, defense: 0.5, n: 6 }, 0.5);
    expect(full.attack).toBeCloseTo(Math.SQRT2);
    expect(full.defense).toBeCloseTo(Math.SQRT1_2);
    const half = blendShots(goals, { attack: 2, defense: 0.5, n: 3 }, 0.5);
    expect(half.attack).toBeCloseTo(Math.pow(2, 0.25));
    expect(blendShots(goals, null)).toBe(goals);
  });
});
