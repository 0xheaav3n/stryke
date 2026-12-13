/**
 * Tests sur des FIXTURES écrites pour le test (aucune ne prétend être un vrai article) :
 * elles vérifient la logique (normalisation, classification, rattachement, confirmation, fraîcheur),
 * pas la disponibilité des fournisseurs réels.
 */
import { describe, expect, it } from "vitest";
import Parser from "rss-parser";
import { canonicalUrl, parseDate, shortExcerpt } from "./normalize";
import { classifyByRules, rumourMarker } from "./categories";
import { appearsIn, linkTeams } from "./linking";
import { confirmationLevel, contradicts, significantTokens, type AssessInput } from "./assess";
import { contextImpact, sourceFreshness } from "./status";
import { newsBriefSection } from "./brief-text";
import { itemsFromFeed } from "./collect";
import { unsupportedProperNouns } from "./enrich";

const NOW = new Date("2026-12-13T12:00:00Z");

describe("normalisation", () => {
  it("URL canonique : retire le suivi et le fragment, trie les paramètres", () => {
    expect(canonicalUrl("https://Example.com/a/b/?utm_source=x&b=2&a=1#top")).toBe("https://example.com/a/b?a=1&b=2");
    expect(canonicalUrl("pas une url")).toBeNull();
  });
  it("date future rejetée, date absente = null", () => {
    expect(parseDate("2026-12-14T12:00:00Z", NOW)).toBeNull();
    expect(parseDate(undefined, NOW)).toBeNull();
    expect(parseDate("Sat, 12 Dec 2026 10:00:00 GMT", NOW)?.toISOString()).toBe("2026-12-12T10:00:00.000Z");
  });
  it("extrait court, jamais l'article complet", () => {
    expect(shortExcerpt("mot ".repeat(400))!.length).toBeLessThanOrEqual(321);
  });
});

describe("classification par règles", () => {
  it("reconnaît blessure, suspension, retour, compo", () => {
    expect(classifyByRules("Joueur fixture forfait pour le match", null).category).toBe("INJURY");
    expect(classifyByRules("Fixture player suspended after red card", null).category).toBe("SUSPENSION");
    expect(classifyByRules("Fixture player returns to training", null).category).toBe("RETURN");
    expect(classifyByRules("Les compos officielles du match fixture", null).category).toBe("OFFICIAL_LINEUP");
    expect(classifyByRules("Rien de particulier", null).category).toBe("GENERAL");
  });
  it("repère les rumeurs", () => {
    expect(rumourMarker("Le club pourrait recruter un attaquant", null)).toBe("pourrait");
    expect(rumourMarker("Un départ cet hiver ?", null)).toBe("titre interrogatif");
    expect(rumourMarker("Le club annonce la signature", null)).toBeNull();
  });
});

describe("rattachement aux clubs", () => {
  const teams = [
    { id: "t1", names: ["Paris Saint-Germain FC", "PSG"] },
    { id: "t2", names: ["Manchester United FC", "Man United"] },
    { id: "t3", names: ["Manchester City FC", "Man City"] },
    { id: "t4", names: ["OGC Nice", "Nice"] },
  ];
  it("relie les noms clairs et les surnoms", () => {
    expect(linkTeams("Le PSG prépare le choc", teams).map((h) => h.teamId)).toEqual(["t1"]);
    expect(linkTeams("Man City injury update", teams).map((h) => h.teamId)).toEqual(["t3"]);
  });
  it("ne force pas un nom ambigu", () => {
    expect(linkTeams("Manchester sous la pluie", teams)).toEqual([]);
    expect(linkTeams("Il fait beau à Nice", teams)).toEqual([]);
  });
  it("garde-fou d'entité : nom absent du texte rejeté", () => {
    expect(appearsIn("Dupont", "Dupont est forfait")).toBe(true);
    expect(appearsIn("Martin", "Dupont est forfait")).toBe(false);
  });
});

const base = (o: Partial<AssessInput>): AssessInput => ({
  id: "a", publisher: "Média A", tier: "PRESS", category: "INJURY", teamIds: ["t1"], tokens: significantTokens("Dupont blessé à la cheville"), at: new Date("2026-12-13T08:00:00Z"), rumour: false, ...o,
});

