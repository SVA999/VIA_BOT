import type { AppDeps } from "../services/context";
import type { Telegram } from "../infra/telegram";

/** Lo que necesita la interfaz de Telegram. Se arma en src/index.ts (punto de composición). */
export interface BotDeps {
  app: AppDeps;
  tg: Telegram;
  /** origen público del Worker (para enlaces al panel) */
  origin: string;
  /** código de instalación del administrador (ADMIN_SETUP_CODE) */
  setupCode: string;
}
