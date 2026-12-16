import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findFeedSign, parseMatchList, parseMatchStats, parseRecords, toFloat } from "./wire";

// Réponses réelles de Flashscore, capturées par omkarcloud/flashscore-scraper (licence MIT)
const fixture = (name: string) => readFileSync(path.join(__dirname, "__fixtures__", name), "utf-8");

describe("parseRecords", () => {
  it("découpe enregistrements, paires et valeurs", () => {
    expect(parseRecords("SA÷1¬~AA÷x¬AE÷Lens¬AE÷autre¬~")).toEqual([{ SA: "1" }, { AA: "x", AE: "Lens" }]);
  });
  it("corps vide = aucun enregistrement", () => {
    expect(parseRecords("")).toEqual([]);
    expect(parseRecords(null)).toEqual([]);
  });
});

describe("toFloat", () => {
  it("lit les formats affichés par le site", () => {
    expect(toFloat("0.55")).toBe(0.55);
    expect(toFloat("38%")).toBe(38);
    expect(toFloat("81% (281/346)")).toBe(81);
    expect(toFloat("6,5")).toBe(6.5);
    expect(toFloat("-")).toBeNull();
  });
});

describe("parseMatchList", () => {
  it("lit les matchs de la liste avec leur compétition", () => {
    const list = parseMatchList(fixture("tournament_results.txt"));
    expect(list.length).toBeGreaterThan(5);
    const m = list.find((x) => x.id === "GGiPsLP1")!;
    expect(m).toMatchObject({ home: "Malaga", away: "Villarreal", status: "finished", homeScore: 1, awayScore: 3, competition: "SPAIN: LaLiga" });
    expect(m.kickoff.toISOString()).toBe(new Date(1789673400 * 1000).toISOString());
  });
});

describe("parseMatchStats", () => {
  const stats = parseMatchStats(fixture("match_statistics.txt"));
  it("retient le xG et les statistiques principales du match entier", () => {
    expect(stats.find((s) => s.key === "xg")).toMatchObject({ home: 0.55, away: 2.07, label: "Buts attendus (xG)" });
    expect(stats.find((s) => s.key === "possession")).toMatchObject({ home: 38, away: 62, unit: " %" });
    expect(stats.find((s) => s.key === "pass_accuracy")).toMatchObject({ home: 81, away: 91 });
    expect(stats.find((s) => s.key === "red_cards")).toMatchObject({ home: 2, away: 0 });
  });
  it("une statistique n'apparaît qu'une fois, dans l'ordre d'affichage", () => {
    const keys = stats.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys[0]).toBe("xg");
  });
  it("lit une mi-temps à part", () => {
    const first = parseMatchStats(fixture("match_statistics.txt"), "1st Half");
    expect(first.length).toBeGreaterThan(0);
    expect(first.find((s) => s.key === "xg")?.home).not.toBeUndefined();
  });
  it("flux vide : aucune statistique", () => {
    expect(parseMatchStats("A1÷¬~")).toEqual([]);
  });
});

describe("findFeedSign", () => {
  it("retrouve la signature dans la page", () => {
    expect(findFeedSign(`<script>window.environment = {"feed_sign":"SW9D1eZo"}</script>`)).toBe("SW9D1eZo");
    expect(findFeedSign("<html></html>")).toBeNull();
  });
});
