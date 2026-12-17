import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("@anthropic-ai/sdk", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  class Fake {
    beta = { messages: { create } };
    static RateLimitError = real.RateLimitError;
    static AuthenticationError = real.AuthenticationError;
    static PermissionDeniedError = real.PermissionDeniedError;
    static APIConnectionTimeoutError = real.APIConnectionTimeoutError;
    static APIError = real.APIError;
  }
  return { default: Fake };
});
const groqComplete = vi.fn();
vi.mock("./groq", async (orig) => {
  const real = (await orig()) as object;
  return { ...real, groqEngine: { status: vi.fn(), completeJson: groqComplete } };
});

const input = { system: "s", prompt: "p", schema: { type: "object", properties: { a: { type: "string", maxLength: 5 } } } };
const reply = (text: string, stop = "end_turn") => ({ model: "claude-opus-5-5", stop_reason: stop, content: [{ type: "thinking", thinking: "" }, { type: "text", text }] });

describe("moteur Claude", () => {
  beforeEach(() => {
    vi.resetModules();
    create.mockReset();
    groqComplete.mockReset();
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test");
    vi.stubEnv("GROQ_API_KEY", "gsk-test");
    vi.stubEnv("LLM_PROVIDER", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("est choisi dès que ANTHROPIC_API_KEY existe, Groq sinon", async () => {
    const { activeEngineId } = await import("./index");
    expect(activeEngineId()).toBe("CLAUDE");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(activeEngineId()).toBe("GROQ");
    vi.stubEnv("LLM_PROVIDER", "claude");
    expect(activeEngineId()).toBe("CLAUDE");
  });

  it("envoie un schéma strict, sans température, avec repli serveur et cache des consignes", async () => {
    create.mockResolvedValue(reply('{"a":"ok"}'));
    const { activeEngine } = await import("./index");
    expect(await activeEngine().engine.completeJson({ ...input, temperature: 0.3 })).toEqual({ a: "ok" });
    const body = create.mock.calls[0]![0];
    expect(body).not.toHaveProperty("temperature");
    expect(body.fallbacks).toBe("default");
    expect(body.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(body.output_config.format.schema).toEqual({ type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false });
    expect(body.max_tokens).toBeGreaterThanOrEqual(16000);
    expect(groqComplete).not.toHaveBeenCalled();
  });

  it("passe la main à Groq si Claude est en panne ou refuse", async () => {
    const { activeEngine } = await import("./index");
    groqComplete.mockResolvedValue({ a: "groq" });
    create.mockRejectedValueOnce(new Error("réseau"));
    expect(await activeEngine().engine.completeJson(input)).toEqual({ a: "groq" });
    create.mockResolvedValueOnce(reply("", "refusal"));
    expect(await activeEngine().engine.completeJson(input)).toEqual({ a: "groq" });
    expect(groqComplete).toHaveBeenCalledTimes(2);
  });

  it("redemande à Claude une réponse coupée au lieu de passer à Groq", async () => {
    const { activeEngine } = await import("./index");
    const { EngineParseError } = await import("./errors");
    create.mockResolvedValueOnce(reply('{"a":', "max_tokens"));
    await expect(activeEngine().engine.completeJson(input)).rejects.toBeInstanceOf(EngineParseError);
    expect(groqComplete).not.toHaveBeenCalled();
  });

  it("confie les tâches légères à Groq quand il est configuré", async () => {
    const { activeEngine } = await import("./index");
    groqComplete.mockResolvedValue({ a: "léger" });
    expect(await activeEngine().engine.completeJson({ ...input, light: true })).toEqual({ a: "léger" });
    expect(create).not.toHaveBeenCalled();
  });

  it("sans Groq, une panne de Claude remonte comme erreur du moteur", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const { activeEngine } = await import("./index");
    const { EngineError } = await import("./errors");
    create.mockRejectedValueOnce(new Error("réseau"));
    await expect(activeEngine().engine.completeJson(input)).rejects.toBeInstanceOf(EngineError);
  });
});
