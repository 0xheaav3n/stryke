import { describe, expect, it } from "vitest";
import { displayColors, dominantColors } from "./crest-colors";

const image = (parts: [number, [number, number, number, number]][]) => {
  const out: number[] = [];
  for (const [n, px] of parts) for (let i = 0; i < n; i++) out.push(...px);
  return out;
};

describe("dominantColors", () => {
  it("la couleur vive la plus présente d'abord, puis une couleur différente", () => {
    const px = image([
      [400, [255, 255, 255, 255]], // fond blanc : ignoré tant qu'il y a du vif
      [300, [200, 16, 46, 255]], // rouge
      [150, [0, 40, 120, 255]], // bleu
      [500, [0, 0, 0, 0]], // transparent
    ]);
    const [a, b] = dominantColors(px);
    expect(a).toMatch(/^#c[0-9a-f]10/);
    expect(b).toMatch(/^#00/);
  });

  it("écusson sans couleur vive : noir et blanc", () => {
    expect(dominantColors(image([[300, [10, 10, 10, 255]], [200, [250, 250, 250, 255]]]))).toEqual(["#0a0a0a", "#fafafa"]);
  });

  it("image vide ou transparente", () => {
    expect(dominantColors([])).toEqual([]);
    expect(dominantColors(image([[50, [255, 0, 0, 0]]]))).toEqual([]);
  });
});

describe("displayColors", () => {
  it("principale visible, sinon secondaire ; extérieur distinct", () => {
    expect(displayColors(["#990000", "#fce38a"], ["#ffffff", "#1b4d3e"])).toEqual({ home: "#990000", away: "#ffffff" });
    expect(displayColors(["#000000", "#ca3624"], ["#3366cc", "#000000"])).toEqual({ home: "#ca3624", away: "#3366cc" });
    expect(displayColors(["#3366cc", "#000000"], ["#3366cc", "#c8142f"])).toEqual({ home: "#3366cc", away: "#c8142f" });
    expect(displayColors([], [])).toEqual({ home: "#9aa0a6", away: "#5f6368" });
  });
});
