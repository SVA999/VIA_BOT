/** Variables y secretos del Worker (wrangler.jsonc + `wrangler secret put`). */
export interface Env {
  DB: D1Database;
  APP_NAME: string;
  TIMEZONE_OFFSET_HOURS: string;
  AI_MODEL: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  ADMIN_SETUP_CODE: string;
  /** "anthropic" | "gemini" | "" (automático: usa la que tenga clave, primero Claude) */
  AI_PROVIDER?: string;
  ANTHROPIC_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  TELEGRAM_DRY_RUN?: string;
}

export function tzOffset(env: Pick<Env, "TIMEZONE_OFFSET_HOURS">): number {
  return Number(env.TIMEZONE_OFFSET_HOURS ?? "-5");
}
