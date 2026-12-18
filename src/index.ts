import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Env } from "./types";
import { BOT_COMMANDS, Telegram, type TgUpdate } from "./telegram";
import { handleUpdate } from "./bot/handlers";
import { runReminders } from "./reminders";
import { web } from "./web/app";

const app = new Hono<{ Bindings: Env }>();

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Webhook de Telegram */
app.post("/telegram", async (c) => {
  const secret = c.req.header("x-telegram-bot-api-secret-token") ?? "";
  if (!safeEqual(secret, c.env.TELEGRAM_WEBHOOK_SECRET ?? "")) return c.text("forbidden", 403);

  const update = await c.req.json<TgUpdate>();
  const deps = { env: c.env, tg: new Telegram(c.env), origin: new URL(c.req.url).origin };
  const work = handleUpdate(update, deps).catch(async (err) => {
    console.error("Error procesando update:", err);
    const chatId = update.message?.chat.id ?? update.callback_query?.message?.chat.id;
    if (chatId) await deps.tg.send(chatId, "😓 Algo falló. Intenta otra vez en un momento.");
  });
  // En pruebas locales se espera el resultado; en producción se responde rápido a Telegram.
  if (c.env.TELEGRAM_DRY_RUN === "1") await work;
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

/** Borra todos los datos para empezar de cero (simulación). */
app.post("/__dev/reset", async (c) => {
  const tables = [
    "transactions", "drafts", "chat_state", "invites", "login_tokens", "sessions", "reminder_log", "ai_usage", "outbox",
    "household_members", "categories", "accounts",
  ];
  await c.env.DB.batch([
    ...tables.map((t) => c.env.DB.prepare(`DELETE FROM ${t}`)),
    c.env.DB.prepare("UPDATE people SET default_book_id = NULL"),
    c.env.DB.prepare("DELETE FROM books"),
    c.env.DB.prepare("DELETE FROM households"),
    c.env.DB.prepare("DELETE FROM people"),
  ]);
  return c.json({ ok: true });
});

app.post("/__dev/reminders", async (c) => {
  const at = c.req.query("at"); // ISO UTC, p. ej. 2026-12-20T01:00:00Z (= domingo 20:00 en Bogotá)
  return c.json(await runReminders(c.env, at ? new Date(at) : new Date()));
});

app.route("/", web);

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
    ctx.waitUntil(runReminders(env).then((r) => console.log(`Recordatorios enviados: ${r.sent}`)));
  },
} satisfies ExportedHandler<Env>;
