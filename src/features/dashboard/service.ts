import type { Queryable } from '../../db.js';
import { availableSeats } from '../../domain/seats.js';
import type { EventRow } from '../events/queries.js';

export interface Dashboard {
  confirmed: number;
  pending: number;
  checkins: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

/** Números do painel do evento (R12): uma consulta agregada sobre todos os canais. */
export async function getDashboard(
  q: Queryable,
  event: Pick<EventRow, 'id' | 'capacity' | 'status'>,
): Promise<Dashboard> {
  const res = await q.query<Record<string, string>>(
    `SELECT
       count(*) FILTER (WHERE status = 'confirmed')                               AS confirmed,
       count(*) FILTER (WHERE status = 'pending')                                 AS pending,
       count(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL) AS checkins,
       coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0)          AS revenue_cents,
       count(*) FILTER (WHERE status = 'refunded')                                AS refunded
     FROM tickets WHERE event_id = $1`,
    [event.id],
  );
  const r = res.rows[0];
  const confirmed = Number(r.confirmed);
  const pending = Number(r.pending);
  return {
    confirmed,
    pending,
    checkins: Number(r.checkins),
    availableSeats: availableSeats(event, confirmed + pending),
    revenueCents: Number(r.revenue_cents),
    refunded: Number(r.refunded),
  };
}
