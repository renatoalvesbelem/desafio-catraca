import { parseLocalDateTime } from '../../domain/dates.js';
import { parseBRL } from '../../domain/money.js';

export interface EventInput {
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
}

export type EventValidation =
  | { ok: true; value: EventInput; errors: string[] }
  | { ok: false; value: null; errors: string[] };

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** Valida o corpo do formulário de evento (R01). `now` é injetável para testes. */
export function validateEventInput(body: Record<string, unknown> | undefined, now: Date = new Date()): EventValidation {
  const b = body ?? {};
  const errors: string[] = [];

  const name = str(b.name);
  const venue = str(b.venue);
  if (!name) errors.push('Informe o nome do evento');
  else if (name.length > 120) errors.push('O nome deve ter no máximo 120 caracteres');
  if (!venue) errors.push('Informe o local');
  else if (venue.length > 120) errors.push('O local deve ter no máximo 120 caracteres');

  const startsAt = parseLocalDateTime(str(b.startsAt));
  if (!startsAt || startsAt.getTime() <= now.getTime()) errors.push('A data de início precisa estar no futuro');

  const capRaw = str(b.capacity);
  const capacity = /^\d+$/.test(capRaw) ? Number(capRaw) : NaN;
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 2_000_000_000) {
    errors.push('Lotação deve ser um número inteiro maior ou igual a 1');
  }

  const priceCents = parseBRL(str(b.price));
  if (priceCents === null || priceCents <= 0 || priceCents > 2_000_000_000) {
    errors.push('Preço deve ser maior que zero');
  }

  if (errors.length > 0) return { ok: false, value: null, errors };
  return { ok: true, value: { name, startsAt: startsAt!, venue, capacity, priceCents: priceCents! }, errors: [] };
}
