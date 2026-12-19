/** Panel web: arma la aplicación Hono con seguridad, sesión y rutas. Las dependencias llegan ya inyectadas en c.var.app. */
import { Hono } from "hono";
import type { Env } from "../env";
import type { Person } from "../domain/types";
import type { AppDeps } from "../services/context";
import { csrfProtection, requireSession, securityHeaders } from "./middleware";
import { authRoutes, MessagePage } from "./routes/auth";
import { homeRoutes } from "./routes/home";
import { registerRoutes } from "./routes/register";
import { movementRoutes } from "./routes/movements";
import { reportRoutes } from "./routes/reports";
import { debtRoutes } from "./routes/debts";
import { fixedRoutes } from "./routes/fixed";
import { adminRoutes } from "./routes/admin";

export interface WebVars {
  app: AppDeps;
  person: Person;
  /** usuario del bot de Telegram (para armar enlaces de invitación); lo inyecta src/index.ts */
  botUsername: () => Promise<string | null>;
}
export type WebEnv = { Bindings: Env; Variables: WebVars };

export function createWeb() {
  const web = new Hono<WebEnv>();
  web.use("*", securityHeaders());
  web.use("*", csrfProtection());

  // Público: entrar y salir
  web.route("/", authRoutes());

  // Todo lo demás requiere sesión
  web.use(
    "*",
    requireSession((c) => {
      const body = c.env.TELEGRAM_DRY_RUN === "1"
        ? "Modo simulación: ejecuta «npm run sim:login» en una terminal y abre el enlace que te da."
        : "Para entrar, escribe /panel en el bot de Telegram y toca el botón.";
      return c.html(<MessagePage title="VIA" body={body} />, 401);
    }),
  );
  web.route("/", homeRoutes());
  web.route("/", registerRoutes());
  web.route("/", movementRoutes());
  web.route("/", reportRoutes());
  web.route("/", debtRoutes());
  web.route("/", fixedRoutes());
  web.route("/admin", adminRoutes());
  return web;
}
