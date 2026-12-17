import { describe, expect, it } from "vitest";
import { classifyCompetition, clsi, crossModel, eloFromGoalRatio, gapOf, leagueStrengths, lineupStability, matchContext, qualification, referenceLevel, stageOf, uncertainty } from "./cross-league";
import { modelProbability } from "./quant-engine";
import type { EloRow } from "./elo";

const rows: EloRow[] = [
  ...[1900, 1850, 1800, 1750, 1700, 1650].map((elo, i) => ({ club: `ENG${i}`, country: "ENG", level: 1, elo, rank: i + 1 })),
  ...[1600, 1580, 1560, 1540, 1520].map((elo, i) => ({ club: `ENG2-${i}`, country: "ENG", level: 2, elo, rank: 50 + i })),
  ...[1700, 1600, 1550, 1500, 1450].map((elo, i) => ({ club: `FRA${i}`, country: "FRA", level: 1, elo, rank: 20 + i })),
  ...[1450, 1420, 1400, 1380].map((elo, i) => ({ club: `FRA2-${i}`, country: "FRA", level: 2, elo, rank: 90 + i })),
];
const S = leagueStrengths(rows);
const ref = referenceLevel(S);

describe("compétitions et contexte", () => {
  it("classe les compétitions", () => {
    expect(classifyCompetition("fd-c-FL2")).toMatchObject({ type: "LEAGUE", country: "FRA", level: 2 });
    expect(classifyCompetition("fd-c-CL").type).toBe("UCL");
    expect(classifyCompetition("fd-c-ECL").type).toBe("UECL");
    expect(classifyCompetition("fd-c-CDF")).toMatchObject({ type: "DOMESTIC_CUP", country: "FRA" });
    expect(classifyCompetition("x", "Scottish Cup").type).toBe("DOMESTIC_CUP");
  });
  it("reconnaît la phase, l'aller-retour et le terrain neutre", () => {
    const cl = classifyCompetition("fd-c-CL");
    expect(stageOf(cl, "Phase de ligue · J5")).toBe("LEAGUE_PHASE");
    expect(stageOf(cl, "Huitièmes de finale")).toBe("KNOCKOUT");
    expect(stageOf(cl, "Finale")).toBe("FINAL");
    expect(stageOf(cl, "Demi-finales")).toBe("KNOCKOUT");
    const second = matchContext(cl, "Quarts de finale", [{ homeIsOurAway: true, homeScore: 2, awayScore: 0, daysBefore: 7 }]);
    expect(second).toMatchObject({ leg: 2, firstLegLead: -2, firstLegScore: "2-0", knockout: true, neutral: false });
    const first = matchContext(cl, "Quarts de finale", []);
    expect(first).toMatchObject({ leg: 1, knockout: false });
    expect(matchContext(cl, "Finale", [])).toMatchObject({ neutral: true, knockout: true, leg: null });
    expect(matchContext(classifyCompetition("fd-c-CDF"), "Seizièmes de finale", [])).toMatchObject({ knockout: true, leg: null, neutral: false });
    expect(matchContext(classifyCompetition("fd-c-FL1"), "Journée 12", []).knockout).toBe(false);
  });
});

describe("force des championnats et CLSI", () => {
  it("mesure chaque division avec son incertitude", () => {
    expect(S.get("ENG-1")!.mean).toBeCloseTo(1775, 5);
    expect(S.get("FRA-2")!.n).toBe(4);
    expect(S.get("ENG-1")!.se).toBeGreaterThan(0);
    expect(ref).toBeCloseTo((1775 + 1560) / 2, 5);
  });
  it("traduit un rapport de buts en points Elo", () => {
    expect(eloFromGoalRatio(1)).toBeCloseTo(0, 0);
    expect(eloFromGoalRatio(2)).toBeGreaterThan(100);
    expect(eloFromGoalRatio(0.5)).toBeCloseTo(-eloFromGoalRatio(2), 0);
  });
  it("aucune pénalité fixe de division : un club fort de D2 peut dépasser un club faible de D1", () => {
    const d2 = clsi({ name: "Fort D2", elo: { club: "x", country: "ENG", level: 2, elo: 1700, rank: 1 }, league: null, rates: null }, S, ref);
    const d1 = clsi({ name: "Faible D1", elo: { club: "y", country: "FRA", level: 1, elo: 1500, rank: 1 }, league: null, rates: null }, S, ref);
    expect(d2.value).toBeGreaterThan(d1.value);
    const g = gapOf(d2, d1);
    expect(g).toMatchObject({ divisions: 1, sameCountry: false });
    expect(g.strengthGap).toBe(200);
  });
  it("sans ClubElo : force de la ligue + performances, incertitude plus large", () => {
    const perf = clsi({ name: "P", elo: null, league: { country: "FRA", level: 2 }, rates: { attack: 1.4, defense: 0.7, n: 12 } }, S, ref);
    expect(perf.source).toBe("performances + force de la ligue");
    expect(perf.value).toBeGreaterThan(S.get("FRA-2")!.mean);
    expect(perf.sd).toBeGreaterThan(80);
    // face à un club européen moyen de D1, même un bon club de D2 française encaisse plus qu'il ne marque,
    // mais nettement mieux qu'un club moyen de sa division
    const avg = clsi({ name: "M", elo: null, league: { country: "FRA", level: 2 }, rates: { attack: 1, defense: 1, n: 12 } }, S, ref);
    expect(perf.attack).toBeGreaterThan(avg.attack!);
    expect(perf.defence).toBeLessThan(avg.defence!);
    expect(avg.attack).toBeLessThan(avg.defence!);
    const none = clsi({ name: "N", elo: null, league: null, rates: null }, S, ref);
    expect(none.source).toBe("aucune donnée");
  });
});

