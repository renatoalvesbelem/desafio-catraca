import type { Queryable } from '../db.js';

/** Status que ocupam vaga (R05). */
export const OCCUPYING_STATUSES = ['pending', 'confirmed'] as const;

/**
 * Vagas ocupadas do evento. `q` pode ser o pool ou o client da transação que já trancou o evento.
 */
export async function occupiedSeats(q: Queryable, eventId: string): Promise<number> {
  const res = await q.query<{ n: string }>(
    `SELECT count(*) AS n FROM tickets WHERE event_id = $1 AND status = ANY($2::text[])`,
    [eventId, [...OCCUPYING_STATUSES]],
  );
  return Number(res.rows[0].n);
}

/** Vagas disponíveis: lotação − ocupadas; zero em evento cancelado (R05). */
export function availableSeats(event: { capacity: number; status: string }, occupied: number): number {
  if (event.status === 'cancelled') return 0;
  return Math.max(0, event.capacity - occupied);
}

/**
 * Fragmento SQL para listagens: expressão com as vagas disponíveis de uma linha de `events`
 * com o alias informado (padrão `e`).
 */
export function availableSeatsSql(alias = 'e'): string {
  return `(CASE WHEN ${alias}.status = 'cancelled' THEN 0 ELSE GREATEST(0, ${alias}.capacity - (SELECT count(*) FROM tickets t WHERE t.event_id = ${alias}.id AND t.status IN ('pending', 'confirmed'))::int) END)`;
}