describe("niveaux de confirmation", () => {
  it("C source unique, B si un autre éditeur rapporte le même fait", () => {
    const a = base({});
    expect(confirmationLevel(a, [a], false, NOW).level).toBe("C");
    const b = base({ id: "b", publisher: "Média B", tokens: significantTokens("Dupont forfait, cheville touchée") });
    expect(confirmationLevel(a, [a, b], false, NOW).level).toBe("B");
  });
  it("deux flux du même éditeur ne valent pas deux sources", () => {
    const a = base({});
    const b = base({ id: "b" });
    expect(confirmationLevel(a, [a, b], false, NOW).level).toBe("C");
  });
  it("A officiel, D rumeur, E contredite ou ancienne", () => {
    expect(confirmationLevel(base({ tier: "OFFICIAL" }), [], false, NOW).level).toBe("A");
    expect(confirmationLevel(base({ rumour: true }), [], false, NOW).level).toBe("D");
    expect(confirmationLevel(base({}), [], true, NOW).level).toBe("E");
    expect(confirmationLevel(base({ at: new Date("2026-12-01T00:00:00Z") }), [], false, NOW).level).toBe("E");
  });
  it("contradiction : blessé contre de retour, même joueur, éditeurs différents", () => {
    const a = base({});
    const r = base({ id: "r", publisher: "Média B", category: "RETURN", tokens: significantTokens("Dupont de retour à l'entraînement") });
    expect(contradicts(a, r)).toBe(true);
    expect(contradicts(a, base({ id: "x", publisher: "Média B", category: "RETURN", tokens: significantTokens("Martin de retour") }))).toBe(false);
  });
});

describe("fraîcheur et impact", () => {
  it("LIVE seulement si la collecte est à l'heure", () => {
    const s = { status: "OK", enabled: true, intervalMinutes: 5 };
    expect(sourceFreshness({ ...s, lastSuccessAt: new Date(NOW.getTime() - 6 * 60_000) }, NOW)).toBe("LIVE");
    expect(sourceFreshness({ ...s, lastSuccessAt: new Date(NOW.getTime() - 60 * 60_000) }, NOW)).toBe("LATE");
    expect(sourceFreshness({ ...s, status: "ERROR", lastSuccessAt: null }, NOW)).toBe("ERROR");
  });
  it("impact non évaluable sans collecte, une rumeur pèse peu", () => {
    expect(contextImpact([], false).level).toBe("UNKNOWN");
    expect(contextImpact([], true).level).toBe("NONE");
    const art = (level: string) => ({ id: level, title: "t", source: "s", publishedAt: NOW, category: "INJURY", level });
    expect(contextImpact([art("D")], true).level).toBe("LOW");
    expect(contextImpact([art("A"), art("B"), art("C")], true).level).toBe("CRITICAL");
  });
});

describe("transmission aux agents", () => {
  it("dit explicitement quand la collecte est indisponible", () => {
    expect(newsBriefSection([], { enabled: 9, reachable: 0, lastSuccessAt: null }, NOW)).toContain("aucune source n'a encore répondu");
  });
  it("cite source, date, niveau et référence N#", () => {
    const txt = newsBriefSection(
      [{ articleId: "x", ref: "N1", matchRefs: ["M1"], source: "Média fixture", author: null, publishedAt: new Date("2026-12-13T09:00:00Z"), fetchedAt: NOW, category: "INJURY", level: "D", title: "Titre fixture", summary: null, url: "https://example.com/x", conflict: false }],
      { enabled: 9, reachable: 3, lastSuccessAt: NOW },
      NOW,
    );
    expect(txt).toMatch(/\[N1\] \(M1\) Média fixture .* niveau D \(Rumeur\)/);
  });
  it("résumé IA rejeté s'il contient un nom propre absent du texte", () => {
    expect(unsupportedProperNouns("Le joueur Dupont est forfait selon le club.", "Dupont forfait")).toEqual([]);
    expect(unsupportedProperNouns("Le joueur Martin est forfait.", "Dupont forfait")).toEqual(["Martin"]);
  });
});

describe("lecture d'un flux (fixture XML)", () => {
  it("convertit, dédoublonne les URL de suivi et ignore les éléments sans lien", async () => {
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture</title>
      <item><title>Titre fixture 1</title><link>https://example.com/a?utm_source=rss</link><guid>g1</guid><pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Extrait &lt;b&gt;court&lt;/b&gt;&lt;/p&gt;</description></item>
      <item><title>Sans lien</title></item>
    </channel></rss>`;
    const feed = await new Parser().parseString(xml);
    const items = itemsFromFeed(feed, "RSS", NOW);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ externalId: "g1", url: "https://example.com/a", title: "Titre fixture 1", excerpt: "Extrait court", mediaType: "ARTICLE" });
  });
});
