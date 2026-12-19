/** Componentes base del panel (spec 005). Sin estilos ni scripts en línea (UI-25). */
import type { Child, FC } from "hono/jsx";
import type { Person } from "../../domain/types";

/** Ícono Lucide del sprite (ADR-0007). Decorativo: el significado lo da el texto al lado. */
export const Icon: FC<{ name: string; class?: string; label?: string }> = ({ name, class: cls, label }) => (
  <svg class={`icon ${cls ?? ""}`} aria-hidden={label ? undefined : "true"} role={label ? "img" : undefined} aria-label={label}>
    <use href={`/icons.svg#${name}`} />
  </svg>
);

export type NavKey = "inicio" | "movimientos" | "reportes" | "fijos" | "deudas" | "prestamos" | "admin" | "registrar";

const NAV: Array<{ key: NavKey; href: string; label: string; icon: string; admin?: boolean }> = [
  { key: "inicio", href: "/", label: "Resumen", icon: "layout-dashboard" },
  { key: "movimientos", href: "/movimientos", label: "Movimientos", icon: "arrow-left-right" },
  { key: "reportes", href: "/reportes", label: "Reportes", icon: "chart-column" },
  { key: "fijos", href: "/fijos", label: "Pagos fijos", icon: "repeat" },
  { key: "deudas", href: "/deudas", label: "Deudas", icon: "landmark" },
  { key: "prestamos", href: "/prestamos", label: "Préstamos", icon: "hand-coins" },
  { key: "admin", href: "/admin", label: "Administrar", icon: "settings", admin: true },
];

export interface Flash {
  ok?: string | null;
  err?: string | null;
}

export const Toasts: FC<{ flash?: Flash }> = ({ flash }) => {
  if (!flash?.ok && !flash?.err) return null;
  const item = (kind: "success" | "error", msg: string) => (
    <div class={`toast toast--${kind}`} role={kind === "error" ? "alert" : "status"}>
      <Icon name={kind === "error" ? "triangle-alert" : "circle-check"} />
      <p>{msg}</p>
      <button type="button" class="icon-btn" data-toast-close aria-label="Cerrar aviso">
        <Icon name="x" class="icon-sm" />
      </button>
    </div>
  );
  return (
    <div class="toasts" aria-live="polite">
      {flash.err ? item("error", flash.err) : null}
      {flash.ok ? item("success", flash.ok) : null}
    </div>
  );
};

export interface LayoutProps {
  title: string;
  /** texto corto en la barra superior (p. ej. "Diciembre 2026") */
  subtitle?: string;
  person?: Person | null;
  active?: NavKey;
  flash?: Flash;
  /** contenido de la hoja "Registrar" (si se pasa, el botón flotante la abre sin cambiar de página) */
  registerSheet?: Child;
  children?: Child;
}

