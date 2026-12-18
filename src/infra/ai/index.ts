/**
 * Elige el proveedor de IA según la configuración (AI_PROVIDER):
 *   "anthropic" -> Claude Haiku 5.5 (uso real) · "gemini" -> Gemini (solo pruebas) · vacío -> automático (primero Claude).
 */
import type { Env } from "../../env";
import type { AiExtractor } from "../../services/ports";
import { claudeExtract } from "./claude";
import { geminiExtract } from "./gemini";

export function pickProvider(env: Pick<Env, "AI_PROVIDER" | "ANTHROPIC_API_KEY" | "GEMINI_API_KEY">): "anthropic" | "gemini" | null {
  const wanted = (env.AI_PROVIDER ?? "").trim().toLowerCase();
  if (wanted === "anthropic") return env.ANTHROPIC_API_KEY ? "anthropic" : null;
  if (wanted === "gemini") return env.GEMINI_API_KEY ? "gemini" : null;
  if (env.ANTHROPIC_API_KEY) return "anthropic";
  if (env.GEMINI_API_KEY) return "gemini";
  return null;
}

export function createAiExtractor(env: Env): AiExtractor {
  const provider = pickProvider(env);
  return {
    provider,
    async extract(system, prompt, input) {
      if (provider === "anthropic") return claudeExtract({ apiKey: env.ANTHROPIC_API_KEY!, model: env.AI_MODEL }, system, prompt, input);
      if (provider === "gemini") return geminiExtract({ apiKey: env.GEMINI_API_KEY!, model: env.GEMINI_MODEL }, system, prompt, input);
      throw new Error("No hay proveedor de IA configurado");
    },
  };
}
