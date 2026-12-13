import { describe, expect, it } from "vitest";
import { describeNetworkError } from "./describe-error";

const chain = (...msgs: [string, string?][]) =>
  msgs.reduceRight<Error | undefined>((cause, [m, code]) => Object.assign(new Error(m, { cause }), code ? { code } : {}), undefined)!;

describe("erreurs réseau", () => {
  it("refus du pare-feu (forme réelle observée dans ce conteneur)", () => {
    expect(describeNetworkError(chain(["fetch failed"], ["Request was cancelled."], ["Proxy response (403) !== 200 when HTTP Tunneling", "UND_ERR_ABORTED"]))).toMatch(/pare-feu/);
  });
  it("DNS, refus, délai", () => {
    expect(describeNetworkError(chain(["fetch failed"], ["getaddrinfo ENOTFOUND x.example", "ENOTFOUND"]))).toBe("adresse introuvable (DNS)");
    expect(describeNetworkError(chain(["fetch failed"], ["connect ECONNREFUSED", "ECONNREFUSED"]))).toBe("connexion refusée par le serveur");
    const t = new Error("The operation was aborted due to timeout");
    t.name = "TimeoutError";
    expect(describeNetworkError(t)).toBe("délai de réponse dépassé");
  });
});
