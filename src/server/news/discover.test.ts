import { describe, expect, it } from "vitest";
import { findFeedLinks, normalizeInputUrl } from "./discover-html";

describe("découverte de flux", () => {
  it("normalise l'adresse saisie", () => {
    expect(normalizeInputUrl("example.com/actu")).toBe("https://example.com/actu");
    expect(normalizeInputUrl("ftp://example.com")).toBeNull();
    expect(normalizeInputUrl("bonjour")).toBeNull();
  });
  it("trouve les flux annoncés par une page (HTML de test)", () => {
    const html = `<head><link rel="stylesheet" href="/a.css"><link rel="alternate" type="application/rss+xml" title="Actu" href="/rss.xml">
      <link type="application/atom+xml" rel="alternate" href="https://cdn.example.com/feed?a=1&amp;b=2"></head>`;
    expect(findFeedLinks(html, "https://www.example.com/page")).toEqual(["https://www.example.com/rss.xml", "https://cdn.example.com/feed?a=1&b=2"]);
    expect(findFeedLinks("<html></html>", "https://example.com")).toEqual([]);
  });
});
