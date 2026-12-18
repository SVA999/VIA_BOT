import { describe, expect, it } from "vitest";
import { quickParse } from "../../src/domain/parsing/quick";
import { formatMoney, parseAmountToken, parseLocaleNumber } from "../../src/domain/money";
import { monthRange, parseDateWords, weekRange } from "../../src/domain/dates";
import type { Account, Book, Category, Person, PersonContext } from "../../src/domain/types";

const TODAY = "2026-12-17"; // jueves

function person(id: number, name: string, aliases = "", defaultBook = 1): Person {
  return {
    id, name, aliases, telegram_id: id * 100, telegram_chat_id: id * 100, is_admin: 0, active: 1,
    default_book_id: defaultBook, reminder_enabled: 1, reminder_hour: 20, weekly_summary: 1, created_at: "",
  };
}
const book = (id: number, name: string, kind: "personal" | "household", owner?: number, household?: number): Book => ({
  id, name, kind, owner_person_id: owner ?? null, household_id: household ?? null, currency: "COP", active: 1,
});
let accId = 0;
const acc = (bookId: number, name: string, aliases = "", isDefault = 0, currency = "COP"): Account => ({
  id: ++accId, book_id: bookId, name, kind: "bank", currency, opening_balance: 0, aliases, is_default: isDefault, active: 1, sort: 0,
  counterparty: "", principal: null, installment: null, notes: "", created_at: "",
});
let catId = 0;
// Categorías globales (ADR-0005): las mismas para todos los libros
const cat = (name: string, aliases: string, kind: "expense" | "income" = "expense"): Category => ({
  id: ++catId, name, kind, emoji: "", aliases, active: 1,
});

// Papá: libro Casa (1, por defecto) + Personal Papá (2). Mamá también está en Casa.
const papa = person(1, "Papá", "papa,pa", 1);
const mama = person(2, "Mamá", "mama,ma", 1);
const andres = person(3, "Andrés", "andres", 3);
const casa = book(1, "Casa", "household", undefined, 1);
const personalPapa = book(2, "Personal Papá", "personal", 1);
const accounts = [
  acc(1, "Efectivo", "efectivo", 1), acc(1, "Nequi", "nequi"), acc(1, "Nu", "nu"),
  acc(1, "Bancolombia", "bancolombia"), acc(1, "Tarjeta Bancolombia", "tarjeta bancolombia,tarjeta"),
  acc(2, "Efectivo", "efectivo", 1), acc(2, "Davivienda", "davivienda"),
];
const accName = (id: number | null | undefined) => accounts.find((a) => a.id === id)?.name;
const categories = [
  cat("Mercado", "mercado,d1,ara"), cat("Servicios", "luz,agua,gas,internet"), cat("Salud", "drogueria,droguería,droga"),
  cat("Comida fuera", "almuerzo,comida"), cat("Salario", "salario,sueldo", "income"), cat("Transporte", "bus,taxi"),
];
const ctxPapa: PersonContext = {
  person: papa,
  books: [casa, personalPapa],
  accounts,
  categories,
  people: [papa, mama],
  householdMembers: { 1: [1, 2] },
};

describe("montos", () => {
  it.each([
    ["45000", 45000],
    ["45.000", 45000],
    ["45,000", 45000],
    ["$45.000", 45000],
    ["45mil", 45000],
    ["45k", 45000],
    ["1.5m", 1500000],
    ["1.234.567", 1234567],
    ["12,50", 12.5],
  ])("%s -> %d", (input, expected) => {
    expect(parseAmountToken(input)?.minor).toBe(Math.round(expected * 100));
  });

  it("usa la palabra siguiente como multiplicador", () => {
    expect(parseAmountToken("45", "mil")).toEqual({ minor: 4_500_000, usedNext: true });
    expect(parseAmountToken("2", "millones")).toEqual({ minor: 200_000_000, usedNext: true });
    expect(parseAmountToken("1,5", "millones")?.minor).toBe(150_000_000);
  });

  it("no confunde palabras con montos", () => {
    expect(parseAmountToken("mercado")).toBeNull();
    expect(parseAmountToken("15/12")).toBeNull();
    expect(parseLocaleNumber("1.2.3")).toBeNull();
  });

  it("formatea en pesos colombianos", () => {
    expect(formatMoney(4_500_000)).toBe("$45.000");
    expect(formatMoney(123_456_789)).toBe("$1.234.567,89");
    expect(formatMoney(-500_000)).toBe("-$5.000");
    expect(formatMoney(1250, "USD")).toBe("US$12,50");
  });
});

