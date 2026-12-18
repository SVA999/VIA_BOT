// Modo demo (POR-3): levanta VIA con una familia FICTICIA y 3 meses de datos, sin claves ni Telegram.
// Uso: npm run demo   → abre el enlace que imprime. Detén con Ctrl+C.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { button, login, panelLink, say, SIM_BASE, SIM_SETUP, tap, web } from "./lib/sim-client.mjs";

const ADMIN = { id: 111, first_name: "Andrés" };
const PAPA = { id: 222, first_name: "Papá" };
const MAMA = { id: 333, first_name: "Mamá" };
// Wrangler se ejecuta directo con Node (sin shell: sin problemas de escape ni procesos huérfanos en Windows)
const WRANGLER = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const wrangler = (args, opts) => spawn(process.execPath, [WRANGLER, ...args], opts);

console.log("1/4 Preparando la base de datos de la demo…");
spawnSync(process.execPath, [WRANGLER, "d1", "migrations", "apply", "via", "--local", "--env", "sim", "--persist-to", ".wrangler/sim"], { stdio: "ignore" });

console.log("2/4 Iniciando el servidor local…");
const server = wrangler(["dev", "--env", "sim", "--ip", "127.0.0.1", "--port", "8788", "--persist-to", ".wrangler/sim"], { stdio: "ignore" });
const stop = (code = 0) => {
  server.kill();
  process.exit(code);
};
process.on("SIGINT", () => stop(0));
process.on("unhandledRejection", (err) => {
  console.error("❌ La demo falló:", err);
  stop(1);
});
process.on("uncaughtException", (err) => {
  console.error("❌ La demo falló:", err);
  stop(1);
});
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(`${SIM_BASE}/health`)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 1000));
}

console.log("3/4 Cargando una familia ficticia (3 meses de datos)…");
await fetch(`${SIM_BASE}/__dev/reset`, { method: "POST" });
await say(ADMIN, `/start ${SIM_SETUP}`);
const cookie = await login(ADMIN);
await web(cookie, "/admin/hogares", { name: "Casa" });
const casaBook = (await web(cookie, "/admin/hogares")).body.match(/href="\/admin\/libros\/(\d+)">Cuentas/)?.[1];
await web(cookie, `/admin/libros/${casaBook}/cuentas`, { name: "Nequi", kind: "wallet", currency: "COP", opening_balance: "350.000", aliases: "nequi" });
const personalBook = (await web(cookie, "/admin/cuentas")).body.match(/\/admin\/libros\/(\d+)"(?:(?!\/admin\/libros\/)[\s\S])*?<span>Personal de Andrés<\/span>/)?.[1];
await web(cookie, `/admin/libros/${personalBook}/cuentas`, { name: "Banco", kind: "bank", currency: "COP", opening_balance: "1.200.000", aliases: "banco,debito" });
for (const who of ["Papá", "Mamá"]) {
  const out = await say(ADMIN, `/invitar ${who} casa`);
  const code = out.find((m) => m.text)?.text.match(/start=(\w+)/)[1];
  await say(who === "Papá" ? PAPA : MAMA, `/start ${code}`);
}

// Saldo inicial del efectivo de la casa (cuenta sin movimientos → saldo inicial, LIB-6)
await say(PAPA, "/saldo efectivo 1500000");

// Movimientos de los últimos 3 meses (fechas dd/mm que entiende el bot)
const today = new Date();
const dayStr = (d) => `${d.getDate()}/${d.getMonth() + 1}`;
const casa = [
  ["mercado", 85000, PAPA, "efectivo"], ["luz", 92000, PAPA, "nequi"], ["agua", 48000, PAPA, "nequi"], ["internet", 75000, PAPA, "nequi"],
  ["droguería", 32000, MAMA, "efectivo"], ["pan", 9000, MAMA, "efectivo"], ["almuerzo", 18000, PAPA, "efectivo"], ["bus", 6000, MAMA, "efectivo"],
  ["arriendo", 650000, PAPA, "nequi"], ["mercado d1", 64000, MAMA, "nequi"], ["gasolina", 40000, PAPA, "efectivo"], ["aseo", 23000, MAMA, "efectivo"],
];
for (let m = 2; m >= 0; m--) {
  const first = new Date(today.getFullYear(), today.getMonth() - m, 1);
  // El "+" de ingreso va primero; la fecha puede ir al final
  await say(PAPA, `+1750000 salario nequi ${dayStr(new Date(first.getFullYear(), first.getMonth(), 2))}`);
  await say(MAMA, `+650000 ventas efectivo ${dayStr(new Date(first.getFullYear(), first.getMonth(), 5))}`);
  for (const [i, [what, amount, who, acc]] of casa.entries()) {
    const day = new Date(first.getFullYear(), first.getMonth(), 3 + i * 2);
    if (day > today) continue;
    const jitter = Math.round(amount * (0.85 + ((i * 7 + m * 3) % 6) / 20));
    await say(who, `${dayStr(day)} ${jitter} ${what} ${acc}`);
  }
}

// Deudas y préstamos (personal del admin)
await say(ADMIN, "/deuda Moto 6000000 debo 4500000 cuota 250000");
await say(ADMIN, "abono moto 250000 banco");
await say(ADMIN, "/deuda Celular 1200000 debo 900000 cuota 100000");
let out = await say(ADMIN, "presté 150000 a Pedro banco");
await tap(ADMIN, button(out, "Guardar").callback_data);
await say(ADMIN, "Pedro me pagó 50000 banco");
out = await say(ADMIN, "presté 80000 a Laura efectivo");
await tap(ADMIN, button(out, "Guardar").callback_data);
await say(ADMIN, "35000 almuerzo banco");
await say(ADMIN, "+2500000 salario banco");

const link = (await panelLink(ADMIN)).replace(/^https?:\/\/[^/]+/, SIM_BASE);
console.log("4/4 ¡Listo!\n");
console.log(`   Abre este enlace en el navegador (sirve una vez, 15 minutos):\n\n   ${link}\n`);
console.log("   Para entrar como otra persona: npm run sim:login -- papa");
console.log("   Detén la demo con Ctrl+C.");
