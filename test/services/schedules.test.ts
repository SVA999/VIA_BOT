/**
 * Movimientos programados contra SQLite real en memoria (spec 012).
 * Familia ficticia: Admin (hijo), Papá y Mamá en la Casa, con un Nequi y un Bono mercado.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { testDeps } from "../support/sqlite-d1";
import type { AppDeps } from "../../src/services/context";
import { loadContext } from "../../src/services/context";
import { createHousehold, invitePerson, startChat } from "../../src/services/people";
import { createDebt, debtStatus } from "../../src/services/debts";
import { interpret } from "../../src/services/record";
import {
  buildSchedule, createSchedule, listSchedules, resolveReminder, runDueSchedules, scheduleRecipients, type ScheduleInput,
} from "../../src/services/schedules";
import type { Account, Book, Person, PersonContext } from "../../src/domain/types";

const TODAY = "2026-12-17";
let deps: AppDeps;
let admin: Person;
let papa: Person;
let mama: Person;
let casa: Book;
let nequi: Account;
let bono: Account;

const ctxOf = async (p: Person) => loadContext(deps.repos, (await deps.repos.people.get(p.id))!);
const catId = (ctx: PersonContext, name: string) => ctx.categories.find((c) => c.name === name)!.id;

function input(over: Partial<ScheduleInput>): ScheduleInput {
  return {
    name: "Netflix", type: "expense", amount: 3_000_000, accountId: nequi.id, toAccountId: null, categoryId: null, personId: null,
    frequency: "monthly", day: 17, month: null, mode: "auto", startsOn: "2026-01-01", endsOn: null, ...over,
  };
}

async function create(p: Person, over: Partial<ScheduleInput>, includePast = false) {
  const ctx = await ctxOf(p);
  const built = buildSchedule(ctx, input({ categoryId: catId(ctx, over.type === "income" ? "Bonos" : "Suscripciones"), ...over }));
  if ("errors" in built) throw new Error(JSON.stringify(built.errors));
  return createSchedule(deps.repos, built.schedule, TODAY, includePast);
}

const casaTxs = () => deps.repos.tx.list({ bookIds: [casa.id] });

beforeEach(async () => {
  deps = testDeps(TODAY);
  const r = await startChat(deps.repos, { telegramId: 1, chatId: 1, firstName: "Admin" }, "codigo-secreto-123", "codigo-secreto-123");
  if (r.kind !== "admin-created") throw new Error("no se creó el admin");
  admin = r.person;
  const household = await createHousehold(deps.repos, "Casa");
  casa = (await deps.repos.books.forHousehold(household.id))!;
  nequi = await deps.repos.accounts.insert({ bookId: casa.id, name: "Nequi", kind: "wallet", opening: 10_000_000 });
  bono = await deps.repos.accounts.insert({ bookId: casa.id, name: "Bono mercado", kind: "wallet" });
  const invP = await invitePerson(deps.repos, "Papá", { householdId: household.id });
  const invM = await invitePerson(deps.repos, "Mamá", { householdId: household.id });
  await startChat(deps.repos, { telegramId: 2, chatId: 2, firstName: "x" }, invP.code, "");
  await startChat(deps.repos, { telegramId: 3, chatId: 3, firstName: "x" }, invM.code, "");
  papa = (await deps.repos.people.byTelegram(2))!;
  mama = (await deps.repos.people.byTelegram(3))!;
});

describe("ejecución automática", () => {
  it("un automático mensual se registra una sola vez en su día, aunque el cron corra varias veces [PROG-1]", async () => {
    await create(papa, { name: "Bono mercado", type: "income", amount: 45_000_000, accountId: bono.id });
    const first = await runDueSchedules(deps.repos, TODAY);
    const second = await runDueSchedules(deps.repos, TODAY);
    expect(first.map((e) => e.kind)).toEqual(["auto"]);
    expect(second).toEqual([]);
    const txs = await casaTxs();
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ type: "income", amount: 45_000_000, account_id: bono.id, occurred_on: TODAY });
  });

  it("si el cron no corrió, registra lo pendiente con su fecha original y sin duplicar [PROG-2]", async () => {
    // Último día del mes desde enero; el cron no corre del 31 de enero al 28 de febrero
    await create(papa, { day: 0, startsOn: "2027-01-01" });
    const events = await runDueSchedules(deps.repos, "2027-02-28");
    expect(events.map((e) => e.dueOn)).toEqual(["2027-01-31", "2027-02-28"]);
    await runDueSchedules(deps.repos, "2027-02-28");
    expect((await casaTxs()).map((t) => t.occurred_on).sort()).toEqual(["2027-01-31", "2027-02-28"]);
  });

  it("los movimientos quedan marcados como programados y se pueden filtrar [PROG-10]", async () => {
    await create(papa, {});
    await deps.repos.tx.insert(
      { type: "expense", amount: 1_000_000, currency: "COP", description: "Pan", bookId: casa.id, categoryId: null, accountId: nequi.id,
        toAccountId: null, personId: papa.id, date: TODAY, source: "quick" },
      papa.id,
    );
    await runDueSchedules(deps.repos, TODAY);
    const only = await deps.repos.tx.list({ bookIds: [casa.id], scheduled: true });
    expect(only).toHaveLength(1);
    expect(only[0]).toMatchObject({ description: "Netflix", source: "schedule" });
    expect(only[0].schedule_id).not.toBeNull();
  });

  it("si deja una cuenta de plata en negativo se registra igual y lo dice [PROG-9]", async () => {
    await create(papa, { name: "Arriendo", amount: 15_000_000, categoryId: catId(await ctxOf(papa), "Arriendo") });
    const [e] = await runDueSchedules(deps.repos, TODAY);
    expect(e).toMatchObject({ kind: "auto", negative: "Nequi quedó en -$50.000" });
  });

  it("pausado o fuera de su rango no se ejecuta ni se recuerda [PROG-6]", async () => {
    const s = await create(papa, {});
    await create(papa, { name: "Viejo", endsOn: "2026-12-01" });
    await create(papa, { name: "Futuro", mode: "remind", startsOn: "2027-01-01" });
    await deps.repos.schedules.update(s.id, { paused: 1 });
    expect(await runDueSchedules(deps.repos, TODAY)).toEqual([]);
  });

  it("un pago a deuda no la deja bajo 0: el último paga lo que falta y el programado termina [PROG-5]", async () => {
    const moto = await createDebt(deps.repos, { book: casa, name: "Moto", kind: "debt", principal: 60_000_000, pending: 4_000_000 });
    if ("error" in moto) throw new Error(moto.error);
    const s = await create(papa, { name: "Cuota moto", type: "transfer", amount: 2_500_000, toAccountId: moto.id, day: 1 });
    const events = [...(await runDueSchedules(deps.repos, "2027-01-10")), ...(await runDueSchedules(deps.repos, "2027-02-10"))];
    expect(events.map((e) => e.kind === "auto" && [e.amount, e.finished])).toEqual([[2_500_000, false], [1_500_000, true]]);
    expect((await debtStatus(deps.repos, moto))!.progress.remaining).toBe(0);
    expect((await deps.repos.schedules.get(s.id))!.active).toBe(0);
  });
});

describe("modo recordar", () => {
  it("no registra nada hasta confirmar; «Otro monto» registra lo escrito; «No este mes» la omite [PROG-4]", async () => {
    const tarjeta = await create(papa, { name: "Servicios", mode: "remind", amount: 20_000_000, categoryId: catId(await ctxOf(papa), "Servicios") });
    const events = await runDueSchedules(deps.repos, TODAY);
    expect(events).toMatchObject([{ kind: "remind", suggested: 20_000_000 }]);
    expect(await casaTxs()).toHaveLength(0);

    const r = await resolveReminder(deps.repos, await ctxOf(mama), tarjeta.id, TODAY, "paid", TODAY, 18_500_000);
    expect(r).toMatchObject({ kind: "done", amount: 18_500_000 });
    expect((await casaTxs())[0]).toMatchObject({ amount: 18_500_000, created_by: mama.id });

    // La primera respuesta vale para toda la casa: Papá ve quién lo resolvió
    const again = await resolveReminder(deps.repos, await ctxOf(papa), tarjeta.id, TODAY, "paid", TODAY);
    expect(again).toMatchObject({ kind: "already", status: "done" });
    expect(again.kind === "already" && again.by?.id).toBe(mama.id);
    expect(await casaTxs()).toHaveLength(1);

    const luz = await create(papa, { name: "Gas", mode: "remind", categoryId: catId(await ctxOf(papa), "Servicios") });
    await runDueSchedules(deps.repos, TODAY);
    expect(await resolveReminder(deps.repos, await ctxOf(papa), luz.id, TODAY, "skip", TODAY)).toEqual({ kind: "skipped" });
    expect(await casaTxs()).toHaveLength(1);
  });

  it("«Mañana» vuelve a recordar al día siguiente, no antes", async () => {
    const s = await create(papa, { name: "Tarjeta", mode: "remind" });
    await runDueSchedules(deps.repos, TODAY);
    await deps.repos.schedules.setReminder(s.id, TODAY, null);
    expect(await resolveReminder(deps.repos, await ctxOf(papa), s.id, TODAY, "tomorrow", TODAY)).toEqual({ kind: "postponed", to: "2026-12-18" });
    expect(await runDueSchedules(deps.repos, TODAY)).toEqual([]);
    expect(await runDueSchedules(deps.repos, "2026-12-18")).toMatchObject([{ kind: "remind", dueOn: TODAY }]);
  });
});

describe("permisos, avisos y lista", () => {
  it("solo quien ve el libro de la cuenta puede crear o resolver el programado [PROG-7]", async () => {
    const adminCtx = await ctxOf(admin);
    expect(buildSchedule(adminCtx, input({ categoryId: catId(adminCtx, "Suscripciones") }))).toHaveProperty("errors.account");
    const s = await create(papa, { mode: "remind" });
    await runDueSchedules(deps.repos, TODAY);
    expect(await resolveReminder(deps.repos, adminCtx, s.id, TODAY, "paid", TODAY)).toEqual({ kind: "not-found" });
    expect((await listSchedules(deps.repos, adminCtx, TODAY)).items).toHaveLength(0);
  });

  it("los avisos de la Casa llegan a todas las personas del hogar (decisión 2026-12-18)", async () => {
    const s = await create(papa, {});
    expect((await scheduleRecipients(deps.repos, s)).map((p) => p.id).sort()).toEqual([papa.id, mama.id].sort());
  });

  it("la lista agrupa ingresos, suscripciones y pagos con totales al mes [PROG-8]", async () => {
    await create(papa, {});
    await create(papa, { name: "Bono mercado", type: "income", amount: 45_000_000, accountId: bono.id });
    await create(papa, { name: "SOAT", amount: 12_000_000, frequency: "yearly", month: 3, categoryId: catId(await ctxOf(papa), "Vehículo") });
    const { items, totals } = await listSchedules(deps.repos, await ctxOf(mama), TODAY);
    expect(items.map((s) => [s.name, s.group]).sort()).toEqual([["Bono mercado", "income"], ["Netflix", "subscription"], ["SOAT", "payment"]]);
    expect(totals).toEqual({ fixedExpenses: 4_000_000, subscriptions: 3_000_000, income: 45_000_000 });
  });

  it("al crear uno cuyo día ya pasó, solo registra el de este mes si se pide", async () => {
    await create(papa, { name: "Sin pasado", day: 5 });
    await create(papa, { name: "Con pasado", day: 5 }, true);
    await runDueSchedules(deps.repos, TODAY);
    expect((await casaTxs()).map((t) => [t.description, t.occurred_on])).toEqual([["Con pasado", "2026-12-05"]]);
  });
});

describe("categoría Bonos", () => {
  it("«+450000 bono» es un ingreso en Bonos, separado del salario [CAT-7]", async () => {
    const ctx = await ctxOf(papa);
    const r = interpret(ctx, "+450000 bono bono mercado", TODAY);
    expect(r.kind === "save" || r.kind === "confirm").toBe(true);
    if (r.kind !== "save" && r.kind !== "confirm") return;
    expect(r.draft.type).toBe("income");
    expect(ctx.categories.find((c) => c.id === r.draft.categoryId)?.name).toBe("Bonos");
  });
});
