// Enlace de acceso al panel en modo simulación (no hay Telegram para pedir /panel).
// Uso: npm run sim:login            -> entra como el administrador de la simulación
//      npm run sim:login -- papa    -> entra como Papá   (también: mama)
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8788";
const SECRET = "local-secret-123"; // el de .dev.vars.sim
const USERS = { admin: 111, papa: 222, mama: 333 };

const who = (process.argv[2] ?? "admin").toLowerCase();
const tgId = USERS[who];
if (!tgId) {
  console.error(`Usuario desconocido "${who}". Opciones: ${Object.keys(USERS).join(", ")}`);
  process.exit(1);
}

try {
  await fetch(`${BASE}/__dev/outbox`); // vaciar mensajes anteriores
} catch {
  console.error(`❌ No responde ${BASE}. Ejecuta primero "npm run dev:sim" en otra terminal.`);
  process.exit(1);
}
await fetch(`${BASE}/telegram`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
  body: JSON.stringify({
    update_id: Date.now(),
    message: { message_id: 1, chat: { id: tgId, type: "private" }, from: { id: tgId, first_name: who }, date: 0, text: "/panel" },
  }),
});
const out = await (await fetch(`${BASE}/__dev/outbox`)).json();
const url = (out[0]?.text ?? "").replace(/<[^>]+>/g, "").match(/https?:\/\/\S+/)?.[0];
if (!url) {
  console.error("❌ Esa persona no existe todavía. Ejecuta primero \"npm run simulate\" para crear la familia de prueba.");
  process.exit(1);
}
console.log(`\n🔐 Abre este enlace en el navegador (sirve una vez, 15 minutos):\n\n   ${url}\n`);