describe("modèle du match", () => {
  const strong = clsi({ name: "A", elo: { club: "a", country: "ENG", level: 1, elo: 1850, rank: 2 }, league: null, rates: null }, S, ref);
  const weak = clsi({ name: "B", elo: { club: "b", country: "FRA", level: 2, elo: 1420, rank: 91 }, league: null, rates: null }, S, ref);
  it("terrain neutre : pas d'avantage du terrain", () => {
    const home = modelProbability(crossModel(strong, strong, { neutral: false }), "1X2", "1")!;
    const neutral = crossModel(strong, strong, { neutral: true });
    expect(modelProbability(neutral, "1X2", "1")).toBeCloseTo(modelProbability(neutral, "1X2", "2")!, 3);
    expect(home).toBeGreaterThan(modelProbability(neutral, "1X2", "1")!);
  });
  it("qualification : prolongations et tirs au but, avance du match aller", () => {
    const m = crossModel(strong, strong, { neutral: true });
    expect(qualification(m).total).toBeCloseTo(0.5, 2);
    expect(qualification(m, 2).total).toBeGreaterThan(0.85);
    expect(qualification(m, -2).total).toBeLessThan(0.15);
    const lop = crossModel(strong, weak, { neutral: false });
    expect(qualification(lop).total).toBeGreaterThan(modelProbability(lop, "1X2", "1")!);
  });
  it("incertitude : intervalle et confiance selon les données", () => {
    const sure = uncertainty(strong, weak, { neutral: false }, { elo: true, ligue: true, perf: true });
    expect(sure.confidence).toBe("élevée");
    expect(sure.low).toBeLessThan(sure.pHome);
    expect(sure.high).toBeGreaterThan(sure.pHome);
    const unknown = clsi({ name: "N", elo: null, league: null, rates: null }, S, ref);
    const u = uncertainty(strong, unknown, { neutral: false }, { elo: false, ligue: false, perf: false });
    expect(u.confidence).toBe("insuffisante");
    expect(u.missing).toEqual(["elo", "ligue", "perf"]);
  });
  it("stabilité des compositions", () => {
    const xi = (k: number) => Array.from({ length: 11 }, (_, i) => `J${i + k}`);
    expect(lineupStability([xi(0), xi(0), xi(0)])!.share).toBe(1);
    expect(lineupStability([xi(0), xi(2)])!.share).toBeCloseTo(9 / 11, 6);
    expect(lineupStability([xi(0)])).toBeNull();
  });
});

describe("rapport et intégration", () => {
  it("rapport d'un match européen entre clubs de divisions différentes, lignes du dossier", async () => {
    const { buildCrossReport, crossLines, capConfidence } = await import("./cross-league");
    const cl = classifyCompetition("fd-c-CL");
    const ctx = matchContext(cl, "Huitièmes de finale", [{ homeIsOurAway: true, homeScore: 1, awayScore: 0, daysBefore: 7 }]);
    const xi = (k: number) => Array.from({ length: 11 }, (_, i) => `J${i + k}`);
    const r = buildCrossReport({
      ctx,
      home: { name: "Lens", elo: { club: "Lens", country: "FRA", level: 1, elo: 1600, rank: 40 }, league: null, rates: { attack: 1.2, defense: 0.9, n: 15 } },
      away: { name: "Leeds", elo: { club: "Leeds", country: "ENG", level: 2, elo: 1610, rank: 38 }, league: null, rates: { attack: 1.5, defense: 0.6, n: 15 } },
      rows,
      lineups: { home: [xi(0), xi(1), xi(1)], away: [] },
      absencesKnown: false,
    });
    expect(r.crossLeague).toBe(true);
    expect(r.gap).toMatchObject({ divisions: 1, sameCountry: false });
    expect(r.qualify).not.toBeNull();
    // Lens a perdu l'aller 1-0 à l'extérieur : se qualifier est moins probable que gagner ce match seul ne le laisserait croire
    expect(r.ctx.firstLegLead).toBe(-1);
    expect(r.p.home + r.p.draw + r.p.away).toBeCloseTo(1, 6);
    const lines = crossLines(r);
    expect(lines[0]).toContain("Ligue des champions, élimination directe · match retour (aller : Leeds 1-0 Lens, soit Leeds +1 au cumul)");
    expect(lines.some((l) => l.includes("aucune pénalité fixe de division"))).toBe(true);
    expect(lines.some((l) => l.includes("Lens garde"))).toBe(true);
    expect(lines.some((l) => l.includes("Leeds : compositions passées inconnues"))).toBe(true);
    expect(lines.some((l) => /manque : .*absences vérifiées/.test(l))).toBe(true);
    expect(capConfidence("forte", "insuffisante")).toBe("faible");
    expect(capConfidence("forte", "faible")).toBe("moyenne");
    expect(capConfidence("moyenne", "élevée")).toBe("moyenne");
  });
});
