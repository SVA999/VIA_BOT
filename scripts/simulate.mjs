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
r = await web(andresCookie, "/admin/hogares");
const casaAdminBook = r.body.match(/href="\/admin\/libros\/(\d+)">Cuentas/)?.[1];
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
show("Toca 💳 Efectivo (está en $0)", out);
check(texts(out)[0].includes("Saldo insuficiente") && texts(out)[0].includes("Efectivo quedaría en") && Boolean(button(out, "Guardar igual")),
  "saldo insuficiente: avisa y no guarda solo [LIB-7]");
out = await tap("papa", button(out, "Guardar igual").callback_data);
show("Toca ✅ Guardar igual", out);
check(texts(out)[0].includes("Efectivo") && texts(out)[0].includes("Guardado"), "«Guardar igual» lo guarda [LIB-7]");
const mercadoUndo = button(out, "Deshacer").callback_data;

// Saldos con los que arranca la Casa: Nequi no tiene movimientos → es su saldo inicial, no un ingreso
out = await say("papa", "/saldo nequi 3000000");
show("/saldo nequi 3000000 (cuenta sin movimientos)", out);
check(texts(out)[0].includes("Saldo inicial de Nequi") && !out.some((m) => buttons(m).length), "ajustar una cuenta sin movimientos fija su saldo inicial [LIB-6]");
out = await say("papa", "/saldo efectivo 500000");
check(texts(out)[0].includes("Ajusté"), "ajustar una cuenta con movimientos crea un ajuste [LIB-4]");

out = await say("papa", "38500 gasolina nequi");
show("Papá: 38500 gasolina nequi", out);
check(texts(out)[0].includes("Vehículo") && texts(out)[0].includes("Nequi") && texts(out)[0].includes("Guardado"), "con la cuenta en el mensaje se guarda directo [CHAT-1]");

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

out = await say("papa", "30000 tamales tía efectivo");
show("Papá: 30000 tamales tía efectivo (categoría desconocida, sin IA)", out);
check(texts(out)[0].includes("¿Qué categoría es?"), "pregunta la categoría");
const quickCats = out.flatMap(buttons).filter((b) => b.callback_data?.includes(":qc:"));
const catIndex = (name) => quickCats.findIndex((b) => b.text.includes(name));
// Mercado ya se usó en la casa; Antojos no (y alfabéticamente iría antes): el uso manda
check(quickCats.length === 8 && catIndex("Mercado") >= 0 && catIndex("Mercado") < catIndex("Antojos") && Boolean(button(out, "Ver todas")),
  "máximo 8 categorías, las más usadas primero, y «Ver todas» [CAT-3]");
out = await tap("papa", button(out, "Ver todas").callback_data);
out = await tap("papa", button(out, "Otros").callback_data);
show("Ver todas → 📦 Otros", out);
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

await say("andres", "/saldo efectivo 1000000"); // saldo inicial de su efectivo personal [LIB-6]
out = await say("andres", "12mil almuerzo");
show("Andrés (solo personal): 12mil almuerzo", out);
check(texts(out)[0].includes("Personal Andrés") && texts(out)[0].includes("Guardado"), "lo de Andrés queda en su libro personal");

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
check(texts(out)[0].includes("Moto") && !texts(out)[0].includes("Pedro") && Boolean(button(out, "Abonar cuota")), "/deudas solo muestra deudas, con botón de cuota [DEU-5]");
out = await say("andres", "/prestamos");
show("/prestamos", out);
check(texts(out)[0].includes("Pedro") && texts(out)[0].includes("$60.000") && !texts(out)[0].includes("Moto"), "/prestamos muestra lo que te deben [PRE-4]");
out = await say("andres", "/anio");
show("/anio", out);
check(texts(out)[0].includes("2026") && Boolean(button(out, "Ver reporte completo")), "/anio con enlace al reporte completo [REP-9]");
out = await say("papa", "/ultimos");
check(Boolean(button(out, "Ver más")), "/ultimos paginado con «Ver más» [PAG-1]");
out = await tap("papa", button(out, "Ver más").callback_data);
check(texts(out)[0].includes("página 2"), "«Ver más» muestra la página 2");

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


