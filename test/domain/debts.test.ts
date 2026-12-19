import { describe, expect, it } from "vitest";
import { parseDebtIntent } from "../../src/domain/parsing/debts";
import { debtProgress, summarize } from "../../src/domain/summary";
import { parseAmountToken } from "../../src/domain/money";
import type { Account, AccountKind, Book, DebtRow, Person, PersonContext, Transaction } from "../../src/domain/types";

const TODAY = "2026-12-17";

const andres: Person = {
  id: 3, name: "Andrés", aliases: "andres", telegram_id: 300, telegram_chat_id: 300, is_admin: 1, active: 1,
  default_book_id: 10, reminder_enabled: 1, reminder_hour: 20, weekly_summary: 1, created_at: "",
};
const personal: Book = { id: 10, name: "Personal Andrés", kind: "personal", owner_person_id: 3, household_id: null, currency: "COP", active: 1 };

let id = 100;
function acc(name: string, kind: AccountKind, extra: Partial<Account> = {}): Account {
  return {
    id: ++id, book_id: 10, name, kind, currency: "COP", opening_balance: 0, aliases: name.toLowerCase(), is_default: 0, active: 1,
    sort: 0, counterparty: "", principal: null, installment: null, notes: "", created_at: "", ...extra,
  };
}
const nu = acc("Nu", "bank");
const nequi = acc("Nequi", "wallet");
const efectivo = acc("Efectivo", "cash");
const moto = acc("Moto", "debt", { aliases: "moto,moto", counterparty: "Concesionario", installment: 25_000_000, principal: 600_000_000, opening_balance: -450_000_000 });
const tarjeta = acc("Tarjeta Bancolombia", "credit", { aliases: "tarjeta bancolombia,tarjeta" });
const carlos = acc("Carlos", "receivable", { aliases: "carlos", counterparty: "Carlos" });
const accounts = [nu, nequi, efectivo, moto, tarjeta, carlos];

const ctx: PersonContext = { person: andres, books: [personal], accounts, categories: [], people: [andres], householdMembers: {} };

describe("deudas y préstamos en el chat", () => {
  it("abono Moto 250000 nu -> abono a la deuda desde Nu, guardado directo", () => {
    const r = parseDebtIntent("Abono Moto 250000 nu", ctx, TODAY);
    expect(r && "draft" in r).toBe(true);
    if (!r || !("draft" in r)) return;
    expect(r.intent).toBe("payment");
    expect(r.draft).toMatchObject({ type: "transfer", amount: 25_000_000, accountId: nu.id, toAccountId: moto.id });
    expect(r.autoSave).toBe(true);
  });

  it("abono sin cuenta pregunta de dónde salió", () => {
    const r = parseDebtIntent("abono moto 250000", ctx, TODAY);
    if (!r || !("draft" in r)) throw new Error("esperaba borrador");
    expect(r.draft.accountId).toBeNull();
    expect(r.autoSave).toBe(false);
  });

  it("abono sin monto usa la cuota, pero pide confirmar", () => {
    const r = parseDebtIntent("abono moto nu", ctx, TODAY);
    if (!r || !("draft" in r)) throw new Error("esperaba borrador");
    expect(r.draft.amount).toBe(25_000_000);
    expect(r.autoSave).toBe(false);
  });

  it("'pagué la tarjeta 200000 de nu' es un abono a la tarjeta", () => {
    const r = parseDebtIntent("pagué la tarjeta 200000 de nu", ctx, TODAY);
    if (!r || !("draft" in r)) throw new Error("esperaba borrador");
    expect(r.draft).toMatchObject({ toAccountId: tarjeta.id, accountId: nu.id, amount: 20_000_000 });
  });

  it("presté 100000 a Pedro nequi -> préstamo nuevo (se crea al guardar)", () => {
    const r = parseDebtIntent("presté 100000 a Pedro nequi", ctx, TODAY);
    if (!r || !("draft" in r)) throw new Error("esperaba borrador");
    expect(r.intent).toBe("lend");
    expect(r.draft).toMatchObject({ accountId: nequi.id, toAccountId: null, newAccount: { name: "Pedro", kind: "receivable", side: "to" } });
    expect(r.autoSave).toBe(false); // persona nueva: se confirma
  });

  it("presté a alguien que ya me debe -> misma cuenta", () => {
    const r = parseDebtIntent("le presté 50 mil a carlos efectivo", ctx, TODAY);
    if (!r || !("draft" in r)) throw new Error("esperaba borrador");
    expect(r.draft).toMatchObject({ toAccountId: carlos.id, accountId: efectivo.id, amount: 5_000_000 });
    expect(r.autoSave).toBe(true);
  });

  it("carlos me pagó 70000 nequi -> pago recibido", () => {
    const r = parseDebtIntent("Carlos me pagó 70000 nequi", ctx, TODAY);
    if (!r || !("draft" in r)) throw new Error("esperaba borrador");
    expect(r.intent).toBe("repaid");
    expect(r.draft).toMatchObject({ accountId: carlos.id, toAccountId: nequi.id, amount: 7_000_000 });
  });

  it("me prestaron 500000 Juan nequi -> deuda nueva y la plata entra a Nequi", () => {
    const r = parseDebtIntent("me prestaron 500000 Juan nequi", ctx, TODAY);
    if (!r || !("draft" in r)) throw new Error("esperaba borrador");
    expect(r.intent).toBe("borrow");
    expect(r.draft).toMatchObject({ toAccountId: nequi.id, newAccount: { name: "Juan", kind: "debt", side: "from" } });
  });

  it("errores útiles: abono sin deuda reconocida, préstamo sin persona", () => {
    const a = parseDebtIntent("abono 50000", { ...ctx, accounts: [nu, nequi] }, TODAY);
    expect(a && "error" in a && a.error).toContain("No tienes deudas");
    const b = parseDebtIntent("presté 100000", ctx, TODAY);
    expect(b && "error" in b && b.error).toContain("¿A quién");
  });

  it("un gasto normal no se confunde con deuda", () => {
    expect(parseDebtIntent("45000 mercado efectivo", ctx, TODAY)).toBeNull();
    expect(parseDebtIntent("pagué 80000 de luz nequi", ctx, TODAY)).toBeNull();
  });
});

