import { afterEach, describe, expect, it, vi } from "vitest";
import { geminiExtract, GEMINI_MODELS } from "../../src/infra/ai/gemini";

const ok = (model: string) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [], question: model }) }] } }] }), { status: 200 });
const fail = (status: number) => new Response(JSON.stringify({ error: { code: status } }), { status });
const modelOf = (url: string) => decodeURIComponent(url.split("/models/")[1].split(":")[0]);

function stubFetch(answers: Record<string, () => Promise<Response>>) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const m = modelOf(url);
    calls.push(m);
    return answers[m]();
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("Gemini (CHAT-10)", () => {
  const run = (model?: string) => geminiExtract({ apiKey: "clave-de-prueba", model }, "sistema", "45000 mercado", {});

  it("CHAT-10: usa primero el modelo pequeño", async () => {
    const calls = stubFetch({ [GEMINI_MODELS[0]]: async () => ok("lite") });
    const r = await run();
    expect(calls).toEqual([GEMINI_MODELS[0]]);
    expect(r.model).toBe("gemini-flash-lite-latest");
  });

  it("CHAT-10: si el modelo está saturado (503) prueba el siguiente", async () => {
    const calls = stubFetch({ [GEMINI_MODELS[0]]: async () => fail(503), [GEMINI_MODELS[1]]: async () => ok("flash") });
    const r = await run();
    expect(calls).toEqual(GEMINI_MODELS);
    expect(r.model).toBe(GEMINI_MODELS[1]);
  });

  it("CHAT-10: si no responde a tiempo prueba el siguiente", async () => {
    const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
    const calls = stubFetch({ [GEMINI_MODELS[0]]: async () => { throw timeout; }, [GEMINI_MODELS[1]]: async () => ok("flash") });
    expect((await run()).model).toBe(GEMINI_MODELS[1]);
    expect(calls).toHaveLength(2);
  });

  it("CHAT-10: un error de clave (403) no reintenta y falla con un mensaje claro", async () => {
    const calls = stubFetch({ [GEMINI_MODELS[0]]: async () => fail(403) });
    await expect(run()).rejects.toThrow(/403/);
    expect(calls).toHaveLength(1);
  });

  it("CHAT-10: si todos fallan, lanza un error (el bot pide escribir a mano)", async () => {
    stubFetch({ [GEMINI_MODELS[0]]: async () => fail(429), [GEMINI_MODELS[1]]: async () => fail(503) });
    await expect(run()).rejects.toThrow(/Gemini no respondió/);
  });

  it("CHAT-10: GEMINI_MODEL va primero, sin repetir modelos", async () => {
    const calls = stubFetch({ [GEMINI_MODELS[1]]: async () => fail(503), [GEMINI_MODELS[0]]: async () => ok("lite") });
    await run(GEMINI_MODELS[1]);
    expect(calls).toEqual([GEMINI_MODELS[1], GEMINI_MODELS[0]]);
  });
});
