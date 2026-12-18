/** Proveedor Claude (Anthropic SDK) con salida estructurada validada por Zod (ADR-0003). */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ResultSchema, type AiInput, type ProviderResult } from "../../domain/parsing/ai-schema";

export async function claudeExtract(
  cfg: { apiKey: string; model?: string },
  system: string,
  prompt: string,
  input: AiInput,
): Promise<ProviderResult> {
  const client = new Anthropic({ apiKey: cfg.apiKey, maxRetries: 1, timeout: 20_000 }); // CHAT-10
  const model = cfg.model || "claude-haiku-5-5";
  const content: Anthropic.ContentBlockParam[] = [];
  if (input.image) {
    content.push({ type: "image", source: { type: "base64", media_type: input.image.mediaType, data: input.image.base64 } });
  }
  if (input.pdfBase64) {
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdfBase64 } });
  }
  content.push({ type: "text", text: prompt });

  const response = await client.messages.parse({
    model,
    max_tokens: 4000,
    system,
    output_config: { effort: "low", format: zodOutputFormat(ResultSchema) },
    messages: [{ role: "user", content }],
  });
  const usage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
  // Si el modelo se niega, no se adivina nada: el bot le pide a la persona escribirlo en el formato simple.
  if (response.stop_reason === "refusal") return { parsed: null, model, usage };
  return { parsed: response.parsed_output ?? null, model, usage };
}
