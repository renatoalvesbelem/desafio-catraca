/** O produto trabalha em America/Sao_Paulo, fixo em −03:00. */
const OFFSET_MS = -3 * 60 * 60 * 1000;

const pad = (n: number, len = 2) => String(n).padStart(len, '0');

/** Componentes de relógio em −03:00 de um instante. */
function parts(date: Date) {
  const d = new Date(date.getTime() + OFFSET_MS);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    s: d.getUTCSeconds(),
  };
}

/**
 * `"2026-12-05T21:00"` (valor de `<input type="datetime-local">`, opcionalmente com segundos)
 * interpretado em −03:00. Devolve `null` se o texto for inválido.
 */
export function parseLocalDateTime(input: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(input ?? '').trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1, 6).map(Number);
  const s = m[6] ? Number(m[6]) : 0;
  const utc = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d ||
    check.getUTCHours() !== h ||
    check.getUTCMinutes() !== mi ||
    s > 59
  ) {
    return null;
  }
  return new Date(utc - OFFSET_MS);
}

/** `2026-12-05T21:00:00-03:00` */
export function toIsoBrt(date: Date): string {
  const p = parts(date);
  return `${pad(p.y, 4)}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}-03:00`;
}

/** `05/12/2026 21:00` */
export function formatBrt(date: Date): string {
  const p = parts(date);
  return `${pad(p.d)}/${pad(p.mo)}/${pad(p.y, 4)} ${pad(p.h)}:${pad(p.mi)}`;
}

/** `2026-12-05T21:00` (valor para `<input type="datetime-local">`). */
export function toInputValue(date: Date): string {
  const p = parts(date);
  return `${pad(p.y, 4)}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}
