/** Paginación (spec 009). */
import type { Page } from "./types";

export const PAGE_SIZES = {
  movements: 20,
  debts: 10,
  admin: 15,
  chat: 10,
} as const;

/** Corrige cualquier página pedida (0, negativa, texto, fuera de rango) a la válida más cercana (PAG-3). */
export function clampPage(requested: unknown, total: number, pageSize: number): { page: number; pages: number; offset: number } {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const n = Math.floor(Number(requested));
  const page = Number.isFinite(n) ? Math.min(Math.max(1, n), pages) : 1;
  return { page, pages, offset: (page - 1) * pageSize };
}

/** Pagina una lista que ya está en memoria. */
export function paginate<T>(items: T[], requested: unknown, pageSize: number): Page<T> {
  const { page, pages, offset } = clampPage(requested, items.length, pageSize);
  return { items: items.slice(offset, offset + pageSize), total: items.length, page, pages, pageSize };
}