describe("avance de deudas", () => {
  const row = (a: Account, balance: number, total_in = 0, total_out = 0): DebtRow => ({ ...a, balance, total_in, total_out, last_on: null });

  it("moto: 6.000.000 originales, debe 4.500.000 -> 1.500.000 pagado (25%)", () => {
    expect(debtProgress(row(moto, -450_000_000))).toMatchObject({ remaining: 450_000_000, done: 150_000_000, original: 600_000_000, pct: 25 });
  });

  it("préstamo dado: 170.000 prestado, devolvió 70.000", () => {
    expect(debtProgress(row(carlos, 10_000_000, 17_000_000, 7_000_000))).toMatchObject({ remaining: 10_000_000, done: 7_000_000, original: 17_000_000, pct: 41 });
  });
});

describe("resumen con deudas", () => {
  let tid = 0;
  const tx = (t: Partial<Transaction>): Transaction => ({
    id: ++tid, book_id: 10, type: "expense", amount: 0, currency: "COP", account_id: nu.id, to_account_id: null, to_amount: null,
    category_id: null, description: "", occurred_on: TODAY, person_id: 3, created_by: 3, source: "quick", schedule_id: null, created_at: "", deleted_at: null, ...t,
  });

  it("los abonos y préstamos se descuentan de lo que queda; un movimiento entre cuentas propias no", () => {
    const s = summarize(
      [
        tx({ type: "income", amount: 200_000_000 }),
        tx({ type: "expense", amount: 50_000_000 }),
        tx({ type: "transfer", amount: 25_000_000, to_account_id: moto.id }),
        tx({ type: "transfer", amount: 10_000_000, to_account_id: carlos.id }),
        tx({ type: "transfer", amount: 7_000_000, account_id: carlos.id, to_account_id: nequi.id }),
        tx({ type: "transfer", amount: 40_000_000, to_account_id: nequi.id }),
      ],
      [], [andres], "COP", accounts,
    );
    expect(s).toMatchObject({ debtPayments: 25_000_000, lent: 10_000_000, repaid: 7_000_000 });
    expect(s.balance).toBe(200_000_000 - 50_000_000 - 25_000_000 - 10_000_000 + 7_000_000);
  });
});

describe("seguridad de montos", () => {
  it("rechaza montos absurdos", () => {
    expect(parseAmountToken("999999999999999")).toBeNull();
    expect(parseAmountToken("1000000000")?.minor).toBe(100_000_000_000);
  });
});
