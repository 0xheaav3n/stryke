import { describe, expect, it } from "vitest";
import { normalizeBet, parseTickets, teamMatches } from "./ticket-import";
import { betProfit } from "./calc";

const now = new Date("2026-12-17T23:10:00Z");
const TEXT = `Combiné · 17/12 18:20 · mise 10,00 · gains 42,48
Ajax Amsterdam – Getafe · Nombre de buts · Plus de 1,5 · 1,09 · gagné
Atalanta Bergame – Mjallby · Nombre de buts de Atalanta · Plus de 1,5 · 1,11 · gagné
Étoile Rouge – Trabzonspor · Les 2 équipes marquent · Oui · 1,44 · gagné
Kauno Žalgiris – Fribourg · Nombre de buts · Plus de 2,5 · 1,58 · gagné
Panathinaïkos FC – Brighton · Les 2 équipes marquent · Oui · 1,52 · gagné

Combiné · 17/12 · mise 4,00 · gains 10,63
Atalanta Bergame – Mjallby · MyMatch · Atalanta + Plus de 1,5 · 1,16 · gagné
FC Lugano – Saint-Trond · Résultat · FC Lugano · 2,05 · gagné
Borac Banja Luka – Riga FC · Nombre de buts · Plus de 1,5 · 1,11 · gagné

Combiné · 17/12 · mise 3,00 · gains 0
FC Lugano – Saint-Trond · Nombre de buts · Plus de 1,5 · 1,09 · gagné
Midtjylland – Hajduk Split · Résultat · Midtjylland · 1,43 · perdu
CSKA Sofia – Thoune · Résultat · CSKA Sofia · 1,60 · gagné
Braga – Egnatia Rrogozhinë · Nombre de buts · Plus de 1,5 · 1,10 · gagné`;

describe("import de tickets", () => {
  const { tickets, errors } = parseTickets(TEXT, now);

  it("lit trois combinés (mises fictives)", () => {
    expect(errors).toEqual([]);
    expect(tickets.map((t) => [t.status, t.stake, t.odds, t.legs.length])).toEqual([
      ["WON", 10, 4.18, 5],
      ["WON", 4, 2.64, 3],
      ["LOST", 3, 2.74, 4],
    ]);
    // heure de Paris
    expect(tickets[0]!.placedAt.toISOString()).toBe("2026-12-17T17:20:00.000Z");
  });

  it("retrouve exactement les gains du bookmaker, boost compris", () => {
    const profit = (i: number) => betProfit({ ...tickets[i]!, bonus: tickets[i]!.bonus });
    expect(profit(0)).toBeCloseTo(42.48 - 10);
    expect(profit(1)).toBeCloseTo(10.63 - 4);
    expect(profit(2)).toBeCloseTo(-3);
  });

  it("traduit les paris courants dans les noms de l'application", () => {
    const l = tickets[0]!.legs;
    expect(l.map((x) => [x.market, x.selection])).toEqual([
      ["Plus/Moins 1,5", "Plus de 1,5"],
      ["Buts domicile", "Plus de 1,5"],
      ["Les deux équipes marquent", "Oui"],
      ["Plus/Moins 2,5", "Plus de 2,5"],
      ["Les deux équipes marquent", "Oui"],
    ]);
    expect(tickets[2]!.legs[1]).toMatchObject({ market: "1X2", selection: "1", status: "LOST" });
    expect(normalizeBet("A", "B", "Résultat", "Nul")).toEqual({ market: "1X2", selection: "X" });
    expect(tickets[1]!.legs[0]).toMatchObject({ market: "MyMatch", selection: "Atalanta + Plus de 1,5" });
  });

  it("signale les erreurs sans rien inventer", () => {
    expect(parseTickets("Ajax – Getafe · 1X2 · 1 · 1,5").errors[0]).toMatch(/Combiné/);
    expect(parseTickets("Combiné · 17/12 · gains 3\nA – B · Résultat · A · 1,5 · gagné", now).errors[0]).toMatch(/mise/);
    expect(parseTickets("Simple · 17/12 · mise 2 · gains 30\nA – B · Résultat · A · 1,5 · gagné", now).errors[0]).toMatch(/éloignés/);
    expect(parseTickets("Simple · 17/12 · mise 2\nA – B · Résultat · A · 1,5 · peut-être", now).errors[0]).toMatch(/résultat inconnu/);
    const pending = parseTickets("Simple · 17/12 · mise 2\nA – B · Résultat · A · 1,5", now).tickets[0]!;
    expect(pending.status).toBe("PENDING");
  });

  it("rapproche les noms d'équipes", () => {
    expect(teamMatches("Atalanta Bergame", "Atalanta BC")).toBe(true);
    expect(teamMatches("Kauno Žalgiris", "FK Kauno Zalgiris")).toBe(true);
    expect(teamMatches("Real Madrid", "Real Sociedad")).toBe(false);
    expect(teamMatches("Panathinaïkos FC", "Panathinaikos")).toBe(true);
  });
});

