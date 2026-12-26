import { describe, expect, it } from "vitest";
import { betNote, liveNotes, type WatchedMatch } from "./events";

const now = new Date("2026-12-26T20:00:00Z");
const M = (o: Partial<WatchedMatch>): WatchedMatch => ({ id: "m1", home: "Barcelona", away: "Valencia", status: "LIVE", homeScore: 1, awayScore: 0, minute: 63, kickoff: new Date("2026-12-26T19:00:00Z"), legs: [], favorite: false, events: [], ...o });

describe("notifications du direct", () => {
  it("premier passage : rien, puis but avec buteur et état du pari", () => {
    const legs = [{ market: "Plus/Moins 2.5 buts", selection: "Plus de 2,5", label: "Plus de 2,5 buts" }];
    const first = liveNotes([M({ legs })], { scores: {}, reds: [], reminded: [] }, now);
    expect(first.notes).toEqual([]);
    const r = liveNotes([M({ legs, homeScore: 2, minute: 71, events: [{ id: 1, type: "GOAL", side: "HOME", player: "Lewandowski", minute: 71 }] })], first.next, now);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatchObject({ kind: "goal", title: "⚽ But ! Barcelona 2-0 Valencia (71')" });
    expect(r.notes[0]!.body).toBe("Lewandowski. Ton pari « Plus de 2,5 buts » : encore 1 but.");
  });
  it("coup d'envoi, fin, carton rouge une seule fois", () => {
    const prev = { scores: { m1: { h: 0, a: 0, s: "SCHEDULED" } }, reds: [], reminded: [] };
    const ko = liveNotes([M({ homeScore: 0, minute: 1 })], prev, now);
    expect(ko.notes.map((n) => n.kind)).toEqual(["kickoff"]);
    const red = { id: 9, type: "RED", side: "AWAY", player: "Gayà", minute: 50 };
    const r1 = liveNotes([M({ homeScore: 0, events: [red] })], ko.next, now);
    expect(r1.notes.map((n) => n.kind)).toEqual(["red"]);
    expect(liveNotes([M({ homeScore: 0, events: [red] })], r1.next, now).notes).toEqual([]);
    const end = liveNotes([M({ status: "FINISHED", homeScore: 0, events: [red] })], r1.next, now);
    expect(end.notes.map((n) => n.kind)).toEqual(["end"]);
  });
  it("rappel avant le match d'une équipe suivie, une seule fois", () => {
    const m = M({ status: "SCHEDULED", homeScore: null, awayScore: null, minute: null, favorite: true, kickoff: new Date("2026-12-26T20:58:00Z") });
    const r = liveNotes([m], { scores: {}, reds: [], reminded: [] }, now);
    expect(r.notes[0]).toMatchObject({ kind: "reminder", title: "Dans 60 min · Barcelona – Valencia" });
    expect(liveNotes([m], r.next, now).notes).toEqual([]);
  });
  it("pari réglé", () => {
    expect(betNote({ id: "b", status: "WON", profit: 43.1, label: "Combiné x3" }).title).toBe("✅ Pari gagné · +43,10 €");
  });
});
