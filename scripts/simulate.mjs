// Simula una familia completa contra el servidor de simulación (no llama a Telegram ni a la IA).
// Uso:  npm run db:migrate:sim  (una vez) ;  npm run dev:sim  (otra terminal) ;  npm run simulate
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8788";
const SECRET = process.env.WEBHOOK_SECRET ?? "local-secret-123";
const SETUP = process.env.ADMIN_SETUP_CODE ?? "setup-local-12345";

const USERS = {
  andres: { id: 111, first_name: "Andrés" },
  papa: { id: 222, first_name: "Papá" },
  mama: { id: 333, first_name: "Mamá" },
};
let updateId = 1;
let msgId = 1000;
let failures = 0;

async function post(update) {
  const res = await fetch(`${BASE}/telegram`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify({ update_id: updateId++, ...update }),
  });
  if (!res.ok) throw new Error(`webhook ${res.status}`);
  return outbox();
}

async function outbox() {
  return (await fetch(`${BASE}/__dev/outbox`)).json();
}

function say(user, text) {
  const u = USERS[user];
  return post({ message: { message_id: msgId++, chat: { id: u.id, type: "private" }, from: u, date: 0, text } });
}

function tap(user, data, messageId = 1) {
  const u = USERS[user];
  return post({ callback_query: { id: String(msgId++), from: u, data, message: { message_id: messageId, chat: { id: u.id, type: "private" }, date: 0 } } });
}

const plain = (s) => (s ?? "").replace(/<[^>]+>/g, "");
const buttons = (m) => (m.reply_markup?.inline_keyboard ?? []).flat();
const texts = (out) => out.filter((m) => m.text).map((m) => plain(m.text));
const button = (out, label) => out.flatMap(buttons).find((b) => b.text.includes(label));

function show(title, out) {
  console.log(`\n── ${title}`);
  for (const m of out) {
    if (m.method === "answerCallbackQuery") {
      if (m.text) console.log(`   (aviso: ${m.text})`);
      continue;
    }
    if (m.method === "sendChatAction" || m.method === "getMe") continue;
    console.log(plain(m.text).split("\n").map((l) => `   ${l}`).join("\n"));
    const b = buttons(m).map((x) => `[${x.text}]`).join(" ");
    if (b) console.log(`   ${b}`);
  }
}

function check(cond, label) {
  console.log(`${cond ? "   ✅" : "   ❌"} ${label}`);
  if (!cond) failures++;
}

async function login(user) {
  const out = await say(user, "/panel");
  // En local el enlace llega como texto (Telegram no acepta botones hacia 127.0.0.1)
  const url = button(out, "Abrir panel")?.url ?? plain(out[0]?.text).match(/https?:\/\/\S+/)?.[0];
  const res = await fetch(url.replace(/^https?:\/\/[^/]+/, BASE), { redirect: "manual" });
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  return cookie;
}

