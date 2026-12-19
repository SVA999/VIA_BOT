/** Cálculos de resúmenes (funciones puras sobre listas de movimientos). */
import { CASH_KINDS, type Account, type Category, type DebtRow, type Person, type Transaction } from "./types";

export interface CategoryTotal {
  categoryId: number | null;
  name: string;
  emoji: string;
  total: number;
  pct: number;
  count: number;
}

export interface PersonTotal {
  personId: number | null;
  name: string;
  total: number;
  pct: number;
}

export interface Flows {
  income: number;
  expense: number;
  /** neto negativo de los ajustes del periodo: plata que salió y no se registró (LIB-5) */
  untracked: number;
  /** neto positivo de los ajustes del periodo: "Ajuste a favor". No es ingreso ni entra en "Quedan" (LIB-5) */
  adjustIn: number;
  /** abonos a deudas (préstamos, moto…): salida real de plata */
  debtPayments: number;
  /** pagos de tarjetas de crédito (los gastos ya se contaron al comprar) */
  cardPayments: number;
  lent: number;
  repaid: number;
  borrowed: number;
  /** lo que queda = ingresos + te devolvieron − gastos − sin registrar − abonos − prestado */
  balance: number;
}

export interface Summary extends Flows {
  currency: string;
  count: number;
  byCategory: CategoryTotal[];
  incomeByCategory: CategoryTotal[];
  byPerson: PersonTotal[];
}

const MONEY_KINDS = new Set(["cash", "bank", "wallet", "savings", "credit", "other"]);

/** Clasifica cada movimiento y suma los flujos de plata. */
export function computeFlows(txs: Transaction[], accounts: Account[], currency: string): Flows {
  const f: Flows = { income: 0, expense: 0, untracked: 0, adjustIn: 0, debtPayments: 0, cardPayments: 0, lent: 0, repaid: 0, borrowed: 0, balance: 0 };
  const kindOf = (id: number | null) => accounts.find((a) => a.id === id)?.kind;
  let netAdjust = 0;
  for (const t of txs) {
    if (t.currency !== currency || t.deleted_at) continue;
    if (t.type === "expense") f.expense += t.amount;
    else if (t.type === "income") f.income += t.amount;
    else if (t.type === "adjust") netAdjust += t.amount; // se netean al final (LIB-5)
    else if (t.type === "transfer") {
      const from = kindOf(t.account_id);
      const to = kindOf(t.to_account_id);
      const fromMoney = from !== undefined && MONEY_KINDS.has(from);
      const toMoney = to !== undefined && MONEY_KINDS.has(to) && to !== "credit";
      if (to === "debt" && fromMoney) f.debtPayments += t.amount;
      else if (to === "credit" && fromMoney) f.cardPayments += t.amount;
      else if (to === "receivable" && fromMoney) f.lent += t.amount;
      else if (from === "receivable" && toMoney) f.repaid += t.amount;
      else if (from === "debt" && toMoney) f.borrowed += t.amount;
    }
  }
  if (netAdjust < 0) f.untracked = -netAdjust;
  else f.adjustIn = netAdjust;
  f.balance = f.income + f.repaid - f.expense - f.untracked - f.debtPayments - f.lent;
  return f;
}

function categoryTotals(rows: Transaction[], categories: Category[], base: number): CategoryTotal[] {
  const map = new Map<number | null, { total: number; count: number }>();
  for (const t of rows) {
    const c = map.get(t.category_id) ?? { total: 0, count: 0 };
    c.total += t.amount;
    c.count++;
    map.set(t.category_id, c);
  }
  return Array.from(map.entries())
    .map(([categoryId, v]) => {
      const cat = categories.find((c) => c.id === categoryId);
      return {
        categoryId,
        name: cat?.name ?? "Sin categoría",
        emoji: cat?.emoji ?? "",
        total: v.total,
        count: v.count,
        pct: base > 0 ? Math.round((v.total / base) * 100) : 0,
      };
    })
    .sort((a, b) => b.total - a.total);
}