describe("fechas", () => {
  it("entiende ayer, anteayer, días y dd/mm", () => {
    expect(parseDateWords(["ayer"], TODAY)?.date).toBe("2026-12-16");
    expect(parseDateWords(["antier"], TODAY)?.date).toBe("2026-12-15");
    expect(parseDateWords(["el", "lunes"], TODAY)).toEqual({ date: "2026-12-14", used: [0, 1] });
    expect(parseDateWords(["3/12"], TODAY)?.date).toBe("2026-12-03");
    expect(parseDateWords(["25/12"], TODAY)?.date).toBe("2025-12-25"); // futuro -> año pasado
  });
  it("calcula semana y mes", () => {
    expect(weekRange(TODAY)).toMatchObject({ from: "2026-12-14", to: "2026-12-20" });
    expect(monthRange(TODAY, -1)).toMatchObject({ from: "2026-11-01", to: "2026-11-30", label: "Noviembre 2026" });
  });
});

describe("lector rápido", () => {
  it("con la cuenta en el mensaje se guarda directo", () => {
    const r = quickParse("45000 mercado efectivo", ctxPapa, TODAY);
    expect(r.autoSave).toBe(true);
    expect(r.draft).toMatchObject({ type: "expense", amount: 4_500_000, bookId: 1, personId: 1, date: TODAY });
    expect(categories.find((c) => c.id === r.draft!.categoryId)?.name).toBe("Mercado");
    expect(accName(r.draft!.accountId)).toBe("Efectivo");
  });

  it("sin cuenta y con varias cuentas en el libro: no adivina, pregunta (sin IA)", () => {
    const r = quickParse("45000 mercado", ctxPapa, TODAY);
    expect(r.draft?.accountId).toBeNull();
    expect(r.accountKnown).toBe(false);
    expect(r.autoSave).toBe(false);
    expect(r.needsAi).toBe(false);
  });

  it("'tarjeta bancolombia' elige la cuenta de varias palabras, no 'Bancolombia'", () => {
    const r = quickParse("38500 gasolina tarjeta bancolombia", ctxPapa, TODAY);
    expect(accName(r.draft!.accountId)).toBe("Tarjeta Bancolombia");
    expect(r.draft?.description).toBe("gasolina");
  });

  it("'bancolombia/efectivo' es ambiguo: pregunta y no lo toma como movimiento", () => {
    const r = quickParse("38500 gasolina bancolombia/efectivo", ctxPapa, TODAY);
    expect(r.draft?.type).toBe("expense");
    expect(r.draft?.accountId).toBeNull();
    expect(r.autoSave).toBe(false);
  });

  it("reconoce cuenta, fecha y multiplicador", () => {
    const r = quickParse("ayer 80 mil luz nequi", ctxPapa, TODAY);
    expect(r.autoSave).toBe(true);
    expect(r.draft).toMatchObject({ amount: 8_000_000, date: "2026-12-16" });
    expect(accName(r.draft!.accountId)).toBe("Nequi");
    expect(categories.find((c) => c.id === r.draft!.categoryId)?.name).toBe("Servicios");
  });

  it("fecha dd/mm junto a una cuenta", () => {
    const r = quickParse("15/12 20000 mercado nu", ctxPapa, TODAY);
    expect(r.draft).toMatchObject({ date: "2026-12-15" });
    expect(accName(r.draft!.accountId)).toBe("Nu");
  });

  it("gasto de otra persona del hogar", () => {
    const r = quickParse("mamá 20000 droguería efectivo", ctxPapa, TODAY);
    expect(r.draft).toMatchObject({ personId: 2, bookId: 1, amount: 2_000_000 });
    expect(r.autoSave).toBe(true);
  });

  it("'personal' manda el gasto al libro personal (con una sola cuenta no pregunta)", () => {
    const ctx: PersonContext = { ...ctxPapa, accounts: accounts.filter((a) => a.name !== "Davivienda") };
    const r = quickParse("15000 almuerzo personal", ctx, TODAY);
    expect(r.draft).toMatchObject({ bookId: 2, personId: 1 });
    // la categoría es global: la misma "Comida fuera" que en la casa (CAT-1)
    expect(categories.find((c) => c.id === r.draft!.categoryId)?.name).toBe("Comida fuera");
    expect(r.autoSave).toBe(true);
  });

  it("una categoría archivada no se reconoce (CAT-5)", () => {
    const ctx: PersonContext = { ...ctxPapa, categories: categories.map((c) => (c.name === "Mercado" ? { ...c, active: 0 } : c)) };
    const r = quickParse("45000 mercado efectivo", ctx, TODAY);
    expect(r.draft?.categoryId).toBeNull();
    expect(r.autoSave).toBe(false);
  });

  it("la cuenta decide el libro: Davivienda solo existe en lo personal", () => {
    const r = quickParse("20000 almuerzo davivienda", ctxPapa, TODAY);
    expect(r.draft?.bookId).toBe(2);
    expect(accName(r.draft!.accountId)).toBe("Davivienda");
  });

  it("ingreso con + y la cuenta a la que entra", () => {
    const r = quickParse("+1500000 salario nequi", ctxPapa, TODAY);
    expect(r.draft).toMatchObject({ type: "income", amount: 150_000_000 });
    expect(accName(r.draft!.accountId)).toBe("Nequi");
    expect(r.autoSave).toBe(true);
  });

  it.each([
    ["2/12 +1500000 salario nequi", "income", "2026-12-02"],
    ["salario +1500000 nequi", "income", TODAY],
    ["ayer -45000 mercado efectivo", "expense", "2026-12-16"],
    ["45000 mercado efectivo + propina", "expense", TODAY],
  ])("CHAT-9: el signo vale en cualquier posición: %s", (text, type, date) => {
    const r = quickParse(text, ctxPapa, TODAY);
    expect(r.draft).toMatchObject({ type, date });
  });

  it("movimiento entre cuentas con 'de X a Y'", () => {
    const r = quickParse("100000 de nu a nequi", ctxPapa, TODAY);
    expect(r.draft?.type).toBe("transfer");
    expect(accName(r.draft!.accountId)).toBe("Nu");
    expect(accName(r.draft!.toAccountId)).toBe("Nequi");
    expect(r.autoSave).toBe(true);
  });

  it("retiro del cajero: 'saqué 50000 de bancolombia a efectivo'", () => {
    const r = quickParse("saqué 50000 de bancolombia a efectivo", ctxPapa, TODAY);
    expect(r.draft?.type).toBe("transfer");
    expect(accName(r.draft!.accountId)).toBe("Bancolombia");
    expect(accName(r.draft!.toAccountId)).toBe("Efectivo");
  });

  it("monto pequeño sin 'mil' no se guarda solo", () => {
    const r = quickParse("50 mercado", ctxPapa, TODAY);
    expect(r.smallAmount).toBe(true);
    expect(r.autoSave).toBe(false);
  });

  it("sin categoría conocida pide ayuda a la IA", () => {
    const r = quickParse("30000 regalo para la tía", ctxPapa, TODAY);
    expect(r.autoSave).toBe(false);
    expect(r.needsAi).toBe(true);
    expect(r.draft?.amount).toBe(3_000_000);
  });

  it("una palabra de categoría de ingreso no convierte un gasto en ingreso", () => {
    const ctx: PersonContext = { ...ctxPapa, categories: [...categories, cat("Otros ingresos", "regalo,bono", "income")] };
    const r = quickParse("30000 regalo tía", ctx, TODAY);
    expect(r.draft?.type).toBe("expense");
    expect(r.autoSave).toBe(false);
  });

  it("varios montos -> IA", () => {
    const r = quickParse("almuerzo 15000 y bus 3000", ctxPapa, TODAY);
    expect(r.draft).toBeNull();
    expect(r.needsAi).toBe(true);
  });

  it("texto sin monto no se guarda", () => {
    const r = quickParse("hola cómo estás", ctxPapa, TODAY);
    expect(r.draft).toBeNull();
  });

  it("no deja registrar a nombre de alguien fuera del hogar", () => {
    const ctx: PersonContext = { ...ctxPapa, people: [papa, mama, andres] };
    const r = quickParse("andres 20000 mercado", ctx, TODAY);
    expect(r.draft).toBeNull();
  });
});
