/** Seguridad del panel (ADR-0006): cabeceras, CSRF y sesión. */
import type { Context, MiddlewareHandler } from "hono";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { WebEnv } from "./app";

export const COOKIE = "via_session";

/** CSP sin código en línea (UI-25): scripts y estilos solo desde archivos propios. */
export const securityHeaders = (): MiddlewareHandler<WebEnv> =>
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
    },
    referrerPolicy: "no-referrer",
  });

/** Formularios solo desde este mismo sitio (cabecera Origin). */
export const csrfProtection = (): MiddlewareHandler<WebEnv> => csrf();

const isHttps = (c: Context) => new URL(c.req.url).protocol === "https:";

/** En https la cookie lleva el prefijo __Host- (solo este dominio, siempre segura). */
export function readSession(c: Context): string | undefined {
  return isHttps(c) ? getCookie(c, COOKIE, "host") : getCookie(c, COOKIE);
}

export function writeSession(c: Context, token: string) {
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: isHttps(c),
    sameSite: "Lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    ...(isHttps(c) ? { prefix: "host" as const } : {}),
  });
}

export function clearSession(c: Context) {
  deleteCookie(c, COOKIE, { path: "/", secure: isHttps(c), ...(isHttps(c) ? { prefix: "host" as const } : {}) });
}

/** Exige sesión; si no hay, muestra cómo entrar. Las páginas con datos no se guardan en caché. */
export function requireSession(onMissing: (c: Context<WebEnv>) => Response | Promise<Response>): MiddlewareHandler<WebEnv> {
  return async (c, next) => {
    const token = readSession(c);
    const person = token ? await c.get("app").repos.auth.sessionPerson(token) : null;
    if (!person) return onMissing(c);
    c.set("person", person);
    await next();
    c.header("Cache-Control", "no-store");
  };
}
