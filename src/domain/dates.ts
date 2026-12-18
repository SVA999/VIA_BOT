/** Fechas en hora local (Colombia, UTC-5 por defecto). Todas como "YYYY-MM-DD". */

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export function localNow(offsetHours: number, now = new Date()): Date {
  // Fecha "falsa" en UTC cuyos campos UTC son la hora local.
  return new Date(now.getTime() + offsetHours * 3_600_000);
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayLocal(offsetHours: number, now = new Date()): string {
  return isoDate(localNow(offsetHours, now));
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDate(d);
}

export interface Range {
  from: string; // inclusive
  to: string; // inclusive
  label: string;
}

export function dayRange(today: string, offset = 0): Range {
  const d = addDays(today, offset);
  return { from: d, to: d, label: offset === 0 ? "Hoy" : offset === -1 ? "Ayer" : prettyDate(d) };
}

/** Semana lunes-domingo */
export function weekRange(today: string, offset = 0): Range {
  const d = new Date(`${today}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // lunes = 0
  const monday = addDays(today, -dow + offset * 7);
  const sunday = addDays(monday, 6);
  const label = offset === 0 ? "Esta semana" : offset === -1 ? "Semana pasada" : `Semana del ${prettyDate(monday)}`;
  return { from: monday, to: sunday, label };
}

export function monthRange(today: string, offset = 0): Range {
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + offset, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  const name = MONTHS[first.getUTCMonth()];
  return {
    from: isoDate(first),
    to: isoDate(last),
    label: `${name[0].toUpperCase()}${name.slice(1)} ${first.getUTCFullYear()}`,
  };
}

/** "YYYY-MM" -> rango del mes */
export function monthFromKey(key: string): Range {
  return monthRange(`${key}-01`, 0);
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function prettyDate(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}

export function relativeDay(iso: string, today: string): string {
  if (iso === today) return "hoy";
  if (iso === addDays(today, -1)) return "ayer";
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${prettyDate(iso)}`;
}

/**
 * Busca una fecha en palabras: "hoy", "ayer", "anteayer", "antier", "15/12", "15-12-2026", "el lunes".
 * Devuelve la fecha y el índice de los tokens usados.
 */
export function parseDateWords(tokens: string[], today: string): { date: string; used: number[] } | null {
  const weekdays = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "hoy") return { date: today, used: [i] };
    if (t === "ayer") return { date: addDays(today, -1), used: [i] };
    if (t === "anteayer" || t === "antier") return { date: addDays(today, -2), used: [i] };
    const m = t.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
    if (m) {
      const day = Number(m[1]);
      const month = Number(m[2]);
      let year = m[3] ? Number(m[3]) : Number(today.slice(0, 4));
      if (year < 100) year += 2000;
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        let iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        // sin año y en el futuro -> año pasado
        if (!m[3] && iso > today) iso = `${year - 1}${iso.slice(4)}`;
        return { date: iso, used: [i] };
      }
    }
    const wd = weekdays.indexOf(t);
    if (wd >= 0) {
      const todayDow = new Date(`${today}T00:00:00Z`).getUTCDay();
      let diff = todayDow - wd;
      if (diff <= 0) diff += 7; // el último <día> pasado
      const used = i > 0 && tokens[i - 1] === "el" ? [i - 1, i] : [i];
      return { date: addDays(today, -diff), used };
    }
  }
  return null;
}