export const Layout: FC<LayoutProps> = ({ title, subtitle, person, active, flash, registerSheet, children }) => (
  <html lang="es">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="robots" content="noindex" />
      <meta name="theme-color" content="#14532d" />
      <title>{`${title} · VIA`}</title>
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="stylesheet" href="/app.css" />
      <script src="/app.js" defer></script>
    </head>
    <body>
      <a class="skip-link" href="#main">Saltar al contenido</a>
      {person ? (
        <>
          <header class="topbar">
            <a class="icon-btn menu-toggle" href="#nav" data-menu-toggle aria-controls="nav" aria-expanded="false">
              <Icon name="menu" />
              <span class="sr-only">Abrir menú</span>
            </a>
            <a class="brand" href="/">VIA</a>
            <span class="topbar-title">{subtitle ?? title}</span>
            <div class="topbar-actions">
              <a class="btn btn-action" href="/registrar" data-open-register>
                <Icon name="plus" /> Registrar
              </a>
            </div>
          </header>
          <nav id="nav" class="sidebar" aria-label="Menú principal">
            <div class="sidebar-head">
              <a class="brand" href="/">VIA</a>
              <a class="icon-btn" href="#" data-menu-close aria-label="Cerrar menú">
                <Icon name="x" />
              </a>
            </div>
            <div class="nav">
              {NAV.filter((n) => !n.admin || person.is_admin).map((n) => (
                <a class="nav-link" href={n.href} aria-current={active === n.key ? "page" : undefined}>
                  <Icon name={n.icon} /> {n.label}
                </a>
              ))}
            </div>
            <div class="sidebar-foot">
              <div>{person.name}</div>
              <a href="/salir">Cerrar sesión</a>
            </div>
          </nav>
          <div class="scrim" data-menu-close></div>
        </>
      ) : null}
      <Toasts flash={flash} />
      <main id="main" tabindex={-1}>{children}</main>
      {person && active !== "registrar" ? (
        <a class="fab" href="/registrar" data-open-register>
          <Icon name="plus" />
          <span class="fab-label">Registrar</span>
          <span class="sr-only">Registrar gasto, ingreso o movimiento</span>
        </a>
      ) : null}
      {registerSheet ? (
        <dialog id="register-sheet" class="sheet" aria-labelledby="register-title">
          <div class="sheet-head">
            <h2 id="register-title">Registrar</h2>
            <button type="button" class="icon-btn" data-close-dialog aria-label="Cerrar">
              <Icon name="x" />
            </button>
          </div>
          <div class="sheet-body">{registerSheet}</div>
        </dialog>
      ) : null}
      <dialog id="confirm-dialog" class="confirm-dialog" aria-labelledby="confirm-title">
        <h2 id="confirm-title">¿Seguro?</h2>
        <p data-confirm-text></p>
        <div class="btn-row">
          <button type="button" class="btn btn-danger-solid" data-confirm-ok>Sí, continuar</button>
          <button type="button" class="btn" data-close-dialog>Cancelar</button>
        </div>
      </dialog>
    </body>
  </html>
);

export const PageHeader: FC<{ title: string; description?: string; children?: Child }> = ({ title, description, children }) => (
  <div class="page-header">
    <div>
      <h1>{title}</h1>
      {description ? <p>{description}</p> : null}
    </div>
    {children ? <div class="btn-row">{children}</div> : null}
  </div>
);

/** Estado vacío didáctico (UI-13). */
export const Empty: FC<{ icon?: string; title: string; text?: string; children?: Child }> = ({ icon = "inbox", title, text, children }) => (
  <div class="empty">
    <Icon name={icon} class="icon-lg" />
    <strong>{title}</strong>
    {text ? <span>{text}</span> : null}
    {children}
  </div>
);

/** Paginación (PAG-2, PAG-5). `hrefFor(p)` arma la URL conservando filtros. */
export const Pagination: FC<{ page: number; pages: number; total: number; noun: string; hrefFor: (p: number) => string }> = ({
  page, pages, total, noun, hrefFor,
}) =>
  pages <= 1 ? null : (
    <nav class="pagination" aria-label="Paginación">
      <a class="btn btn-sm" href={page > 1 ? hrefFor(page - 1) : undefined} aria-disabled={page <= 1 ? "true" : undefined} rel="prev">
        <Icon name="chevron-left" class="icon-sm" /> Anterior
      </a>
      <span class="pagination-info" aria-current="page">
        Página {page} de {pages}
        <br />
        <span class="small">{total} {noun}</span>
      </span>
      <a class="btn btn-sm" href={page < pages ? hrefFor(page + 1) : undefined} aria-disabled={page >= pages ? "true" : undefined} rel="next">
        Siguiente <Icon name="chevron-right" class="icon-sm" />
      </a>
    </nav>
  );

/** Sección plegable accesible (<details>), funciona sin JS. */
export const Disclosure: FC<{ title: string; icon?: string; open?: boolean; badge?: number; children?: Child }> = ({ title, icon, open, badge, children }) => (
  <details class="disclosure" open={open}>
    <summary>
      {icon ? <Icon name={icon} /> : null}
      {title}
      {badge ? <span class="badge">{badge}</span> : null}
      <Icon name="chevron-down" class="chev" />
    </summary>
    <div class="disclosure-body">{children}</div>
  </details>
);

/** Barra de porcentaje accesible: <progress> + texto (UI-21). */
export const Bar: FC<{ pct: number; tone?: "expense" | "income" | "debt" | "loan"; label: string; large?: boolean }> = ({ pct, tone, label, large }) => (
  <progress class={`bar ${tone ? `bar--${tone}` : ""} ${large ? "bar--lg" : ""}`} max={100} value={Math.max(0, Math.min(100, pct))} aria-label={label}>
    {pct}%
  </progress>
);