/* ═══════════════ Panel web (spec 005, 007, 008, 009, 003/004, 006) ═══════════════ */
const pick = (body, re) => body.match(re)?.[1];
const papaCookie = await login("papa");

// Estáticos y estructura
r = await fetch(`${BASE}/app.css`);
check(r.status === 200 && (r.headers.get("content-type") ?? "").includes("css"), "estáticos: app.css se sirve como archivo [UI-24]");
r = await fetch(`${BASE}/icons.svg`);
check(r.status === 200 && (await r.text()).includes('<symbol id="menu"'), "estáticos: sprite de íconos Lucide [UI-17]");

r = await web(papaCookie, "/");
check(r.status === 200 && r.body.includes("En qué se fue la plata") && r.body.includes("Mercado"), "panel: resumen de Papá");
check(!r.body.includes("Personal Andrés"), "panel: Papá no ve el libro personal de Andrés [LIB-1]");
check(r.body.includes('href="#nav"') && r.body.includes('aria-controls="nav"') && r.body.includes("Abrir menú"), "panel: menú hamburguesa accesible y sin JS [UI-1, UI-3]");
check(r.body.includes('class="fab"') && r.body.includes('id="register-sheet"'), "panel: botón flotante Registrar con hoja [UI-4, UI-5]");
check(r.body.includes("Saltar al contenido") && r.body.includes('lang="es"'), "panel: enlace para saltar al contenido [UI-18]");
check(!/style="/.test(r.body) && !/<script>[^<]/.test(r.body) && !/\son(click|submit)=/.test(r.body), "panel: sin estilos ni scripts en línea [UI-25]");
check(!/[\u{1F300}-\u{1FAFF}]/u.test(r.body.replace(/<option[^>]*>[^<]*<\/option>/g, "").replace(/class="emoji"[^>]*>[^<]*/g, "").replace(/class="tx-icon"><span aria-hidden="true">[^<]*/g, "")),
  "panel: sin emojis fuera de las categorías [UI-17]");
check(r.body.includes('<progress class="bar'), "panel: barras con <progress> accesible [UI-21]");

// Registrar (UI-6) con validación por campo (UI-20)
r = await web(papaCookie, "/registrar");
check(r.body.includes('name="type" value="transfer"') && r.body.includes('data-show="transfer"') && r.body.includes("data-to"), "registrar: selector de tipo y campos por tipo [UI-6]");
const catServicios = pick(r.body, /<option value="(\d+)">💡 Servicios/);
const casaEfectivo = pick(r.body, /<optgroup label="Casa"><option value="(\d+)"/);
const mamaId = pick(r.body, /<option value="(\d+)">Mamá<\/option>/);
r = await web(papaCookie, "/movimientos", { type: "expense", amount: "65.000", description: "Gas", category_expense: catServicios, account_id: casaEfectivo, person_id: mamaId, occurred_on: "2026-12-17" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Guardado"), "registrar: guarda un gasto desde el panel");
r = await web(papaCookie, "/movimientos", { type: "expense", amount: "65.000", category_expense: "", account_id: casaEfectivo, occurred_on: "2026-12-17" });
check(r.status === 422 && r.body.includes("Elige una categoría") && r.body.includes('aria-invalid="true"'), "registrar: error junto al campo [UI-20]");
const huge = { type: "expense", amount: "90.000.000", description: "Prueba saldo", category_expense: catServicios, account_id: casaEfectivo, occurred_on: "2026-12-17" };
r = await web(papaCookie, "/movimientos", huge);
check(r.status === 409 && r.body.includes("Saldo insuficiente") && r.body.includes("Guardar igual") && r.body.includes('name="force"'),
  "panel: avisa saldo insuficiente sin guardar [LIB-7]");
r = await web(papaCookie, "/movimientos", { ...huge, force: "1" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Guardado"), "panel: «Guardar igual» lo guarda [LIB-7]");
r = await web(papaCookie, "/movimientos", { type: "transfer", amount: "10.000", from_account_id: casaEfectivo, to_account_id: casaEfectivo, occurred_on: "2026-12-17" });
check(r.status === 422 && r.body.includes("La cuenta de destino debe ser distinta"), "registrar: «Hacia» no puede ser la misma cuenta [UI-6]");

// Movimientos (spec 007)
const casaId = pick((await web(andresCookie, "/admin/cuentas")).body, /\/admin\/libros\/(\d+)"(?:(?!\/admin\/libros\/)[\s\S])*?<span>Casa<\/span>/);
r = await web(papaCookie, `/movimientos?libro=${casaId}&anio=2026&mes=12`);
check(r.status === 200 && r.body.includes("droguería") && r.body.includes('aria-current="page">Dic'), "movimientos: pestañas de mes con el actual elegido [MOV-1]");
check(r.body.includes("tab--empty") && r.body.includes(">Año</a>"), "movimientos: meses sin datos atenuados y «Año completo» [MOV-1]");
r = await web(papaCookie, `/movimientos?libro=${casaId}&anio=2026&mes=todo&q=droguer`);
check(r.body.includes("droguería") && r.body.includes("Movimientos</span><strong>1</strong>") && r.body.includes('class="badge">1'), "movimientos: filtro por texto con contador [MOV-3]");
r = await web(papaCookie, `/movimientos?libro=${casaId}&anio=2026&mes=todo&tipo=income`);
check(r.body.includes("Salario") && !r.body.includes("droguería"), "movimientos: filtro por tipo [MOV-3]");
r = await web(papaCookie, `/movimientos?libro=${casaId}&anio=2026&mes=todo&min=60.000&orden=monto`);
check(r.status === 200 && r.body.includes("Gas") && !r.body.includes("droguería"), "movimientos: filtro por monto mínimo y orden [MOV-3, MOV-4]");
r = await web(papaCookie, `/movimientos?libro=${casaId}&cat=999999`);
check(decodeURIComponent(r.body).includes("Se ignoró un filtro no válido"), "movimientos: filtro inválido se ignora y se avisa [MOV-9]");
r = await web(papaCookie, `/movimientos?libro=${casaId}&anio=2026&mes=todo&pagina=999`);
check(r.status === 200 && r.body.includes("Página 1 de 1") === false, "movimientos: página fuera de rango se corrige [PAG-3]");
r = await web(papaCookie, `/export.csv?libro=${casaId}&anio=2026&mes=todo`);
check(r.body.includes('"Fecha";"Tipo"') && r.body.includes('"Mercado"') && r.body.includes('"Gas"'), "movimientos: exportar CSV de todo el resultado [MOV-8]");

// Editar y borrar con confirmación (UI-12)
const txId = pick((await web(papaCookie, `/movimientos?libro=${casaId}&anio=2026&mes=todo&q=Gas`)).body, /href="\/movimientos\/(\d+)"/);
r = await web(papaCookie, `/movimientos/${txId}`);
check(r.status === 200 && r.body.includes("Editar movimiento") && r.body.includes("data-confirm"), "editar: formulario con borrar confirmado");
r = await web(papaCookie, `/movimientos/${txId}/borrar`, { confirmed: "" });
check(r.status === 200 && r.body.includes("¿Borrar este movimiento?"), "borrar: sin JS pide confirmación en otra página [UI-12]");
r = await web(papaCookie, `/movimientos/${txId}/borrar`, { confirmed: "1" });
check(r.status === 302 && decodeURIComponent(r.location).includes("borrado"), "borrar: con confirmación se borra");

// Reportes (spec 008)
r = await web(papaCookie, `/reportes?libro=${casaId}&anio=2026`);
check(r.status === 200 && r.body.includes("Mes a mes") && r.body.includes("Ingresos y gastos por mes") && r.body.includes("Categorías mes a mes"), "reportes: año mes a mes, gráfico y matriz [REP-2, REP-3, REP-5]");
check(r.body.includes("Por cuenta") && r.body.includes("Por persona") && r.body.includes("Mes anterior"), "reportes: por cuenta, por persona y comparación [REP-6, REP-7]");
r = await web(papaCookie, `/reportes.csv?libro=${casaId}&anio=2026`);
check(r.body.includes('"Mes";"Ingresos"') && r.body.includes('"diciembre"'), "reportes: exportar CSV del año [REP-8]");

// Deudas y préstamos separados (specs 003/004)
r = await web(andresCookie, "/deudas");
check(r.status === 200 && r.body.includes("Moto") && r.body.includes("29% pagado") && !/<h2 id="debt-\d+">Pedro</.test(r.body), "deudas: página propia con avance, sin préstamos [DEU-1, DEU-2]");
const motoId = pick(r.body, /action="\/deudas\/(\d+)\/mover"/);
const andresMoney = pick(r.body, /name="account_id" required=""><option value="">Elige la cuenta<\/option><option value="(\d+)">Efectivo/);
r = await web(andresCookie, `/deudas/${motoId}/mover`, { action: "abono", amount: "250.000", account_id: andresMoney, occurred_on: "2026-12-17" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Abono Moto"), "deudas: abonar desde el panel [DEU-3]");
r = await web(andresCookie, "/deudas");
check(r.body.includes("$4.000.000"), "deudas: baja con el abono ($4.000.000)");
r = await web(andresCookie, "/prestamos");
check(r.status === 200 && r.body.includes("Pedro") && r.body.includes("$60.000") && !/<h2 id="debt-\d+">Moto</.test(r.body), "préstamos: página propia [PRE-1, PRE-2]");
const andresBook = pick((await web(andresCookie, "/admin/cuentas")).body, /\/admin\/libros\/(\d+)"(?:(?!\/admin\/libros\/)[\s\S])*?<span>Personal de Andrés<\/span>/);
r = await web(andresCookie, "/deudas/nueva", { book_id: andresBook, name: "Celular", counterparty: "Operador", kind: "debt", principal: "1.200.000", pending: "", installment: "100.000" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Celular"), "deudas: registrar una nueva");
r = await web(andresCookie, "/deudas/nueva", { book_id: andresBook, name: "Mal", principal: "100", pending: "500" });
check(decodeURIComponent(r.location).includes("err="), "deudas: rechaza lo que debes mayor al original");
r = await web(andresCookie, "/prestamos/nuevo", { counterparty: "Laura", amount: "170.000", account_id: andresMoney, occurred_on: "2026-12-17" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Laura"), "préstamos: registrar uno dado");
r = await web(andresCookie, "/prestamos/nuevo", { counterparty: "Laura", amount: "170.000", account_id: andresMoney, occurred_on: "2099-01-01" });
check(decodeURIComponent(r.location).includes("err="), "préstamos: rechaza fechas futuras");
r = await web(papaCookie, `/deudas/${motoId}/mover`, { action: "abono", amount: "1000", account_id: andresMoney, occurred_on: "2026-12-17" });
check(decodeURIComponent(r.location ?? "").includes("err="), "deudas: Papá no puede tocar las de Andrés [DEU-6]");

// Ajustar saldo (LIB-4)
r = await web(papaCookie, `/cuentas/${casaEfectivo}/ajustar`, { real: "1.000.000" });
check(r.status === 302 && decodeURIComponent(r.location).includes("ajustada"), "saldos: ajustar al valor real [LIB-4]");

// Administrar
r = await web(papaCookie, "/admin");
check(r.status === 403, "administrar: Papá no entra");
r = await web(andresCookie, "/admin");
check(r.status === 200 && r.body.includes("Personas") && r.body.includes("Uso de IA"), "administrar: personas y uso de IA");
r = await web(andresCookie, `/admin/libros/${andresBook}/cuentas`, { name: "Nu", kind: "bank", currency: "COP", opening_balance: "250.000", aliases: "nu,nubank" });
check(r.status === 302, "administrar: agregar cuenta con saldo inicial");
r = await web(andresCookie, "/admin/categorias");
check(r.status === 200 && r.body.includes("Mercado") && !r.body.includes("Orden"), "categorías: globales y sin campo «Orden» [CAT-2]");
r = await web(andresCookie, "/admin/categorias", { name: "Plaza", kind: "expense", emoji: "", aliases: "mercado" });
check(decodeURIComponent(r.location).includes("ya activa la categoría"), "categorías: palabra clave repetida se rechaza [CAT-4]");
const plantas = { name: "Plantas de prueba", kind: "expense", emoji: "🌱", aliases: "vivero" };
r = await web(andresCookie, "/admin/categorias", plantas);
check(decodeURIComponent(r.location).includes("guardada"), "categorías: crear una nueva [CAT-1]");
// Archivarla: deja de aparecer al registrar (y el reinicio de pruebas la borra)
let plantasId;
for (let page = 1; page <= 3 && !plantasId; page++) {
  const list = (await web(andresCookie, `/admin/categorias?pagina=${page}`)).body;
  plantasId = list.match(/action="\/admin\/categorias\/(\d+)"(?:(?!action=)[\s\S])*?value="Plantas de prueba"/)?.[1];
}
r = await web(andresCookie, `/admin/categorias/${plantasId}`, plantas); // sin "active" = archivar
r = await web(andresCookie, "/registrar");
check(plantasId && !r.body.includes("Plantas de prueba"), "categorías: archivada no aparece al registrar [CAT-1]");

// Pagos fijos (spec 012): se crean en el panel, el cron los registra o recuerda, y avisa a toda la casa
r = await web(papaCookie, "/fijos");
check(r.status === 200 && r.body.includes("Ingresos fijos") && r.body.includes("Suscripciones") && r.body.includes("Pagos y cuotas") && r.body.includes('href="/fijos"'),
  "pagos fijos: página con tres grupos en el menú [PROG-8]");
const fijoNequi = pick(r.body, /<option value="(\d+)">Nequi \(Casa\)/);
const catBonos = pick(r.body, /<option value="(\d+)">🎟️ Bonos/);
const catServ = pick(r.body, /<option value="(\d+)">💡 Servicios/);
check(Boolean(catBonos), "categorías: Bonos existe para ingresos [CAT-7]");
const localToday = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
const nextFirst = new Date(Date.UTC(Number(localToday.slice(0, 4)), Number(localToday.slice(5, 7)), 1)).toISOString().slice(0, 10);
const fijo = { frequency: "monthly", day: "1", month: "1", starts_on: localToday, ends_on: "" };
r = await web(papaCookie, "/fijos", { ...fijo, type: "income", name: "Bono mercado", amount: "450.000", account_id: fijoNequi, category_income: catBonos, mode: "auto" });
check(r.status === 302 && decodeURIComponent(r.location).includes("Pago fijo creado"), "pagos fijos: crear el bono como ingreso automático");
r = await web(papaCookie, "/fijos", { ...fijo, type: "expense", name: "Servicios del mes", amount: "380.000", account_id: fijoNequi, category_expense: catServ, mode: "remind" });
check(r.status === 302, "pagos fijos: crear uno que pregunta el monto");
r = await web(andresCookie, "/fijos", { ...fijo, type: "expense", name: "Intruso", amount: "1.000", account_id: fijoNequi, category_expense: catServ, mode: "auto" });
check(decodeURIComponent(r.location ?? "").includes("err="), "pagos fijos: Andrés no puede usar una cuenta de la Casa [PROG-7]");
r = await web(papaCookie, "/fijos");
check(r.body.includes("$380.000") && r.body.includes("$450.000") && r.body.includes("te pregunta"), "pagos fijos: totales al mes y modo [PROG-8]");

await outbox();
const runAt = `${nextFirst}T13:00:00Z`; // 8:00 en Colombia
r = await fetch(`${BASE}/__dev/schedules?at=${runAt}`, { method: "POST" }).then((x) => x.json());
out = await outbox();
show(`Cron de programados (${nextFirst} 8:00)`, out);
const toChat = (id) => out.filter((m) => m.chat_id === id);
check(r.sent === 4 && toChat(USERS.papa.id).length === 2 && toChat(USERS.mama.id).length === 2, "programados: los avisos llegan a Papá y a Mamá (toda la casa)");
check(texts(out).some((t) => t.includes("Entró Bono mercado") && t.includes("+$450.000")) && Boolean(button(out, "Deshacer")), "programados: el automático se registra y avisa con Deshacer [PROG-9]");
const remind = button(toChat(USERS.mama.id), "Ya lo pagué");
check(texts(out).some((t) => t.includes("Hoy toca Servicios del mes")) && Boolean(remind), "programados: el de recordar pregunta con botones [PROG-4]");
r = await fetch(`${BASE}/__dev/schedules?at=${runAt}`, { method: "POST" }).then((x) => x.json());
check(r.sent === 0, "programados: correr el cron otra vez no duplica nada [PROG-1]");
await outbox();
out = await say("mama", "/fijos");
check(texts(out)[0].includes("Pagos fijos") && texts(out)[0].includes("Gastos fijos al mes"), "chat: /fijos lista los próximos y el total [PROG-8]");
out = await tap("mama", remind.callback_data, 77);
show("Mamá toca ✅ Ya lo pagué", out);
check(texts(out).some((t) => t.includes("Mamá registró $380.000")), "programados: Mamá lo resuelve y queda registrado [PROG-4]");
out = await tap("papa", remind.callback_data, 78);
check(texts(out).some((t) => t.includes("ya lo resolvió Mamá")), "programados: Papá ve que ya lo resolvió Mamá (no se registra dos veces)");
r = await web(papaCookie, `/movimientos?libro=${casaId}&anio=${nextFirst.slice(0, 4)}&mes=${Number(nextFirst.slice(5, 7))}&origen=programado`);
check(r.body.includes("Bono mercado") && r.body.includes("Servicios del mes") && r.body.includes("Pago fijo"), "movimientos: filtro «Solo pagos fijos» [PROG-10]");
r = await web(papaCookie, `/?libro=${casaId}`);
check(r.body.includes("Tienen en total"), "resumen: «Tienen en total» junto a Quedan [UI-27]");
const bonoSchedule = pick((await web(papaCookie, "/fijos")).body, /action="\/fijos\/(\d+)\/pausar"/);
r = await web(andresCookie, `/fijos/${bonoSchedule}/pausar`, {});
check(r.status === 302 && !decodeURIComponent(r.location ?? "").includes("pausado"), "pagos fijos: Andrés no puede pausar los de la Casa [PROG-7]");
r = await web(papaCookie, `/fijos/${bonoSchedule}/pausar`, {});
check(decodeURIComponent(r.location ?? "").includes("pausado"), "pagos fijos: Papá lo pausa [PROG-6]");

// Seguridad
const head =await fetch(`${BASE}/`, { headers: { cookie: papaCookie } });
const csp = head.headers.get("content-security-policy") ?? "";
check(csp.includes("default-src 'none'") && csp.includes("script-src 'self'") && !csp.includes("unsafe-inline"), "seguridad: CSP estricta sin unsafe-inline [UI-25]");
check(head.headers.get("x-frame-options") !== null && head.headers.get("cache-control") === "no-store" && head.headers.get("referrer-policy") === "no-referrer",
  "seguridad: sin iframes, sin caché, sin referrer");
r = await fetch(`${BASE}/login?t=<script>`, { redirect: "manual" });
check(r.status === 401, "seguridad: enlace de acceso inválido rechazado");
{
  const o = await say("papa", "/panel");
  const url = plain(o[0]?.text).match(/https?:\/\/\S+/)?.[0].replace(/^https?:\/\/[^/]+/, BASE);
  const res = await fetch(`${url}&ir=${encodeURIComponent("//evil.example/x")}`, { redirect: "manual" });
  check(res.status === 302 && res.headers.get("location") === "/", "seguridad: no redirige a otros sitios tras entrar");
}
r = await fetch(`${BASE}/admin/hogares`, { method: "POST", headers: { cookie: andresCookie, "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" }, body: "name=X", redirect: "manual" });
check(r.status === 403, "seguridad: bloquea formularios desde otros sitios (CSRF)");
r = await fetch(`${BASE}/telegram`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "mal" }, body: "{}" });
check(r.status === 403, "seguridad: webhook rechaza peticiones sin el secreto");

console.log(`\n${failures === 0 ? "🎉 Todo pasó" : `⚠️ ${failures} verificaciones fallaron`}`);
console.log('Para ver el panel con estos datos: npm run sim:login   (o "npm run sim:login -- papa")');
process.exit(failures ? 1 : 0);
