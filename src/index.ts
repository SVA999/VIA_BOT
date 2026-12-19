/**
 * Punto de composición de VIA (ARQ-6): aquí, y solo aquí, se crean las implementaciones concretas
 * (D1, Telegram, IA, reloj) y se inyectan en el bot, el panel y el cron.
 */
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { todayLocal } from "./domain/dates";
import { tzOffset, type Env } from "./env";
import type { AppDeps } from "./services/context";
import { createRepos } from "./infra/d1";
import { createAiExtractor } from "./infra/ai";
import { BOT_COMMANDS, Telegram, type TgUpdate } from "./infra/telegram";
import { handleUpdate } from "./bot/router";
import { runReminders } from "./bot/reminders";
import { runSchedules } from "./bot/schedules";
import type { BotDeps } from "./bot/deps";
import { createWeb, type WebVars } from "./web/app";

export function buildDeps(env: Env, now = () => new Date()): AppDeps {
  return {
    repos: createRepos(env.DB),
    ai: createAiExtractor(env),
    clock: { now, today: () => todayLocal(tzOffset(env), now()) },
  };
}

function botDeps(env: Env, origin: string, app = buildDeps(env)): BotDeps {
  return { app, tg: new Telegram(env), origin, setupCode: env.ADMIN_SETUP_CODE ?? "" };
}

/** Comparación en tiempo constante (evita adivinar el secreto por tiempos de respuesta). */
function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const app = new Hono<{ Bindings: Env; Variables: WebVars }>();

/** Webhook de Telegram (firmado con un secreto en la cabecera). */
app.post("/telegram", async (c) => {
  const secret = c.req.header("x-telegram-bot-api-secret-token") ?? "";
  if (!safeEqual(secret, c.env.TELEGRAM_WEBHOOK_SECRET ?? "")) return c.text("forbidden", 403);
  const update = await c.req.json<TgUpdate>();
  const deps = botDeps(c.env, new URL(c.req.url).origin);
  const work = handleUpdate(deps, update).catch(async (err) => {
    console.error("Error procesando update:", err);
    const chatId = update.message?.chat.id ?? update.callback_query?.message?.chat.id;
    if (chatId) await deps.tg.send(chatId, "😓 Algo falló. Intenta otra vez en un momento.");
  });
  // En el PC (simulación o bot:local) se espera el resultado: en `wrangler dev` el trabajo en segundo plano
  // no siempre termina y las respuestas se perdían sin error. En producción se responde rápido a Telegram.
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(c.req.url).hostname);
  if (c.env.TELEGRAM_DRY_RUN === "1" || local) await work;
  else c.executionCtx.waitUntil(work);
  return c.text("ok");
});

/**
 * Configura el webhook y los comandos del bot. Abrir una vez: /setup?code=ADMIN_SETUP_CODE
 * Con &webhook=0 solo configura los comandos (lo usa scripts/local-bot.mjs para probar en el PC).
 */
app.get("/setup", async (c) => {
  if (!safeEqual(c.req.query("code") ?? "", c.env.ADMIN_SETUP_CODE ?? "")) return c.text("forbidden", 403);
  const tg = new Telegram(c.env);
  const origin = new URL(c.req.url).origin;
  const webhook = c.req.query("webhook") === "0"
    ? "sin webhook (modo local)"
    : await tg.call("setWebhook", {
        url: `${origin}/telegram`,
        secret_token: c.env.TELEGRAM_WEBHOOK_SECRET,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: true,
      });
  const commands = await tg.call("setMyCommands", { commands: BOT_COMMANDS, language_code: "es" });
  await tg.call("setMyCommands", { commands: BOT_COMMANDS });
  const me = await tg.call<{ username: string }>("getMe", {});
  return c.json({
    webhook: webhook ?? "revisa TELEGRAM_BOT_TOKEN",
    commands,
    bot: me?.username ? `https://t.me/${me.username}` : null,
    next: me?.username ? `Abre https://t.me/${me.username}?start=${c.env.ADMIN_SETUP_CODE} para ser el administrador.` : null,
  });
});

