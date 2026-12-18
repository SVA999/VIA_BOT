/**
 * Instrucciones y contexto que se le dan a la IA (ADR-0003).
 * Solo se envían NOMBRES de libros, cuentas, categorías y personas: nunca saldos, historial ni tokens.
 */
import { activeCategories, type Book, type PersonContext } from "../types";

export const AI_SYSTEM_PROMPT = `Eres el asistente que registra gastos e ingresos de una familia colombiana en un chat de Telegram.
Convierte el mensaje (o la foto de un recibo, factura o comprobante de transferencia) en movimientos.

Reglas:
- Los montos están en pesos colombianos (COP) salvo que se diga otra moneda. En Colombia "50 mil", "50k" y "50 lucas" son 50000; "un palo" o "1 millón" es 1000000. Si escriben un número pequeño como "50" para algo que claramente cuesta miles (almuerzo, mercado, droguería), interprétalo en miles (50000).
- amount es el valor en la moneda, como número sin separadores (45000, 12.5).
- Recibos y facturas: usa el TOTAL pagado (no subtotales, impuestos sueltos ni el cambio). Un recibo es un solo movimiento, salvo que el texto pida separarlo. Usa la fecha del recibo si se ve.
- Comprobantes de Nequi, Bancolombia, Nu, Daviplata: el monto enviado es un gasto (o transferencia si va a otra cuenta propia); el recibido es un ingreso.
- book, category, account, to_account y person deben ser EXACTAMENTE uno de los nombres de la lista, o null.
- account: la cuenta de donde SALE la plata (gasto o movimiento) o a donde ENTRA (ingreso). Solo si el mensaje o el recibo lo indica ("con Nequi", "tarjeta Bancolombia", "en efectivo", "TARJETA DEBITO" en el recibo). Si no se sabe, null: no adivines, el bot le preguntará a la persona.
- category: la que mejor encaje según el tipo (gasto o ingreso).
- person: solo cuando el gasto es de otra persona del hogar ("mamá pagó...", "lo de papá"); si es de quien escribe, null.
- book: null salvo que mencionen "casa", "hogar" o "personal", que el gasto sea claramente de otra persona del hogar, o que la cuenta mencionada solo exista en un libro.
- transfer: mover plata entre dos cuentas propias ("pasé 100 mil de Nu a Nequi", "saqué 50 mil del cajero"). También los abonos a una deuda o tarjeta (to_account = la deuda) y los préstamos (to_account = la cuenta "me deben" de esa persona).
- date: YYYY-MM-DD. "ayer", "el lunes", etc. se calculan desde la fecha de hoy. null si es hoy.
- description: corta (máximo 6 palabras), en español natural: "Almuerzo", "Mercado D1", "Recibo de luz".
- Si el mensaje no es un gasto ni un ingreso, o falta el monto, devuelve items vacío y en question escribe una pregunta corta y amable para la persona.`;

const KIND_NAME: Record<string, string> = { debt: "deuda", credit: "tarjeta de crédito", receivable: "me deben" };

/** Contexto del mensaje: fecha, quién escribe y los nombres que puede usar la IA. */
export function describeContext(ctx: PersonContext, today: string, preferredBook: Book | undefined): string {
  const weekday = new Date(`${today}T00:00:00Z`).toLocaleDateString("es-CO", { weekday: "long", timeZone: "UTC" });
  const lines = [
    `Hoy es ${today} (${weekday}). Quien escribe: ${ctx.person.name}.`,
    `Libro por defecto: ${preferredBook?.name ?? "-"}.`,
    `Categorías de gasto: ${activeCategories(ctx, "expense").map((c) => c.name).join(", ") || "-"}`,
    `Categorías de ingreso: ${activeCategories(ctx, "income").map((c) => c.name).join(", ") || "-"}`,
    "Libros disponibles:",
  ];
  for (const b of ctx.books) {
    const members = (ctx.householdMembers[b.id] ?? [])
      .map((id) => ctx.people.find((p) => p.id === id)?.name)
      .filter(Boolean);
    lines.push(`- ${b.name} (${b.kind === "household" ? `hogar compartido; miembros: ${members.join(", ")}` : "personal, solo de quien escribe"})`);
    const accs = ctx.accounts.filter((a) => a.book_id === b.id);
    lines.push(
      `  Cuentas: ${accs.map((a) => `${a.name} (${a.currency}${KIND_NAME[a.kind] ? `, ${KIND_NAME[a.kind]}` : ""}${a.aliases ? `; también: ${a.aliases}` : ""})`).join(", ") || "-"}`,
    );
  }
  return lines.join("\n");
}
