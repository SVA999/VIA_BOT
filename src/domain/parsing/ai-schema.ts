import { z } from "zod";

/** Lo que la IA (Claude o Gemini) debe devolver por cada movimiento. */
export const ItemSchema = z.object({
  type: z.enum(["expense", "income", "transfer"]),
  amount: z.number(),
  currency: z.enum(["COP", "USD", "EUR"]),
  description: z.string(),
  book: z.string().nullable(),
  category: z.string().nullable(),
  account: z.string().nullable(),
  to_account: z.string().nullable(),
  person: z.string().nullable(),
  date: z.string().nullable(),
});

export const ResultSchema = z.object({
  items: z.array(ItemSchema),
  question: z.string().nullable(),
});

export type AiItem = z.infer<typeof ItemSchema>;
export type AiParsed = z.infer<typeof ResultSchema>;

export interface AiInput {
  text?: string;
  image?: { base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif" };
  pdfBase64?: string;
}

export interface ProviderResult {
  parsed: AiParsed | null;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}
