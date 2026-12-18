/** Ayudantes comunes de las páginas: contexto de la persona, libro elegido, aviso y hoja de registro. */
import type { Context } from "hono";
import type { Book, PersonContext } from "../domain/types";
import { defaultBook, loadContext, rankedCategories } from "../services/context";
import { RegisterForm } from "./components/tx";
import type { Flash } from "./components/ui";
import { id } from "./forms";
import type { WebEnv } from "./app";

export interface PageCtx {
  ctx: PersonContext;
  today: string;
  flash: Flash;
}

export async function pageCtx(c: Context<WebEnv>): Promise<PageCtx> {
  const app = c.get("app");
  const ctx = await loadContext(app.repos, c.get("person"));
  return { ctx, today: app.clock.today(), flash: { ok: c.req.query("ok") ?? null, err: c.req.query("err") ?? null } };
}

/** Libro pedido en ?libro= (solo si la persona lo puede ver) o su libro por defecto. */
export function chosenBook(c: Context<WebEnv>, ctx: PersonContext): Book | undefined {
  const wanted = id(c.req.query("libro"));
  return ctx.books.find((b) => b.id === wanted) ?? defaultBook(ctx);
}

/** Categorías ordenadas por uso para el formulario de registro. */
export async function formCategories(c: Context<WebEnv>, ctx: PersonContext, book: Book | undefined) {
  const app = c.get("app");
  if (!book) return { expense: [], income: [] };
  const [expense, income] = await Promise.all([
    rankedCategories(app, ctx, book.id, "expense"),
    rankedCategories(app, ctx, book.id, "income"),
  ]);
  return { expense, income };
}

/** Formulario de la hoja "Registrar" que se abre desde el botón flotante (UI-5). */
export async function registerSheet(c: Context<WebEnv>, p: PageCtx, book: Book | undefined, back: string) {
  if (!p.ctx.books.length) return undefined;
  return (
    <RegisterForm
      ctx={p.ctx}
      book={book}
      categories={await formCategories(c, p.ctx, book)}
      today={p.today}
      action={`/movimientos?volver=${encodeURIComponent(back)}`}
      idPrefix="sheet"
    />
  );
}
