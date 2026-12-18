import { describe, expect, it } from "vitest";
import { stampOf } from "./review-stamp";

describe("tampon du bilan", () => {
  it("donne un verdict selon la réussite du Lab", () => {
    expect(stampOf(13, 16)?.text).toBe("Bonne journée");
    expect(stampOf(2, 6)?.text).toBe("Journée difficile");
    expect(stampOf(5, 10)?.text).toBe("Journée moyenne");
    expect(stampOf(2, 2)).toBeNull();
  });
});