app.get("/health", (c) => c.json({ ok: true }));

/**
 * Rutas de prueba: solo existen con TELEGRAM_DRY_RUN=1 Y desde el propio PC (127.0.0.1 / localhost).
 * Así, aunque alguien active el modo de prueba por error en producción, no se pueden usar desde internet.
 */
app.use("/__dev/*", async (c, next) => {
  const host = new URL(c.req.url).hostname;
  if (c.env.TELEGRAM_DRY_RUN !== "1" || !["127.0.0.1", "localhost", "[::1]"].includes(host)) return c.notFound();
  await next();
});

/** Ver y vaciar los mensajes "enviados" en modo de prueba. */
app.get("/__dev/outbox", async (c) => {
  const rows = await c.env.DB.prepare("SELECT * FROM outbox ORDER BY id").all<{ method: string; payload: string }>();
  await c.env.DB.prepare("DELETE FROM outbox").run();
  return c.json((rows.results ?? []).map((r) => ({ method: r.method, ...JSON.parse(r.payload) })));
});

/** Borra los datos de la simulación. Conserva las categorías globales activas; borra las archivadas (las crean las pruebas). */
app.post("/__dev/reset", async (c) => {
  const tables = [
    "schedule_runs", "transactions", "schedules", "drafts", "chat_state", "invites", "login_tokens", "sessions", "reminder_log", "ai_usage", "outbox",
    "household_members", "accounts",
  ];
  await c.env.DB.batch([
    ...tables.map((t) => c.env.DB.prepare(`DELETE FROM ${t}`)),
    c.env.DB.prepare("UPDATE people SET default_book_id = NULL"),
    c.env.DB.prepare("DELETE FROM books"),
    c.env.DB.prepare("DELETE FROM households"),
    c.env.DB.prepare("DELETE FROM people"),
    c.env.DB.prepare("DELETE FROM categories WHERE active = 0"),
  ]);
  return c.json({ ok: true });
});

/** Ejecuta los recordatorios como si fuera cierta hora (?at=ISO UTC). */
app.post("/__dev/reminders", async (c) => {
  const at = c.req.query("at");
  const now = at ? new Date(at) : new Date();
  const deps = botDeps(c.env, new URL(c.req.url).origin, buildDeps(c.env, () => now));
  return c.json(await runReminders(deps, tzOffset(c.env), now));
});

/** Ejecuta los programados como si fuera cierta hora (?at=ISO UTC). */
app.post("/__dev/schedules", async (c) => {
  const at = c.req.query("at");
  const now = at ? new Date(at) : new Date();
  const deps = botDeps(c.env, new URL(c.req.url).origin, buildDeps(c.env, () => now));
  return c.json(await runSchedules(deps, tzOffset(c.env), now));
});

/** Panel web: recibe las dependencias ya armadas. */
app.use("*", async (c, next) => {
  c.set("app", buildDeps(c.env));
  c.set("botUsername", async () => (await new Telegram(c.env).call<{ username: string }>("getMe", {}))?.username ?? null);
  await next();
});
app.route("/", createWeb());

// Errores: se registran en los logs, pero al usuario no se le muestran detalles internos.
app.onError((err, c) => {
  // Respuestas HTTP intencionales (p. ej. 403 del filtro CSRF) se devuelven tal cual
  if (err instanceof HTTPException) return err.getResponse();
  console.error("Error no controlado:", err);
  return c.text("Algo salió mal. Intenta de nuevo en un momento.", 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const now = new Date();
    const deps = botDeps(env, "", buildDeps(env, () => now));
    ctx.waitUntil(
      runSchedules(deps, tzOffset(env), now)
        .then((r) => console.log(`Programados avisados: ${r.sent}`))
        .catch((err) => console.error("Programados fallaron:", err))
        .then(() => runReminders(deps, tzOffset(env), now))
        .then((r) => console.log(`Recordatorios enviados: ${r.sent}`)),
    );
  },
} satisfies ExportedHandler<Env>;
