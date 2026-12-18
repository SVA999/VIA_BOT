import type { Child, FC } from "hono/jsx";
import type { Person } from "../types";

const CSS = `
:root{--bg:#f6f7f9;--card:#fff;--ink:#1d2433;--muted:#667085;--line:#e4e7ec;--accent:#2f6feb;
--red:#d92d20;--red-bg:#fef3f2;--green:#079455;--green-bg:#ecfdf3;--amber:#b54708;--amber-bg:#fffaeb;--radius:14px}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink);font-size:17px;line-height:1.45}
a{color:var(--accent);text-decoration:none}
header.top{background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5}
header.top .in{max-width:1000px;margin:0 auto;padding:10px 16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap}
header.top .brand{font-weight:700;font-size:18px;margin-right:auto;color:var(--ink)}
header.top nav a{padding:6px 10px;border-radius:999px;color:var(--ink)}
header.top nav a.on{background:var(--ink);color:#fff}
main{max-width:1000px;margin:0 auto;padding:16px}
h1{font-size:24px;margin:8px 0 12px}
h2{font-size:19px;margin:0 0 12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:16px;margin-bottom:16px}
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:16px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.show-sm{display:none}
@media(max-width:720px){.grid3{grid-template-columns:1fr}.grid2{grid-template-columns:1fr}body{font-size:16px}
.hide-sm{display:none}.show-sm{display:block}th,td{padding:9px 5px}}
.kpi{border-radius:var(--radius);padding:16px;border:1px solid var(--line);background:#fff}
.kpi .label{color:var(--muted);font-size:15px}
.kpi .value{font-size:30px;font-weight:750;letter-spacing:-.5px;margin-top:2px;font-variant-numeric:tabular-nums}
.kpi.red .value{color:var(--red)} .kpi.green .value{color:var(--green)}
.kpi.good{background:var(--green-bg);border-color:#abefc6} .kpi.bad{background:var(--red-bg);border-color:#fecdca}
.muted{color:var(--muted)} .small{font-size:14px}
.chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.chip{padding:7px 14px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:15px}
.chip.on{background:var(--ink);color:#fff;border-color:var(--ink)}
.monthnav{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.monthnav a{font-size:22px;padding:0 10px}
.monthnav strong{font-size:20px}
.bar-row{display:grid;grid-template-columns:minmax(120px,1.2fr) 2fr auto;gap:10px;align-items:center;padding:7px 0;border-bottom:1px solid var(--line)}
.bar-row:last-child{border-bottom:0}
.bar{height:14px;background:#eef2f6;border-radius:999px;overflow:hidden}
.bar>i{display:block;height:100%;background:var(--accent);border-radius:999px}
.bar.green>i{background:var(--green)}
.amount{font-variant-numeric:tabular-nums;font-weight:650;text-align:right;white-space:nowrap}
.neg{color:var(--red)} .pos{color:var(--green)}
table{width:100%;border-collapse:collapse;font-size:15px}
th,td{padding:9px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}
th{color:var(--muted);font-weight:600;font-size:13px;text-transform:uppercase;letter-spacing:.3px}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.table-wrap{overflow-x:auto}
form.inline{display:inline}
label{display:block;font-size:14px;color:var(--muted);margin-bottom:4px}
input,select{font:inherit;font-size:16px;padding:9px 10px;border:1px solid #d0d5dd;border-radius:10px;width:100%;background:#fff}
input[type=checkbox]{width:auto}
.form-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;align-items:end}
button,.btn{font:inherit;font-size:15px;padding:9px 16px;border-radius:10px;border:1px solid var(--ink);background:var(--ink);color:#fff;cursor:pointer;display:inline-block}
button.ghost,.btn.ghost{background:#fff;color:var(--ink);border-color:#d0d5dd}
button.danger{background:#fff;color:var(--red);border-color:#fecdca}
button.small{font-size:13px;padding:5px 10px}
details>summary{cursor:pointer;font-weight:600;list-style:none}
details>summary::-webkit-details-marker{display:none}
details[open]>summary{margin-bottom:12px}
.flash{padding:12px 14px;border-radius:12px;margin-bottom:14px;background:var(--green-bg);border:1px solid #abefc6}
.flash.warn{background:var(--amber-bg);border-color:#fedf89}
.tag{display:inline-block;padding:2px 8px;border-radius:999px;background:#eef2f6;font-size:12px;color:var(--muted)}
.empty{padding:28px;text-align:center;color:var(--muted)}
svg.days rect{fill:var(--accent)} svg.days rect.zero{fill:#e4e7ec}
code{background:#eef2f6;padding:2px 6px;border-radius:6px;font-size:14px;word-break:break-all}
`;

export const Layout: FC<{ title: string; person?: Person | null; active?: string; children?: Child }> = ({
  title, person, active, children,
}) => (
  <html lang="es">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex" />
      <title>{title} · GD Finanzas</title>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
    </head>
    <body>
      {person ? (
        <header class="top">
          <div class="in">
            <a class="brand" href="/">💰 GD Finanzas</a>
            <nav>
              <a class={active === "inicio" ? "on" : ""} href="/">Resumen</a>
              <a class={active === "movimientos" ? "on" : ""} href="/movimientos">Movimientos</a>
              <a class={active === "deudas" ? "on" : ""} href="/deudas">Deudas</a>
              {person.is_admin ? <a class={active === "admin" ? "on" : ""} href="/admin">Administrar</a> : null}
            </nav>
            <span class="muted small">{person.name} · <a href="/salir">Salir</a></span>
          </div>
        </header>
      ) : null}
      <main>{children}</main>
    </body>
  </html>
);

export const Flash: FC<{ msg?: string | null; warn?: boolean }> = ({ msg, warn }) =>
  msg ? <div class={`flash${warn ? " warn" : ""}`}>{msg}</div> : null;

export const Bar: FC<{ pct: number; green?: boolean }> = ({ pct, green }) => (
  <div class={`bar${green ? " green" : ""}`}>
    <i style={`width:${Math.max(pct > 0 ? 2 : 0, Math.min(100, pct))}%`} />
  </div>
);
