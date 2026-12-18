// Usa tu bot REAL de Telegram contra el servidor local (npm run dev), sin publicar nada en internet.
// Telegram guarda los mensajes y este script los va pidiendo ("long polling") y se los pasa al servidor local.
//
//   Terminal 1:  npm run dev
//   Terminal 2:  npm run bot:local
import { readFileSync } from "node:fs";

const LOCAL = process.env.BASE_URL ?? "http://127.0.0.1:8787";

function readDevVars(path = ".dev.vars") {
  const vars = {};
  try {
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    console.error("❌ No encontré .dev.vars. Cópialo desde .dev.vars.example y llena tus datos.");
    process.exit(1);
  }
  return vars;
}

const vars = readDevVars();
const TOKEN = vars.TELEGRAM_BOT_TOKEN ?? "";
const SECRET = vars.TELEGRAM_WEBHOOK_SECRET ?? "";
if (!/^\d+:[\w-]{20,}$/.test(TOKEN)) {
  console.error("❌ TELEGRAM_BOT_TOKEN en .dev.vars no parece un token real. Pídelo a @BotFather.");
  process.exit(1);
}
if (vars.TELEGRAM_DRY_RUN === "1") {
  console.error("❌ En .dev.vars pon TELEGRAM_DRY_RUN=0 para que el bot conteste de verdad.");
  process.exit(1);
}

async function tg(method, payload = {}) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${method}: ${json.description}`);
  return json.result;
}

// 1. ¿Está corriendo el servidor local?
try {
  await fetch(`${LOCAL}/health`);
} catch {
  console.error(`❌ No responde ${LOCAL}. Primero ejecuta "npm run dev" en otra terminal.`);
  process.exit(1);
}

// 2. Datos del bot; quitar el webhook (si estaba publicado) para poder recibir aquí.
const me = await tg("getMe");
const info = await tg("getWebhookInfo");
if (info.url) {
  console.log(`⚠️  El bot tenía un webhook (${info.url}). Lo quito mientras pruebas en local.`);
  console.log("    Cuando termines, abre /setup en tu Worker publicado para volver a conectarlo.");
}
await tg("deleteWebhook", { drop_pending_updates: false });
await fetch(`${LOCAL}/setup?code=${encodeURIComponent(vars.ADMIN_SETUP_CODE ?? "")}&webhook=0`).catch(() => {});

console.log(`\n🤖 Bot @${me.username} escuchando en modo local.`);
console.log(`   Primera vez: abre https://t.me/${me.username}?start=${vars.ADMIN_SETUP_CODE} para volverte administrador.`);
console.log("   Detén con Ctrl+C.\n");

// 3. Bucle: pedir mensajes y pasarlos al servidor local.
let offset = 0;
let stop = false;
process.on("SIGINT", () => {
  stop = true;
  console.log("\n👋 Detenido.");
  process.exit(0);
});

while (!stop) {
  try {
    const updates = await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["message", "callback_query"] });
    for (const u of updates) {
      offset = u.update_id + 1;
      const who = (u.message ?? u.callback_query)?.from?.first_name ?? "?";
      const what = u.message?.text ?? (u.message?.photo ? "📸 foto" : u.message?.document ? "📎 archivo" : u.callback_query ? `[botón ${u.callback_query.data}]` : "…");
      console.log(`📩 ${who}: ${what}`);
      const res = await fetch(`${LOCAL}/telegram`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
        body: JSON.stringify(u),
      });
      if (!res.ok) console.error(`   ⚠️ el servidor local respondió ${res.status}`);
    }
  } catch (err) {
    console.error(`⚠️ ${err.message}. Reintento en 3 s…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