export function summarize(
  txs: Transaction[],
  categories: Category[],
  people: Person[],
  currency = "COP",
  accounts: Account[] = [],
): Summary {
  const rows = txs.filter((t) => t.currency === currency && !t.deleted_at);
  const flows = computeFlows(rows, accounts, currency);
  const expenses = rows.filter((t) => t.type === "expense");
  const byPerson = new Map<number | null, number>();
  for (const t of expenses) byPerson.set(t.person_id, (byPerson.get(t.person_id) ?? 0) + t.amount);
  return {
    ...flows,
    currency,
    count: rows.length,
    byCategory: categoryTotals(expenses, categories, flows.expense),
    incomeByCategory: categoryTotals(rows.filter((t) => t.type === "income"), categories, flows.income),
    byPerson: Array.from(byPerson.entries())
      .map(([personId, total]) => ({
        personId,
        name: people.find((p) => p.id === personId)?.name ?? "—",
        total,
        pct: flows.expense > 0 ? Math.round((total / flows.expense) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total),
  };
}

/** Texto de comparación: "12% más que el mes pasado" */
export function compareText(current: number, previous: number, periodName: string): string | null {
  if (previous <= 0 || current <= 0) return null;
  const diff = Math.round(((current - previous) / previous) * 100);
  if (Math.abs(diff) < 3) return `Parecido a ${periodName}`;
  return diff > 0 ? `${diff}% más que ${periodName}` : `${-diff}% menos que ${periodName}`;
}

/** Variación porcentual (null si no hay base para comparar). */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/* ───────────── Deudas y préstamos ───────────── */

export interface DebtProgress {
  /** lo que falta por pagar (deuda) o por cobrar (me deben) */
  remaining: number;
  /** lo ya pagado / ya devuelto */
  done: number;
  /** monto original */
  original: number;
  pct: number;
}

export function debtProgress(r: DebtRow): DebtProgress {
  if (r.kind === "receivable") {
    const remaining = Math.max(0, r.balance);
    const done = r.total_out;
    const original = r.principal ?? remaining + done;
    return { remaining, done, original, pct: original > 0 ? Math.min(100, Math.round((done / original) * 100)) : 0 };
  }
  const remaining = Math.max(0, -r.balance);
  const done = r.principal ? Math.max(0, r.principal - remaining) : r.total_in;
  const original = r.principal ?? remaining + done;
  return { remaining, done, original, pct: original > 0 ? Math.min(100, Math.round((done / original) * 100)) : 0 };
}

/* ───────────── Reporte anual (spec 008) ───────────── */

export interface MonthRow extends Flows {
  month: number; // 1-12
  count: number;
}

export interface YearReport {
  year: number;
  currency: string;
  months: MonthRow[];
  totals: Flows & { count: number };
  /** promedio mensual sobre los meses con movimientos */
  averages: Flows;
  categories: Array<CategoryTotal & { monthly: number[]; avg: number }>;
  byAccount: Array<{ accountId: number; name: string; in: number; out: number }>;
  byPerson: PersonTotal[];
  /** mes (1-12) con más gasto */
  topMonth: number | null;
}

const FLOW_KEYS: Array<keyof Flows> = ["income", "expense", "untracked", "adjustIn", "debtPayments", "cardPayments", "lent", "repaid", "borrowed", "balance"];

export function yearReport(
  txs: Transaction[],
  year: number,
  categories: Category[],
  accounts: Account[],
  people: Person[],
  currency = "COP",
): YearReport {
  const rows = txs.filter((t) => t.currency === currency && !t.deleted_at && t.occurred_on.startsWith(String(year)));
  const months: MonthRow[] = [];
  for (let m = 1; m <= 12; m++) {
    const prefix = `${year}-${String(m).padStart(2, "0")}`;
    const inMonth = rows.filter((t) => t.occurred_on.startsWith(prefix));
    months.push({ month: m, count: inMonth.length, ...computeFlows(inMonth, accounts, currency) });
  }
  const totals = { count: rows.length, ...computeFlows(rows, accounts, currency) };
  const activeMonths = Math.max(1, months.filter((m) => m.count > 0).length);
  const averages = Object.fromEntries(FLOW_KEYS.map((k) => [k, Math.round(totals[k] / activeMonths)])) as unknown as Flows;

  const expenses = rows.filter((t) => t.type === "expense");
  const cats = categoryTotals(expenses, categories, totals.expense).map((c) => {
    const monthly = months.map((m) => {
      const prefix = `${year}-${String(m.month).padStart(2, "0")}`;
      return expenses.filter((t) => t.category_id === c.categoryId && t.occurred_on.startsWith(prefix)).reduce((s, t) => s + t.amount, 0);
    });
    return { ...c, monthly, avg: Math.round(c.total / activeMonths) };
  });

  const byAccount = accounts
    .map((a) => {
      let inAmt = 0;
      let outAmt = 0;
      for (const t of rows) {
        if (t.account_id === a.id) {
          if (t.type === "income" || (t.type === "adjust" && t.amount > 0)) inAmt += Math.abs(t.amount);
          else outAmt += Math.abs(t.amount);
        }
        if (t.to_account_id === a.id && t.type === "transfer") inAmt += t.to_amount ?? t.amount;
      }
      return { accountId: a.id, name: a.name, in: inAmt, out: outAmt };
    })
    .filter((a) => a.in || a.out)
    .sort((a, b) => b.out - a.out);

  const summary = summarize(rows, categories, people, currency, accounts);
  // "Gasto" = gastos registrados + lo que salió sin registrar (igual que en el Resumen)
  const spent = (m: MonthRow) => m.expense + m.untracked;
  const max = months.reduce((best, m) => (spent(m) > (best ? spent(best) : 0) ? m : best), null as MonthRow | null);
  return { year, currency, months, totals, averages, categories: cats, byAccount, byPerson: summary.byPerson, topMonth: max?.month ?? null };
}

/**
 * "Tienen en total" (UI-27): suma de los saldos de las cuentas de plata (efectivo, bancos, billeteras, ahorro, bonos),
 * con el saldo inicial. Sin tarjetas, deudas ni préstamos. Las cuentas en otra moneda se avisan aparte.
 */
export function moneyOnHand(balances: Array<{ account: Pick<Account, "kind" | "currency">; balance: number }>, currency: string): { total: number; otherCurrencies: string[] } {
  const cash = balances.filter((b) => CASH_KINDS.includes(b.account.kind));
  const total = cash.filter((b) => b.account.currency === currency).reduce((s, b) => s + b.balance, 0);
  const otherCurrencies = Array.from(new Set(cash.filter((b) => b.account.currency !== currency).map((b) => b.account.currency)));
  return { total, otherCurrencies };
}
