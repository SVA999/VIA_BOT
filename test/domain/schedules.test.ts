/** Reglas puras de los movimientos programados (spec 012) y "Tienen en total" (UI-27). Datos ficticios. */
import { describe, expect, it } from "vitest";
import {
  capToDebt, dueOccurrences, monthlyTotals, nextOccurrence, occurrenceIn, occurrencesBetween, type Schedule,
} from "../../src/domain/schedules";
import { moneyOnHand } from "../../src/domain/summary";

const base: Schedule = {
  id: 1, book_id: 1, type: "expense", name: "Netflix", amount: 3_000_000, currency: "COP", account_id: 1, to_account_id: null,
  category_id: 12, person_id: 1, created_by: 1, frequency: "monthly", day: 5, month: null, mode: "auto",
  starts_on: "2026-01-01", ends_on: null, paused: 0, active: 1,
};
const sched = (s: Partial<Schedule>): Schedule => ({ ...base, ...s });

describe("fechas de los programados", () => {
  it("«último día del mes» cae el 28/29 de febrero y el 30/31 según el mes [PROG-3]", () => {
    const last = sched({ day: 0 });
    expect(occurrenceIn(last, 2026, 2)).toBe("2026-02-28");
    expect(occurrenceIn(last, 2028, 2)).toBe("2028-02-29");
    expect(occurrenceIn(last, 2026, 4)).toBe("2026-04-30");
    expect(occurrenceIn(last, 2026, 12)).toBe("2026-12-31");
  });

  it("un anual solo cae en su mes", () => {
    const soat = sched({ frequency: "yearly", day: 10, month: 3 });
    expect(occurrenceIn(soat, 2026, 2)).toBeNull();
    expect(occurrenceIn(soat, 2026, 3)).toBe("2026-03-10");
  });

  it("si el cron no corrió, devuelve las ocurrencias de los últimos 31 días con su fecha [PROG-2]", () => {
    expect(dueOccurrences(sched({ day: 5 }), "2026-12-17")).toEqual(["2026-12-05"]);
    expect(dueOccurrences(sched({ day: 20 }), "2026-12-17")).toEqual(["2026-11-20"]);
    // más de 31 días atrás ya no se registra
    expect(dueOccurrences(sched({ day: 10 }), "2026-12-17")).toEqual(["2026-12-10"]);
  });

  it("pausado o fuera de su rango desde/hasta no tiene ocurrencias [PROG-6]", () => {
    expect(dueOccurrences(sched({ paused: 1 }), "2026-12-17")).toEqual([]);
    expect(dueOccurrences(sched({ starts_on: "2026-12-06" }), "2026-12-17")).toEqual([]);
    expect(dueOccurrences(sched({ ends_on: "2026-12-04" }), "2026-12-17")).toEqual([]);
    expect(occurrencesBetween(sched({ ends_on: "2027-02-10" }), "2026-12-01", "2027-06-30")).toEqual(["2026-12-05", "2027-01-05", "2027-02-05"]);
  });

  it("próxima ocurrencia: hoy cuenta; si ya pasó, la del otro mes", () => {
    expect(nextOccurrence(sched({ day: 17 }), "2026-12-17")).toBe("2026-12-17");
    expect(nextOccurrence(sched({ day: 5 }), "2026-12-17")).toBe("2027-01-05");
  });
});

describe("montos", () => {
  it("un pago a deuda no la deja bajo 0: el último es por lo que falta y termina [PROG-5]", () => {
    expect(capToDebt(25_000_000, 60_000_000)).toEqual({ amount: 25_000_000, finished: false });
    expect(capToDebt(25_000_000, 10_000_000)).toEqual({ amount: 10_000_000, finished: true });
    expect(capToDebt(25_000_000, 0)).toEqual({ amount: 0, finished: true });
  });

  it("totales al mes por grupo; los anuales se prorratean entre 12 [PROG-8]", () => {
    const subs = 12;
    const t = monthlyTotals(
      [
        sched({ id: 1, amount: 3_000_000, category_id: subs }), // Netflix
        sched({ id: 2, amount: 12_000_000, frequency: "yearly", month: 3, category_id: 6 }), // SOAT anual
        sched({ id: 3, type: "income", amount: 45_000_000, category_id: 20 }), // bono
        sched({ id: 4, amount: 99_000_000, paused: 1 }), // pausado: no cuenta
      ],
      subs,
      "COP",
    );
    expect(t).toEqual({ fixedExpenses: 4_000_000, subscriptions: 3_000_000, income: 45_000_000 });
  });
});

describe("Tienen en total", () => {
  it("suma las cuentas de plata con su saldo inicial, sin tarjetas ni deudas; avisa otras monedas [UI-27]", () => {
    const r = moneyOnHand(
      [
        { account: { kind: "cash", currency: "COP" }, balance: 15_000_000 },
        { account: { kind: "wallet", currency: "COP" }, balance: 45_000_000 },
        { account: { kind: "credit", currency: "COP" }, balance: -30_000_000 },
        { account: { kind: "debt", currency: "COP" }, balance: -100_000_000 },
        { account: { kind: "bank", currency: "USD" }, balance: 10_000 },
      ],
      "COP",
    );
    expect(r).toEqual({ total: 60_000_000, otherCurrencies: ["USD"] });
  });
});
