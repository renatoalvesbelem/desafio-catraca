import { withTransaction } from '../../db.js';

export type CancelResult =
  | { ok: true; refunded: number; cancelled: number }
  | { ok: false; error: 'not_found' | 'not_published' };

/**
 * Cancela um evento publicado (R11) numa única transação. Usa o mesmo lock de compra e edição
 * (`SELECT ... FOR UPDATE` no evento), então nenhuma compra entra depois do cancelamento.
 * Ingressos confirmados viram `refunded`; pendentes viram `cancelled` (respostas tardias do
 * gateway são ignoradas porque `applyGatewayResponse` só altera `pending`).
 */
export async function cancelEvent(eventId: string, organizerId: string): Promise<CancelResult> {
  return withTransaction<CancelResult>(async (client) => {
    const ev = await client.query<{ status: string }>(
      `SELECT status FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`,
      [eventId, organizerId],
    );
    if (!ev.rows[0]) return { ok: false, error: 'not_found' };
    if (ev.rows[0].status !== 'published') return { ok: false, error: 'not_published' };

    await client.query(
      `UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1`,
      [eventId],
    );
    const refunded = await client.query(
      `UPDATE tickets SET status = 'refunded', updated_at = now() WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId],
    );
    const cancelled = await client.query(
      `UPDATE tickets SET status = 'cancelled', updated_at = now() WHERE event_id = $1 AND status = 'pending'`,
      [eventId],
    );
    return { ok: true, refunded: refunded.rowCount ?? 0, cancelled: cancelled.rowCount ?? 0 };
  });
}