async function web(cookie, path, form) {
  const res = await fetch(`${BASE}${path}`, {
    method: form ? "POST" : "GET",
    redirect: "manual",
    headers: {
      cookie,
      ...(form ? { "content-type": "application/x-www-form-urlencoded", origin: BASE } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  return { status: res.status, location: res.headers.get("location"), body: await res.text() };
}

/* ═══════════════ Escenario ═══════════════ */

const reset = await fetch(`${BASE}/__dev/reset`, { method: "POST" }).catch(() => null);
if (!reset?.ok) {
  console.error(`❌ No responde el servidor de simulación en ${BASE}. Ejecuta "npm run dev:sim" en otra terminal.`);
  process.exit(1);
}

let out = await say("andres", "hola");
show("Desconocido escribe", out);
check(texts(out)[0].includes("privado"), "rechaza a quien no está invitado");

out = await say("andres", `/start ${SETUP}`);
show("Andrés se vuelve admin", out);
check(texts(out)[0].includes("administrador"), "crea al administrador");

const andresCookie = await login("andres");
check(Boolean(andresCookie), "el enlace de /panel abre sesión");

let r = await web(andresCookie, "/admin/hogares", { name: "Casa" });
check(r.status === 302, "crea el hogar Casa desde el panel");
r = await web(andresCookie, "/admin");
const casaAdminBook = r.body.match(/href="\/admin\/libros\/(\d+)"[^>]*>Cuentas y categorías/)?.[1];
r = await web(andresCookie, `/admin/libros/${casaAdminBook}/cuentas`, { name: "Nequi", kind: "wallet", currency: "COP", opening_balance: "0", aliases: "nequi,neki" });
check(r.status === 302, "la Casa tiene dos cuentas: Efectivo y Nequi");

out = await say("andres", "/invitar Papá casa");
show("Invitar a Papá", out);
const papaCode = texts(out)[0].match(/start=(\w+)/)?.[1];
out = await say("andres", "/invitar Mamá casa");
const mamaCode = texts(out)[0].match(/start=(\w+)/)?.[1];
check(Boolean(papaCode && mamaCode), "genera enlaces de invitación");

out = await say("papa", `/start ${papaCode}`);
show("Papá abre su invitación", out);
check(texts(out)[0].includes("Bienvenido"), "Papá queda conectado");
out = await say("mama", `/start ${mamaCode}`);
check(texts(out)[0].includes("Bienvenido"), "Mamá queda conectada");
out = await say("mama", `/start ${mamaCode}`);
check(texts(out)[0].includes("Hola"), "la invitación no se puede reutilizar por otro");

out = await say("papa", "45000 mercado");
show("Papá: 45000 mercado (sin decir la cuenta)", out);
check(texts(out)[0].includes("¿De qué cuenta salió") && Boolean(button(out, "Nequi")), "sin cuenta: pregunta con botones");
out = await tap("papa", button(out, "Efectivo").callback_data);
show("Toca 💳 Efectivo", out);
check(texts(out)[0].includes("Efectivo") && texts(out)[0].includes("Guardado"), "un toque en la cuenta lo guarda");
const mercadoUndo = button(out, "Deshacer").callback_data;

out = await say("papa", "38500 gasolina nequi");
show("Papá: 38500 gasolina nequi", out);
check(texts(out)[0].includes("Transporte") && texts(out)[0].includes("Nequi") && texts(out)[0].includes("Guardado"), "con la cuenta en el mensaje se guarda directo");

out = await say("papa", "mamá 20000 droguería efectivo");
show("Papá registra un gasto de Mamá", out);
check(texts(out)[0].includes("Mamá") && texts(out)[0].includes("Salud") && texts(out)[0].includes("Guardado"), "gasto asignado a Mamá");

out = await say("papa", "+2000000 salario nequi");
show("Papá: +2000000 salario nequi", out);
check(texts(out)[0].includes("Salario") && texts(out)[0].includes("a Nequi"), "ingreso a la cuenta Nequi");

out = await say("papa", "ayer 80 mil luz efectivo");
check(texts(out)[0].includes("ayer") && texts(out)[0].includes("$80.000"), "fecha y monto con 'mil'");

out = await say("papa", "50 almuerzo efectivo");
show("Papá: 50 almuerzo efectivo (monto dudoso)", out);
const x1000 = button(out, "Eran $50.000");
check(Boolean(x1000) && texts(out)[0].includes("Sin guardar"), "pregunta antes de guardar un monto pequeño");
out = await tap("papa", x1000.callback_data);
show("Toca ✅ Eran $50.000", out);
check(texts(out)[0].includes("$50.000") && texts(out)[0].includes("Guardado"), "un toque corrige y guarda");

out = await say("papa", "30000 regalo tía efectivo");
show("Papá: 30000 regalo tía efectivo (categoría desconocida, sin IA)", out);
check(texts(out)[0].includes("¿Qué categoría es?"), "pregunta la categoría");
out = await tap("papa", button(out, "Otros").callback_data);
show("Toca 📦 Otros", out);
check(texts(out)[0].includes("Otros") && texts(out)[0].includes("Guardado"), "un toque en la categoría lo guarda");

out = await say("papa", "100000 de nequi a efectivo");
show("Papá: 100000 de nequi a efectivo", out);
check(texts(out)[0].includes("Movimiento") && texts(out)[0].includes("Nequi → Efectivo"), "movimiento entre cuentas");

out = await say("papa", "20000 pan");
out = await tap("papa", button(out, "Más opciones").callback_data);
show("Más opciones de un borrador", out);
check(Boolean(button(out, "Monto")) && Boolean(button(out, "Fecha")), "más opciones muestra todas las correcciones");
out = await tap("papa", button(out, "Cancelar").callback_data);
check(texts(out)[0].includes("Cancelado"), "cancelar un borrador");

out = await tap("papa", mercadoUndo);
show("Deshacer el mercado", out);
check(texts(out)[0].includes("Borrado"), "deshacer borra el movimiento");
out = await tap("papa", button(out, "Restaurar").callback_data);
check(texts(out)[0].includes("Guardado"), "restaurar lo recupera");

out = await say("mama", "12mil pan casa");
show("Mamá: 12mil pan casa", out);
out = await tap("mama", button(out, "Nequi").callback_data);
check(texts(out)[0].includes("$12.000") && texts(out)[0].includes("Mercado") && texts(out)[0].includes("Guardado"), "Mamá registra en Casa");

out = await say("papa", "/hoy");
show("/hoy", out);
out = await say("papa", "/mes");
show("/mes", out);
check(texts(out)[0].includes("Gastos") && texts(out)[0].includes("Quién gastó"), "resumen del mes con personas");

out = await say("papa", "/saldo efectivo 1800000");
show("/saldo efectivo 1800000", out);
check(texts(out)[0].includes("Ajusté"), "ajuste de saldo (gastos no registrados)");

out = await say("papa", "/saldos");
show("/saldos", out);

out = await say("papa", "/ultimos");
show("/ultimos", out);

out = await say("papa", "/personal 15000 almuerzo");
show("Papá: /personal 15000 almuerzo", out);
check(texts(out)[0].includes("Personal"), "registro en el libro personal");

out = await say("andres", "12mil almuerzo");
show("Andrés (solo personal): 12mil almuerzo", out);
check(texts(out)[0].includes("Personal Andrés"), "lo de Andrés queda en su libro personal");

/* ── Deudas y préstamos ── */
out = await say("andres", "/deuda Moto 6000000 debo 4500000 cuota 250000");
show("Andrés registra la deuda de la moto", out);
check(texts(out)[0].includes("Deuda registrada") && texts(out)[0].includes("$4.500.000"), "registrar deuda con lo ya abonado");

out = await say("andres", "Abono Moto 250000");
show("Andrés: Abono Moto 250000", out);
check(texts(out)[0].includes("Abono a deuda") && texts(out)[0].includes("Te falta $4.250.000"), "abono descuenta la deuda y dice cuánto falta");

out = await say("andres", "presté 100000 a Pedro");
show("Andrés: presté 100000 a Pedro", out);
check(texts(out)[0].includes("Pedro (nuevo)"), "préstamo a alguien nuevo pide confirmar");
out = await tap("andres", button(out, "Guardar").callback_data);
show("Toca Guardar", out);
check(texts(out)[0].includes("Pedro todavía te debe $100.000"), "préstamo guardado y saldo de Pedro");

out = await say("andres", "Pedro me pagó 40000");
show("Andrés: Pedro me pagó 40000", out);
check(texts(out)[0].includes("Te pagaron") && texts(out)[0].includes("$60.000"), "pago recibido descuenta lo que te deben");

out = await say("andres", "/deudas");
show("/deudas", out);
check(texts(out)[0].includes("Moto") && texts(out)[0].includes("Pedro") && Boolean(button(out, "Abonar cuota")), "resumen de deudas con botón de cuota");

out = await say("andres", "/por mamá 10000 pan");
show("Andrés intenta registrar por Mamá (no está en el hogar)", out);
check(!texts(out)[0].includes("Guardado"), "no puede registrar en un hogar al que no pertenece");

out = await say("papa", "hola cómo vas");
show("Mensaje sin monto", out);

r = await fetch(`${BASE}/__dev/reminders?at=2026-12-18T01:00:00Z`, { method: "POST" }).then((x) => x.json());
out = await outbox();
show(`Recordatorios 20:00 (${r.sent} enviados)`, out);
check(r.sent === 3, "recordatorio diario a las 3 personas");

r = await fetch(`${BASE}/__dev/reminders?at=2026-12-18T01:30:00Z`, { method: "POST" }).then((x) => x.json());
await outbox();
check(r.sent === 0, "no repite el recordatorio el mismo día");

// Panel web
const papaCookie = await login("papa");
r = await web(papaCookie, "/");
check(r.status === 200 && r.body.includes("En qué se fue la plata") && r.body.includes("Mercado"), "panel: resumen de Papá");
check(!r.body.includes("Personal Andrés"), "panel: Papá no ve el libro personal de Andrés");
r = await web(papaCookie, "/movimientos");
check(r.status === 200 && r.body.includes("droguería"), "panel: lista de movimientos");
const casaId = (await web(papaCookie, "/")).body.match(/href="\/\?libro=(\d+)[^"]*">🏠 /)?.[1];
const mamaId = r.body.match(/<option value="(\d+)"[^>]*>Mamá<\/option>/)?.[1];
const casaAccount = r.body.match(/name="account_id" required=""><option value="">[^<]*<\/option><optgroup label="Cuentas"><option value="(\d+)"/)?.[1];
r = await web(papaCookie, "/movimientos", { book_id: casaId, type: "expense", amount: "65.000", description: "Gas", category_id: "", account_id: casaAccount, occurred_on: "2026-12-17", person_id: mamaId });
check(r.status === 302 && decodeURIComponent(r.location).includes("agregado"), "panel: agregar movimiento");
r = await web(papaCookie, `/export.csv?libro=${casaId}&mes=2026-12`);
check(r.body.includes('"Fecha";"Tipo"') && r.body.includes('"Mercado"') && r.body.includes('"Gas"'), "panel: exportar CSV");
r = await web(papaCookie, "/admin");
check(r.status === 403, "panel: Papá no entra a Administrar");
r = await web(andresCookie, "/admin");
check(r.status === 200 && r.body.includes("Personas") && r.body.includes("Uso de IA"), "panel: admin ve Administrar");
const andresBook = r.body.match(/href="\/admin\/libros\/(\d+)">👤 Andrés/)?.[1];
r = await web(andresCookie, `/admin/libros/${andresBook}/cuentas`, { name: "Nu", kind: "bank", currency: "COP", opening_balance: "250.000", aliases: "nu,nubank" });
check(r.status === 302, "admin: agregar cuenta Nu con saldo inicial");
// Panel: deudas y resumen editable
r = await web(andresCookie, "/deudas");
check(r.status === 200 && r.body.includes("Moto") && r.body.includes("29% pagado") && r.body.includes("Pedro"), "panel: página de deudas con avance");
const motoId = r.body.match(/action="\/deudas\/(\d+)\/mover"/)?.[1];
const andresMoney = r.body.match(/<select name="account_id" required=""><option value="">— Elige la cuenta —<\/option><option value="(\d+)">Efectivo/)?.[1];
r = await web(andresCookie, `/deudas/${motoId}/mover`, { action: "abono", amount: "250.000", account_id: andresMoney, occurred_on: "2026-12-17" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Abono Moto"), "panel: abonar desde la página de deudas");
r = await web(andresCookie, "/deudas");
check(r.body.includes("$4.000.000"), "panel: la deuda baja con el abono ($4.000.000)");
r = await web(andresCookie, "/deudas/nueva", { book_id: andresBook, name: "Celular", counterparty: "Claro", kind: "debt", principal: "1.200.000", pending: "", installment: "100.000" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Celular"), "panel: registrar deuda nueva");
r = await web(andresCookie, "/deudas/nueva", { book_id: andresBook, name: "Mal", principal: "100", pending: "500" });
check(decodeURIComponent(r.location).includes("⚠️"), "panel: rechaza lo que debes mayor al monto original");
r = await web(andresCookie, "/prestamos/nuevo", { counterparty: "Laura", amount: "170.000", account_id: andresMoney, occurred_on: "2026-12-17" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Laura"), "panel: registrar préstamo dado");
r = await web(andresCookie, "/prestamos/nuevo", { counterparty: "Laura", amount: "170.000", account_id: andresMoney, occurred_on: "2099-01-01" });
check(decodeURIComponent(r.location).includes("⚠️"), "panel: rechaza fechas futuras");

r = await web(papaCookie, "/");
check(r.body.includes("Registrar gasto, ingreso o movimiento") && r.body.includes("/cuentas/") && r.body.includes("Editar"), "panel: resumen editable (registrar, ajustar, editar)");
const efectivoCasa = r.body.match(/action="\/cuentas\/(\d+)\/ajustar"/)?.[1];
r = await web(papaCookie, `/cuentas/${efectivoCasa}/ajustar`, { real: "1.000.000" });
check(r.status === 302 && decodeURIComponent(r.location).includes("ajustada"), "panel: ajustar saldo de una cuenta");
r = await web(papaCookie, `/deudas/${motoId}/mover`, { action: "abono", amount: "1000", account_id: andresMoney, occurred_on: "2026-12-17" });
check(decodeURIComponent(r.location ?? "").includes("⚠️"), "panel: Papá no puede tocar las deudas personales de Andrés");

// Seguridad
const head = await fetch(`${BASE}/`, { headers: { cookie: papaCookie } });
check(
  (head.headers.get("content-security-policy") ?? "").includes("default-src 'none'") &&
    head.headers.get("x-frame-options") !== null &&
    head.headers.get("cache-control") === "no-store" &&
    head.headers.get("referrer-policy") === "no-referrer",
  "seguridad: cabeceras (CSP, sin iframes, sin caché, sin referrer)",
);
r = await fetch(`${BASE}/login?t=<script>`, { redirect: "manual" });
check(r.status === 401, "seguridad: enlace de acceso inválido rechazado");
r = await fetch(`${BASE}/admin/hogares`, { method: "POST", headers: { cookie: andresCookie, "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" }, body: "name=X", redirect: "manual" });
check(r.status === 403, "panel: bloquea formularios desde otros sitios (CSRF)");
r = await fetch(`${BASE}/telegram`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "mal" }, body: "{}" });
check(r.status === 403, "webhook: rechaza peticiones sin el secreto");

console.log(`\n${failures === 0 ? "🎉 Todo pasó" : `⚠️ ${failures} verificaciones fallaron`}`);
console.log('Para ver el panel con estos datos: npm run sim:login   (o "npm run sim:login -- papa")');
process.exit(failures ? 1 : 0);
