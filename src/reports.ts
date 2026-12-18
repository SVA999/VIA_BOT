import type { Account, Book, Category, Person, Transaction } from "./types";
import { BALANCE_SQL, listTransactions } from "./db";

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

export interface Summary {
  currency: string;
  income: number;
  expense: number;
  /** ajustes de saldo negativos: plata que salió y no se registró */
  untracked: number;
  /** abonos a deudas (préstamos, moto…): salida real de plata */
  debtPayments: number;
  /** pagos de tarjetas de crédito (los gastos ya se contaron al comprar) */
  cardPayments: number;
  /** plata que prestaste */
  lent: number;
  /** plata que te devolvieron */
  repaid: number;
  /** préstamos que recibiste */
  borrowed: number;
  /** lo que queda = ingresos + te devolvieron − gastos − sin registrar − abonos − prestado */
  balance: number;
  count: number;
  byCategory: CategoryTotal[];
  incomeByCategory: CategoryTotal[];
  byPerson: PersonTotal[];
}

export function summarize(
  txs: Transaction[],
  categories: Category[],
  people: Person[],
  currency = "COP",
  accounts: Account[] = [],
): Summary {
  const rows = txs.filter((t) => t.currency === currency && !t.deleted_at);
  let income = 0;
  let expense = 0;
  let untracked = 0;
  let debtPayments = 0;
  let cardPayments = 0;
  let lent = 0;
  let repaid = 0;
  let borrowed = 0;
  const kindOf = (id: number | null) => accounts.find((a) => a.id === id)?.kind;
  const byCat = new Map<number | null, { total: number; count: number }>();
  const incCat = new Map<number | null, { total: number; count: number }>();
  const byPerson = new Map<number | null, number>();

  for (const t of rows) {
    if (t.type === "expense") {
      expense += t.amount;
      const c = byCat.get(t.category_id) ?? { total: 0, count: 0 };
      c.total += t.amount;
      c.count++;
      byCat.set(t.category_id, c);
      byPerson.set(t.person_id, (byPerson.get(t.person_id) ?? 0) + t.amount);
    } else if (t.type === "income") {
      income += t.amount;
      const c = incCat.get(t.category_id) ?? { total: 0, count: 0 };
      c.total += t.amount;
      c.count++;
      incCat.set(t.category_id, c);
    } else if (t.type === "adjust" && t.amount < 0) {
      untracked += -t.amount;
    } else if (t.type === "adjust" && t.amount > 0) {
      income += t.amount;
    } else if (t.type === "transfer") {
      const from = kindOf(t.account_id);
      const to = kindOf(t.to_account_id);
      const fromMoney = from !== undefined && from !== "debt" && from !== "receivable";
      const toMoney = to !== undefined && to !== "debt" && to !== "receivable" && to !== "credit";
      if (to === "debt" && fromMoney) debtPayments += t.amount;
      else if (to === "credit" && fromMoney) cardPayments += t.amount;
      else if (to === "receivable" && fromMoney) lent += t.amount;
      else if (from === "receivable" && toMoney) repaid += t.amount;
      else if (from === "debt" && toMoney) borrowed += t.amount;
    }
  }

  const catInfo = (id: number | null) => {
    const c = categories.find((cc) => cc.id === id);
    return { name: c?.name ?? "Sin categoría", emoji: c?.emoji ?? "❔" };
  };
  const toList = (m: Map<number | null, { total: number; count: number }>, base: number): CategoryTotal[] =>
    Array.from(m.entries())
      .map(([categoryId, v]) => ({
        categoryId,
        ...catInfo(categoryId),
        total: v.total,
        count: v.count,
        pct: base > 0 ? Math.round((v.total / base) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

  return {
    currency,
    income,
    expense,
    untracked,
    debtPayments,
    cardPayments,
    lent,
    repaid,
    borrowed,
    balance: income + repaid - expense - untracked - debtPayments - lent,
    count: rows.length,
    byCategory: toList(byCat, expense),
    incomeByCategory: toList(incCat, income),
    byPerson: Array.from(byPerson.entries())
      .map(([personId, total]) => ({
        personId,
        name: people.find((p) => p.id === personId)?.name ?? "—",
        total,
        pct: expense > 0 ? Math.round((total / expense) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total),
  };
}

export interface AccountBalance {
  account: Account;
  balance: number;
}

/**
 * Saldo de cada cuenta = base + ingresos − gastos ± movimientos ± ajustes.
 * Por defecto solo las cuentas con plata (efectivo, bancos, tarjetas…); las deudas y préstamos van en su sección.
 */
export async function accountBalances(db: D1Database, bookId: number, opts: { includeDebts?: boolean } = {}): Promise<AccountBalance[]> {
  const r = await db
    .prepare(
      `SELECT a.*, ${BALANCE_SQL} AS balance
       FROM accounts a WHERE a.book_id = ? AND a.active = 1
         ${opts.includeDebts ? "" : "AND a.kind NOT IN ('debt', 'receivable')"}
       ORDER BY a.sort, a.name`,
    )
    .bind(bookId)
    .all<Account & { balance: number }>();
  return (r.results ?? []).map((row) => ({ account: row, balance: row.balance }));
}

export async function bookSummary(
  db: D1Database,
  book: Book,
  categories: Category[],
  people: Person[],
  from: string,
  to: string,
  accounts: Account[] = [],
) {
  const txs = await listTransactions(db, { bookIds: [book.id], from, to });
  return {
    txs,
    summary: summarize(txs, categories.filter((c) => c.book_id === book.id), people, book.currency, accounts),
  };
}

/** Texto de comparación: "12% más que el mes pasado" */
export function compareText(current: number, previous: number, periodName: string): string | null {
  if (previous <= 0 || current <= 0) return null;
  const diff = Math.round(((current - previous) / previous) * 100);
  if (Math.abs(diff) < 3) return `Parecido a ${periodName}`;
  return diff > 0 ? `${diff}% más que ${periodName}` : `${-diff}% menos que ${periodName}`;
}
