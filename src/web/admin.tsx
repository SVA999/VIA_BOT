import type { FC } from "hono/jsx";
import type { Account, Book, Category, Household, Person } from "../types";
import { formatMoney } from "../util/money";
import { Flash, Layout } from "./ui";

export const KIND_LABEL: Record<Account["kind"], string> = {
  cash: "Efectivo",
  bank: "Banco (débito / ahorros)",
  wallet: "Billetera (Nequi, Daviplata)",
  savings: "Ahorro",
  credit: "Tarjeta de crédito",
  debt: "Deuda (crédito, moto…)",
  receivable: "Me deben (préstamo dado)",
  other: "Otra",
};

export interface AdminProps {
  me: Person;
  people: Person[];
  households: Household[];
  members: Array<{ household_id: number; person_id: number }>;
  books: Book[];
  ai: { calls: number; input_tokens: number; output_tokens: number; photos: number; other_calls: number } | null;
  aiCostUsd: number;
  aiProvider: string;
  invite?: { name: string; link: string } | null;
  flash?: string | null;
}

export const AdminHome: FC<AdminProps> = (p) => {
  const bookOf = (b: Book) =>
    b.kind === "personal" ? `👤 ${p.people.find((x) => x.id === b.owner_person_id)?.name ?? "?"}` : `🏠 ${b.name}`;
  return (
    <Layout title="Administrar" person={p.me} active="admin">
      <Flash msg={p.flash} />
      {p.invite ? (
        <div class="flash">
          ✉️ Invitación para <b>{p.invite.name}</b>. Reenvíale este enlace (sirve 7 días, una sola vez):
          <br />
          <code>{p.invite.link}</code>
        </div>
      ) : null}

      <h1>Administrar</h1>

      {/* ── Personas ── */}
      <div class="card">
        <h2>👥 Personas</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Nombre</th><th>Telegram</th><th>Recordatorio</th><th>Libro por defecto</th><th></th></tr>
            </thead>
            <tbody>
              {p.people.map((person) => (
                <tr>
                  <td>
                    <b>{person.name}</b> {person.is_admin ? <span class="tag">admin</span> : null}{" "}
                    {person.active ? null : <span class="tag">inactivo</span>}
                    {person.aliases ? <div class="small muted">También: {person.aliases}</div> : null}
                  </td>
                  <td class="small">{person.telegram_id ? "✅ Conectado" : "⏳ Sin conectar"}</td>
                  <td class="small">{person.reminder_enabled ? `${person.reminder_hour}:00` : "Apagado"}</td>
                  <td class="small">{(() => { const b = p.books.find((bb) => bb.id === person.default_book_id); return b ? bookOf(b) : "—"; })()}</td>
                  <td class="num">
                    <details>
                      <summary class="btn ghost" style="padding:4px 10px;font-size:13px">Editar</summary>
                      <form method="post" action={`/admin/personas/${person.id}`} class="form-grid" style="text-align:left;min-width:280px">
                        <div><label>Nombre</label><input name="name" value={person.name} required /></div>
                        <div><label>Otros nombres (coma)</label><input name="aliases" value={person.aliases} placeholder="mamá,ma" /></div>
                        <div>
                          <label>Recordatorio</label>
                          <select name="reminder_hour">
                            <option value="off" selected={!person.reminder_enabled}>Apagado</option>
                            {Array.from({ length: 24 }, (_, h) => (
                              <option value={String(h)} selected={Boolean(person.reminder_enabled) && person.reminder_hour === h}>{h}:00</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label>Libro por defecto</label>
                          <select name="default_book_id">
                            {p.books
                              .filter((b) =>
                                b.kind === "personal"
                                  ? b.owner_person_id === person.id
                                  : p.members.some((m) => m.household_id === b.household_id && m.person_id === person.id),
                              )
                              .map((b) => <option value={String(b.id)} selected={person.default_book_id === b.id}>{bookOf(b)}</option>)}
                          </select>
                        </div>
                        <div><label><input type="checkbox" name="weekly_summary" checked={Boolean(person.weekly_summary)} /> Resumen semanal y mensual</label></div>
                        <div><label><input type="checkbox" name="is_admin" checked={Boolean(person.is_admin)} disabled={person.id === p.me.id} /> Administrador</label></div>
                        <div><label><input type="checkbox" name="active" checked={Boolean(person.active)} disabled={person.id === p.me.id} /> Activo</label></div>
                        <div><button type="submit">Guardar</button></div>
                      </form>
                      {person.telegram_id ? null : (
                        <form method="post" action={`/admin/personas/${person.id}/invitacion`} style="margin-top:8px;text-align:left">
                          <button type="submit" class="ghost small">✉️ Generar enlace de invitación</button>
                        </form>
                      )}
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details style="margin-top:14px">
          <summary>➕ Agregar persona</summary>
          <form method="post" action="/admin/personas" class="form-grid">
            <div><label>Nombre</label><input name="name" required placeholder="Mamá" /></div>
            <div><label>Otros nombres (coma)</label><input name="aliases" placeholder="mama,ma" /></div>
            <div>
              <label>Agregar al hogar</label>
              <select name="household_id">
                <option value="">— Solo personal —</option>
                {p.households.map((h) => <option value={String(h.id)}>{h.name}</option>)}
              </select>
            </div>
            <div><button type="submit">Crear e invitar</button></div>
          </form>
          <p class="small muted">Cada persona tiene su libro personal (privado). Si la agregas a un hogar, también ve y registra en el libro compartido.</p>
        </details>
      </div>

      {/* ── Hogares ── */}
      <div class="card">
        <h2>🏠 Hogares</h2>
        {p.households.length === 0 ? <p class="muted">Todavía no hay hogares.</p> : null}
        {p.households.map((h) => {
          const memberIds = p.members.filter((m) => m.household_id === h.id).map((m) => m.person_id);
          const book = p.books.find((b) => b.household_id === h.id);
          return (
            <div style="border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:10px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                <b style="font-size:18px">{h.name}</b>
                {book ? <a class="btn ghost small" style="padding:5px 10px;font-size:13px" href={`/admin/libros/${book.id}`}>Cuentas y categorías →</a> : null}
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">
                {memberIds.map((pid) => (
                  <details class="chip" style="padding:5px 12px">
                    <summary>{p.people.find((x) => x.id === pid)?.name} <span style="color:var(--red)">✕</span></summary>
                    <form method="post" action={`/admin/hogares/${h.id}/quitar/${pid}`} style="margin-top:6px">
                      <button type="submit" class="danger small">Quitar del hogar (sus registros se conservan)</button>
                    </form>
                  </details>
                ))}
                {memberIds.length === 0 ? <span class="muted small">Sin miembros</span> : null}
              </div>
              <form method="post" action={`/admin/hogares/${h.id}/miembros`} style="display:flex;gap:8px;max-width:420px">
                <select name="person_id">
                  {p.people.filter((x) => !memberIds.includes(x.id) && x.active).map((x) => <option value={String(x.id)}>{x.name}</option>)}
                </select>
                <button type="submit" class="ghost">Agregar</button>
              </form>
            </div>
          );
        })}
        <form method="post" action="/admin/hogares" style="display:flex;gap:8px;max-width:420px;margin-top:12px">
          <input name="name" required placeholder="Nombre del hogar (ej: Casa)" />
          <button type="submit">Crear hogar</button>
        </form>
      </div>

      {/* ── Libros personales ── */}
      <div class="card">
        <h2>📒 Libros personales</h2>
        <p class="small muted">Puedes configurar sus cuentas y categorías. Los movimientos personales solo los ve su dueño.</p>
        <div class="chips">
          {p.books.filter((b) => b.kind === "personal").map((b) => <a class="chip" href={`/admin/libros/${b.id}`}>{bookOf(b)}</a>)}
        </div>
      </div>

      {/* ── IA ── */}
      <div class="card">
        <h2>🤖 Uso de IA este mes</h2>
        <p class="small muted">Proveedor activo: <b>{p.aiProvider}</b></p>
        {p.ai && p.ai.calls > 0 ? (
          <p>
            {p.ai.calls} lecturas ({p.ai.photos} fotos)
            {p.ai.other_calls ? <span class="muted"> · {p.ai.other_calls} con Gemini (gratis)</span> : null}
            <br />
            Claude: {p.ai.input_tokens.toLocaleString("es-CO")} tokens de entrada · {p.ai.output_tokens.toLocaleString("es-CO")} de salida
            <br />
            Costo estimado: <b>US${p.aiCostUsd.toFixed(3)}</b> <span class="muted small">(≈ ${Math.round(p.aiCostUsd * 4000).toLocaleString("es-CO")} COP)</span>
          </p>
        ) : (
          <p class="muted">Sin uso de IA este mes.</p>
        )}
        <p class="small muted">La IA solo se usa con texto libre o fotos; los mensajes tipo "45000 mercado" no la usan.</p>
      </div>
    </Layout>
  );
};

export interface BookAdminProps {
  me: Person;
  book: Book;
  ownerName: string;
  accounts: Account[];
  categories: Category[];
  flash?: string | null;
}

const AccountFields: FC<{ a?: Account }> = ({ a }) => (
  <>
    <div><label>Nombre</label><input name="name" value={a?.name ?? ""} required placeholder="Nequi" /></div>
    <div>
      <label>Tipo</label>
      <select name="kind">
        {(Object.keys(KIND_LABEL) as Account["kind"][]).map((k) => <option value={k} selected={(a?.kind ?? "bank") === k}>{KIND_LABEL[k]}</option>)}
      </select>
    </div>
    <div>
      <label>Moneda</label>
      <select name="currency">
        {["COP", "USD", "EUR"].map((c) => <option value={c} selected={(a?.currency ?? "COP") === c}>{c}</option>)}
      </select>
    </div>
    <div><label>Saldo inicial</label><input name="opening_balance" inputmode="decimal" value={a ? String(a.opening_balance / 100).replace(".", ",") : "0"} /></div>
    <div><label>Otros nombres (coma)</label><input name="aliases" value={a?.aliases ?? ""} placeholder="nequi,neki" /></div>
    <div><label><input type="checkbox" name="is_default" checked={Boolean(a?.is_default)} /> Cuenta por defecto</label></div>
    {a ? <div><label><input type="checkbox" name="active" checked={Boolean(a.active)} /> Activa</label></div> : null}
  </>
);

const CategoryFields: FC<{ c?: Category }> = ({ c }) => (
  <>
    <div style="max-width:90px"><label>Emoji</label><input name="emoji" value={c?.emoji ?? ""} maxlength={4} /></div>
    <div><label>Nombre</label><input name="name" value={c?.name ?? ""} required /></div>
    <div>
      <label>Tipo</label>
      <select name="kind">
        <option value="expense" selected={(c?.kind ?? "expense") === "expense"}>Gasto</option>
        <option value="income" selected={c?.kind === "income"}>Ingreso</option>
      </select>
    </div>
    <div style="grid-column:span 2"><label>Palabras que la activan (coma)</label><input name="aliases" value={c?.aliases ?? ""} placeholder="mercado,d1,ara" /></div>
    <div><label>Orden</label><input name="sort" type="number" value={String(c?.sort ?? 50)} /></div>
    {c ? <div><label><input type="checkbox" name="active" checked={Boolean(c.active)} /> Activa</label></div> : null}
  </>
);

export const BookAdmin: FC<BookAdminProps> = (p) => (
  <Layout title={`Configurar ${p.book.name}`} person={p.me} active="admin">
    <Flash msg={p.flash} />
    <a href="/admin">← Administrar</a>
    <h1>{p.book.kind === "household" ? "🏠" : "👤"} {p.book.name}</h1>
    <p class="muted">{p.book.kind === "household" ? "Libro compartido del hogar" : `Libro personal de ${p.ownerName}`}</p>

    <div class="card">
      <h2>💳 Cuentas</h2>
      <p class="small muted">
        Saldo inicial = lo que había al empezar a usar la app (como tu "Base mes"). Para deudas usa un saldo negativo (ej: -7.000.000).
        Préstamos que hiciste: tipo "Me deben". Los gastos se descuentan de la cuenta elegida.
      </p>
      {p.accounts.map((a) => (
        <details style="border-bottom:1px solid var(--line);padding:8px 0">
          <summary>
            {a.active ? "" : "🚫 "}
            {a.name} <span class="tag">{KIND_LABEL[a.kind]}</span> {a.is_default ? <span class="tag">por defecto</span> : null}{" "}
            <span class="muted small">inicial {formatMoney(a.opening_balance, a.currency)}</span>
          </summary>
          <form method="post" action={`/admin/cuentas/${a.id}`} class="form-grid">
            <AccountFields a={a} />
            <div><button type="submit">Guardar</button></div>
          </form>
        </details>
      ))}
      <details style="margin-top:12px">
        <summary>➕ Agregar cuenta</summary>
        <form method="post" action={`/admin/libros/${p.book.id}/cuentas`} class="form-grid">
          <AccountFields />
          <div><button type="submit">Agregar</button></div>
        </form>
      </details>
    </div>

    <div class="card">
      <h2>🏷️ Categorías</h2>
      <p class="small muted">Las "palabras que la activan" permiten registrar sin IA: si alguien escribe "45000 d1", va a Mercado.</p>
      {p.categories.map((c) => (
        <details style="border-bottom:1px solid var(--line);padding:8px 0">
          <summary>
            {c.active ? "" : "🚫 "}
            {c.emoji} {c.name} <span class="tag">{c.kind === "income" ? "ingreso" : "gasto"}</span>{" "}
            <span class="muted small">{c.aliases.split(",").slice(0, 5).join(", ")}</span>
          </summary>
          <form method="post" action={`/admin/categorias/${c.id}`} class="form-grid">
            <CategoryFields c={c} />
            <div><button type="submit">Guardar</button></div>
          </form>
        </details>
      ))}
      <details style="margin-top:12px">
        <summary>➕ Agregar categoría</summary>
        <form method="post" action={`/admin/libros/${p.book.id}/categorias`} class="form-grid">
          <CategoryFields />
          <div><button type="submit">Agregar</button></div>
        </form>
      </details>
    </div>
  </Layout>
);
