// Enlace de acceso al panel en modo simulación o demo (no hay Telegram para pedir /panel).
// Uso: npm run sim:login            -> entra como el administrador
//      npm run sim:login -- papa    -> entra como Papá   (también: mama)
import { outbox, panelLink, SIM_BASE } from "./lib/sim-client.mjs";

const USERS = { admin: 111, papa: 222, mama: 333 };
const who = (process.argv[2] ?? "admin").toLowerCase();
const tgId = USERS[who];
if (!tgId) {
  console.error(`Usuario desconocido "${who}". Opciones: ${Object.keys(USERS).join(", ")}`);
  process.exit(1);
}
try {
  await outbox(); // vaciar mensajes anteriores
} catch {
  console.error(`❌ No responde ${SIM_BASE}. Ejecuta primero "npm run dev:sim" (o "npm run demo") en otra terminal.`);
  process.exit(1);
}
const url = await panelLink({ id: tgId, first_name: who });
if (!url) {
  console.error('❌ Esa persona no existe todavía. Ejecuta primero "npm run simulate" o "npm run demo".');
  process.exit(1);
}
console.log(`\n🔐 Abre este enlace en el navegador (sirve una vez, 15 minutos):\n\n   ${url}\n`);