describe("freebet", () => {
  const FB = `Combiné freebet · 17/12 20:00 · mise 10,00 · gains 15,80
Clermont – Red Star · Nombre de buts · Plus de 1,5 · 1,25 · gagné
Bayonne – Angers · Nombre de buts · Plus de 1,5 · 1,30 · gagné
Pontarlier – Saint-Étienne · Saint-Étienne + plus de 1,5 · Oui · 1,59 · gagné`;
  it("gains sans la mise offerte, profit = gains affichés", () => {
    const { tickets, errors } = parseTickets(FB, now);
    expect(errors).toEqual([]);
    const t = tickets[0]!;
    expect(t.freebet).toBe(true);
    expect(t.odds).toBe(2.58);
    expect(betProfit({ ...t, status: t.status })).toBe(15.8);
  });
  it("en-tête « Freebet » seul, et perdu = 0 €", () => {
    const { tickets, errors } = parseTickets(`Freebet · 17/12 · mise 5,00 · gains 0\nNice – Toulouse · Résultat · Nice · 2,10 · perdu`, now);
    expect(errors).toEqual([]);
    expect(tickets[0]!.freebet).toBe(true);
    expect(betProfit(tickets[0]!)).toBe(0);
  });
  it("un ticket normal n'est pas un freebet", () => {
    expect(parseTickets(TEXT, now).tickets.every((t) => !t.freebet)).toBe(true);
  });
});

describe("cashout", () => {
  it("ticket clos au montant récupéré, quel que soit le résultat des sélections", () => {
    const text = `Combiné cashout · 20/12 14:43 · mise 2,75 · gains 2,12
Equipe A – Equipe B · Résultat · Match nul · 4,90 · perdu
Equipe C – Equipe D · Résultat · Match nul · 7,50 · perdu`;
    const { tickets, errors } = parseTickets(text, new Date("2026-12-25T12:00:00Z"));
    expect(errors).toEqual([]);
    const t = tickets[0]!;
    expect(t).toMatchObject({ cashout: true, status: "VOID", bonus: -0.63 });
    expect(betProfit({ ...t })).toBe(-0.63);
  });
  it("cashout sans montant : refusé", () => {
    expect(parseTickets("Combiné cashout · 20/12 · mise 2\nA – B · Résultat · A · 2 · perdu").errors.length).toBe(1);
  });
});


describe("double chance écrite en toutes lettres", () => {
  it("équipe ou match nul, les deux équipes, code", () => {
    expect(normalizeBet("Chelsea", "Aston Villa", "Double chance", "Aston Villa ou match nul")).toEqual({ market: "Double chance", selection: "X2" });
    expect(normalizeBet("Chelsea", "Aston Villa", "Double chance", "Chelsea ou nul")).toEqual({ market: "Double chance", selection: "1X" });
    expect(normalizeBet("Chelsea", "Aston Villa", "Double chance", "Chelsea ou Aston Villa")).toEqual({ market: "Double chance", selection: "12" });
    expect(normalizeBet("Chelsea", "Aston Villa", "Double chance", "1x")).toEqual({ market: "Double chance", selection: "1X" });
  });
});
