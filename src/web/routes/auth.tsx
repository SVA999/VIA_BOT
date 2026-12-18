/** Entrar con el enlace de un solo uso del bot y cerrar sesión (ADR-0006). */
import { Hono } from "hono";
import type { FC } from "hono/jsx";
import type { Person } from "../../domain/types";
import { Icon, Layout } from "../components/ui";
import { safePath } from "../forms";
import { clearSession, readSession, writeSession } from "../middleware";
import type { WebEnv } from "../app";

export const MessagePage: FC<{ title: string; body: string; person?: Person | null }> = ({ title, body, person }) => (
  <Layout title={title} person={person}>
    <div class="card empty">
      <Icon name="wallet" class="icon-lg" />
      <h1>{title}</h1>
      <p class="muted">{body}</p>
    </div>
  </Layout>
);

export function authRoutes() {
  const r = new Hono<WebEnv>();

  r.get("/login", async (c) => {
    const repos = c.get("app").repos;
    const token = c.req.query("t") ?? "";
    const personId = /^[A-Za-z0-9]{20,64}$/.test(token) ? await repos.auth.useLoginToken(token) : null;
    if (!personId) return c.html(<MessagePage title="Enlace vencido" body="Pide un enlace nuevo escribiendo /panel en el bot de Telegram." />, 401);
    writeSession(c, await repos.auth.createSession(personId));
    // "ir" permite abrir directo una página (p. ej. el reporte del año); solo rutas internas
    return c.redirect(safePath(c.req.query("ir")));
  });

  r.get("/salir", async (c) => {
    const token = readSession(c);
    if (token) await c.get("app").repos.auth.deleteSession(token);
    clearSession(c);
    return c.html(<MessagePage title="Sesión cerrada" body="Para volver a entrar escribe /panel en el bot de Telegram." />);
  });

  return r;
}
