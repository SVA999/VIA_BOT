/**
 * Pruebas de casos de uso contra SQLite real en memoria (ARQ-4).
 * Familia ficticia: Admin (hijo), Papá y Mamá en la Casa.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { testDeps } from "../support/sqlite-d1";
import type { AppDeps } from "../../src/services/context";
import { loadContext, rankedCategories } from "../../src/services/context";
import { addToHousehold, createHousehold, invitePerson, removeFromHousehold, startChat } from "../../src/services/people";
import { adjustBalance, balanceWarning, interpret, interpretWithAi, persistDraft } from "../../src/services/record";
import { createDebt, debtTotals, lend, listDebts, moveDebt } from "../../src/services/debts";
import { filteredMovements, yearReportFor } from "../../src/services/reports";
import { saveCategory } from "../../src/services/categories";
import type { Person } from "../../src/domain/types";

const TODAY = "2026-12-17";
let deps: AppDeps;
let admin: Person;
let papa: Person;
let mama: Person;
let casaBookId: number;

async function ctxOf(p: Person) {
  return loadContext(deps.repos, (await deps.repos.people.get(p.id))!);
}

beforeEach(async () => {
  deps = testDeps(TODAY);
  const r = await startChat(deps.repos, { telegramId: 1, chatId: 1, firstName: "Admin" }, "codigo-secreto-123", "codigo-secreto-123");
  if (r.kind !== "admin-created") throw new Error("no se creó el admin");
  admin = r.person;
  const casa = await createHousehold(deps.repos, "Casa");
  casaBookId = (await deps.repos.books.forHousehold(casa.id))!.id;
  await deps.repos.accounts.insert({ bookId: casaBookId, name: "Nequi", kind: "wallet", aliases: "nequi" });
  const invP = await invitePerson(deps.repos, "Papá", { householdId: casa.id, aliases: "papa" });
  const invM = await invitePerson(deps.repos, "Mamá", { householdId: casa.id, aliases: "mama" });
  await startChat(deps.repos, { telegramId: 2, chatId: 2, firstName: "x" }, invP.code, "");
  await startChat(deps.repos, { telegramId: 3, chatId: 3, firstName: "x" }, invM.code, "");
  papa = (await deps.repos.people.byTelegram(2))!;
  mama = (await deps.repos.people.byTelegram(3))!;
});

describe("personas, hogares y permisos", () => {
  it("la invitación conecta y deja la casa como libro por defecto (spec 002)", async () => {
    expect(papa.default_book_id).toBe(casaBookId);
    const again = await startChat(deps.repos, { telegramId: 9, chatId: 9, firstName: "x" }, "codigo-inexistente", "");
    expect(again.kind).toBe("invalid-invite");
  });

  it("cada persona ve su libro personal y el hogar, nunca el personal de otro [LIB-1]", async () => {
    const ctx = await ctxOf(papa);
    expect(ctx.books.map((b) => b.name).sort()).toEqual(["Casa", "Personal Papá"]);
    const adminCtx = await ctxOf(admin);
    expect(adminCtx.books.map((b) => b.name)).toEqual(["Personal Admin"]);
  });

  it("quitar del hogar devuelve su libro por defecto al personal", async () => {
    const household = (await deps.repos.households.list())[0];
    await removeFromHousehold(deps.repos, household.id, papa.id);
    const updated = (await deps.repos.people.get(papa.id))!;
    const personal = await deps.repos.books.personalOf(papa.id);
    expect(updated.default_book_id).toBe(personal!.id);
    await addToHousehold(deps.repos, household.id, papa.id);
    expect((await deps.repos.people.get(papa.id))!.default_book_id).toBe(casaBookId);
  });

  it("solo puede haber un admin con el código de instalación", async () => {
    const r = await startChat(deps.repos, { telegramId: 50, chatId: 50, firstName: "Otro" }, "codigo-secreto-123", "codigo-secreto-123");
    expect(r.kind).toBe("admin-exists");
  });
});

describe("registrar", () => {
  it("guarda sin IA y el saldo baja [CHAT-1]", async () => {
    const ctx = await ctxOf(papa);
    const r = interpret(ctx, "45000 mercado efectivo", TODAY);
    expect(r.kind).toBe("save");
    if (r.kind !== "save") return;
    await persistDraft(deps.repos, ctx, r.draft);
    const efectivo = (await deps.repos.accounts.balances(casaBookId)).find((b) => b.account.name === "Efectivo")!;
    expect(efectivo.balance).toBe(-4_500_000);
  });

  it("préstamo a alguien nuevo crea la cuenta 'me deben' una sola vez", async () => {
    const ctx = await ctxOf(papa);
    for (const text of ["presté 100000 a Pedro efectivo", "presté 50000 a Pedro efectivo"]) {
      const r = interpret(ctx, text, TODAY);
      expect(r.kind === "save" || r.kind === "confirm").toBe(true);
      if (r.kind === "save" || r.kind === "confirm") await persistDraft(deps.repos, ctx, r.draft);
    }
    const loans = await listDebts(deps.repos, ctx, "loan", { pageSize: 10 });
    expect(loans.total).toBe(1);
    expect(loans.items[0].progress.remaining).toBe(15_000_000);
  });

  it("ajustar el saldo deja la cuenta exactamente en el valor real [LIB-4]", async () => {
    const ctx = await ctxOf(papa);
    const nequi = ctx.accounts.find((a) => a.name === "Nequi")!;
    const r = await adjustBalance(deps.repos, ctx, nequi, 8_500_000, TODAY, "web");
    expect(r.diff).toBe(8_500_000);
    const again = await adjustBalance(deps.repos, ctx, nequi, 8_500_000, TODAY, "web");
    expect(again.id).toBeNull();
  });

  it("LIB-6: ajustar una cuenta sin movimientos cambia su saldo inicial, no crea un ingreso", async () => {
    const ctx = await ctxOf(papa);
    const nequi = ctx.accounts.find((a) => a.name === "Nequi")!;
    const r = await adjustBalance(deps.repos, ctx, nequi, 150_000_000, TODAY, "web");
    expect(r.opening).toBe(true);
    expect((await deps.repos.accounts.get(nequi.id))!.opening_balance).toBe(150_000_000);
    const { totals } = await filteredMovements(deps.repos, { bookIds: [casaBookId] }, { page: 1, pageSize: 10 });
    expect(totals).toMatchObject({ count: 0, income: 0, adjustIn: 0 });
  });

  it("LIB-5: bajar a 0 y volver a subir no infla gastos ni ingresos", async () => {
    const ctx = await ctxOf(papa);
    const nequi = ctx.accounts.find((a) => a.name === "Nequi")!;
    const first = interpret(ctx, "45000 mercado nequi", TODAY);
    if (first.kind !== "save" && first.kind !== "confirm") throw new Error("no se entendió");
    await persistDraft(deps.repos, ctx, first.draft); // ya tiene movimientos: los ajustes crean registros
    await adjustBalance(deps.repos, ctx, nequi, 0, TODAY, "web");
    await adjustBalance(deps.repos, ctx, nequi, 150_000_000, TODAY, "web");
    await adjustBalance(deps.repos, ctx, nequi, 0, TODAY, "web");
    // Neto de ajustes: +45.000 (de −45.000 a 0) +1.500.000 −1.500.000 = +45.000 → ajuste a favor, nunca ingreso
    const { totals } = await filteredMovements(deps.repos, { bookIds: [casaBookId] }, { page: 1, pageSize: 10 });
    expect(totals).toMatchObject({ income: 0, expense: 4_500_000, adjustIn: 4_500_000 });
    const casa = ctx.books.find((b) => b.id === casaBookId)!;
    const report = await yearReportFor(deps.repos, ctx, casa, 2026);
    expect(report.totals).toMatchObject({ income: 0, expense: 4_500_000, untracked: 0, adjustIn: 4_500_000 });
    expect(report.totals.balance).toBe(-4_500_000); // "Quedan" no cuenta el ajuste a favor
  });

  it("LIB-7: un gasto que deja la cuenta en negativo avisa; las tarjetas no", async () => {
    const ctx = await ctxOf(papa);
    const r = interpret(ctx, "45000 mercado nequi", TODAY);
    if (r.kind !== "save") throw new Error("debía guardarse solo");
    expect(await balanceWarning(deps.repos, ctx, r.draft)).toBe("Nequi quedaría en -$45.000");
    const income = interpret(ctx, "+45000 salario nequi", TODAY);
    if (income.kind !== "save") throw new Error("debía guardarse solo");
    expect(await balanceWarning(deps.repos, ctx, income.draft)).toBeNull();
    const card = await deps.repos.accounts.insert({ bookId: casaBookId, name: "Tarjeta", kind: "credit", aliases: "tarjeta" });
    const ctx2 = await ctxOf(papa);
    expect(await balanceWarning(deps.repos, ctx2, { ...r.draft, accountId: card.id })).toBeNull();
  });

  it("la IA solo se usa si hay proveedor, y su consumo queda registrado", async () => {
    const ctx = await ctxOf(papa);
    expect(await interpretWithAi(deps, ctx, { text: "pagué ochenta mil de la luz" })).toBeNull();
    const withAi: AppDeps = {
      ...deps,
      ai: {
        provider: "gemini",
        extract: async () => ({
          parsed: { items: [{ type: "expense", amount: 80000, currency: "COP", description: "Luz", book: null, category: "Servicios", account: "Nequi", to_account: null, person: null, date: null }], question: null },
          model: "gemini-test",
          usage: { inputTokens: 900, outputTokens: 120 },
        }),
      },
    };
    const r = await interpretWithAi(withAi, ctx, { text: "pagué ochenta mil de la luz con nequi" });
    expect(r?.drafts[0]).toMatchObject({ amount: 8_000_000, bookId: casaBookId });
    expect((await deps.repos.activity.aiUsageSince("2000-01-01")).calls).toBe(1);
  });
});

describe("deudas y préstamos (specs 003/004)", () => {
  it("valida lo pendiente y abona", async () => {
    const ctx = await ctxOf(admin);
    const book = ctx.books[0];
    expect(await createDebt(deps.repos, { book, name: "Moto", kind: "debt", principal: 600_000_000, pending: 700_000_000 })).toHaveProperty("error");
    const moto = await createDebt(deps.repos, { book, name: "Moto", kind: "debt", principal: 600_000_000, pending: 450_000_000, installment: 25_000_000 });
    if ("error" in moto) throw new Error(moto.error);
    const fresh = await ctxOf(admin);
    const efectivo = fresh.accounts.find((a) => a.name === "Efectivo")!;
    const r = await moveDebt(deps.repos, fresh, { debt: moto, money: efectivo, action: "abono", amount: 25_000_000, date: TODAY, source: "web" });
    expect(r).toHaveProperty("id");
    const totals = await debtTotals(deps.repos, fresh, "debt");
    expect(totals.remaining).toBe(425_000_000);
    expect(totals.installments).toBe(25_000_000);
    // una deuda no se puede "pagar" con la acción de préstamos
    expect(await moveDebt(deps.repos, fresh, { debt: moto, money: efectivo, action: "pago", amount: 1, date: TODAY, source: "web" })).toHaveProperty("error");
  });

  it("listas paginadas y separadas [DEU-4, PRE-5]", async () => {
    const ctx = await ctxOf(admin);
    const efectivo = ctx.accounts.find((a) => a.name === "Efectivo")!;
    for (let i = 0; i < 12; i++) await lend(deps.repos, await ctxOf(admin), { from: efectivo, who: `Persona ${i}`, amount: 1_000_000, date: TODAY });
    const page1 = await listDebts(deps.repos, await ctxOf(admin), "loan", { page: 1, pageSize: 10 });
    const page2 = await listDebts(deps.repos, await ctxOf(admin), "loan", { page: "2", pageSize: 10 });
    expect([page1.items.length, page2.items.length, page1.pages]).toEqual([10, 2, 2]);
    expect((await listDebts(deps.repos, await ctxOf(admin), "debt", { pageSize: 10 })).total).toBe(0);
  });
});

describe("reportes y movimientos (specs 007/008)", () => {
  async function seed() {
    const ctx = await ctxOf(papa);
    for (const text of ["15/11 30000 mercado efectivo", "45000 mercado efectivo", "+2000000 salario nequi", "80 mil luz nequi", "mamá 20000 droguería efectivo"]) {
      const r = interpret(ctx, text, TODAY);
      if (r.kind === "save") await persistDraft(deps.repos, ctx, r.draft);
    }
    return ctx;
  }

  it("totales sobre todo el resultado aunque se pagine [PAG-4, MOV-2]", async () => {
    await seed();
    const { page, totals } = await filteredMovements(deps.repos, { bookIds: [casaBookId], from: "2026-12-01", to: "2026-12-31" }, { page: 1, pageSize: 2 });
    expect(page.items).toHaveLength(2);
    expect(totals).toMatchObject({ count: 4, income: 200_000_000, expense: 14_500_000 });
    const clamped = await filteredMovements(deps.repos, { bookIds: [casaBookId] }, { page: "999", pageSize: 2 });
    expect(clamped.page.page).toBe(clamped.page.pages);
  });

  it("filtros por texto, tipo, monto y persona [MOV-3]", async () => {
    await seed();
    const q = (f: object) => filteredMovements(deps.repos, { bookIds: [casaBookId], ...f }, { pageSize: 50 }).then((r) => r.totals.count);
    expect(await q({ q: "droguer" })).toBe(1);
    expect(await q({ types: ["income"] })).toBe(1);
    expect(await q({ min: 5_000_000 })).toBe(2);
    expect(await q({ personId: mama.id })).toBe(1);
    expect(await q({ q: "100%_" })).toBe(0); // los comodines de LIKE se escapan
  });

  it("reporte del año mes a mes [REP-2]", async () => {
    const ctx = await seed();
    const casa = ctx.books.find((b) => b.id === casaBookId)!;
    const rep = await yearReportFor(deps.repos, await ctxOf(papa), casa, 2026);
    expect(rep.months[10].expense).toBe(3_000_000);
    expect(rep.months[11]).toMatchObject({ income: 200_000_000, expense: 14_500_000 });
    expect(rep.topMonth).toBe(12);
    expect(rep.categories[0].name).toBe("Servicios");
  });
});

describe("categorías globales (spec 006)", () => {
  it("se ordenan por uso en el libro [CAT-3]", async () => {
    const ctx = await ctxOf(papa);
    for (const text of ["5000 bus efectivo", "5000 bus efectivo", "45000 mercado efectivo"]) {
      const r = interpret(ctx, text, TODAY);
      if (r.kind === "save") await persistDraft(deps.repos, ctx, r.draft);
    }
    const ranked = await rankedCategories(deps, ctx, casaBookId, "expense");
    expect(ranked.slice(0, 2).map((c) => c.name)).toEqual(["Transporte", "Mercado"]);
  });

  it("rechazan palabras clave repetidas y nombres duplicados [CAT-4]", async () => {
    expect(await saveCategory(deps.repos, { name: "Plaza", kind: "expense", emoji: "", aliases: "mercado", active: true })).toHaveProperty("error");
    expect(await saveCategory(deps.repos, { name: "mercado", kind: "expense", emoji: "", aliases: "", active: true })).toHaveProperty("error");
    expect(await saveCategory(deps.repos, { name: "Plantas", kind: "expense", emoji: "🪴", aliases: "vivero, matera", active: true })).toEqual({ ok: true });
  });
});
