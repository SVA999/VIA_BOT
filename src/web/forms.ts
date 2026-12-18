/** Validación de lo que llega por formularios y URLs (validar en el borde, reglas en el centro). */
import { isValidAmount, parseAmountToken } from "../domain/money";
import { norm } from "../domain/text";

/** Monto escrito ("45.000", "1,5 millones", "-200.000" si se permite signo). null si no es válido. */
export function parseMoney(v: unknown, opts: { allowNegative?: boolean; allowZero?: boolean } = {}): number | null {
  const raw = String(v ?? "").trim();
  const negative = raw.startsWith("-");
  const s = norm(raw).replace(/\s+/g, "").replace(/^-/, "");
  if (!s) return null;
  if (s === "0") return opts.allowZero ? 0 : null;
  const r = parseAmountToken(s);
  if (!r || !isValidAmount(r.minor)) return null;
  if (negative && !opts.allowNegative) return null;
  return negative ? -r.minor : r.minor;
}

/** Entero positivo seguro (ids). */
export function id(v: unknown): number | null {
  const n = Number(v);
  return v !== undefined && v !== null && v !== "" && Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Fecha YYYY-MM-DD, no futura y no absurda. */
export function validDate(v: unknown, today: string): string | null {
  const s = String(v ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= "2000-01-01" && s <= today && !Number.isNaN(Date.parse(s)) ? s : null;
}

/** Texto de una línea, sin caracteres de control, recortado. */
export function text(v: unknown, max: number): string {
  return String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

export function isMonthKey(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export function isYear(v: unknown): boolean {
  const n = Number(v);
  return Number.isInteger(n) && n >= 2000 && n <= 2100;
}

/** Solo rutas internas ("/reportes?..."): evita redirecciones abiertas a otros sitios. */
export function safePath(v: unknown, fallback = "/"): string {
  const s = String(v ?? "");
  return /^\/(?!\/)[\w\-/?=&%.]*$/.test(s) ? s : fallback;
}

/** Arma una URL interna con parámetros, omitiendo los vacíos. */
export function href(path: string, params: Record<string, string | number | null | undefined> = {}): string {
  const p = new URLSearchParams();
  for (const [k, val] of Object.entries(params)) if (val !== undefined && val !== null && val !== "") p.set(k, String(val));
  const qs = p.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Redirección con aviso: ok = éxito, err = error (UI-11). */
export function withFlash(path: string, kind: "ok" | "err", message: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(message)}`;
}
