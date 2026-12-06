import { withTransaction } from '../../db.js';
import { newId, newTicketCode } from '../../domain/ids.js';
import { occupiedSeats } from '../../domain/seats.js';
import { requestAuthorization } from './gateway.js';
import { mapTicketRow, TICKET_COLUMNS, type TicketRow } from './queries.js';

export type PurchaseInput = {
  eventId: string;
  buyerEmail: string;
  cardNumber: string;
  channel: 'web' | 'partner';
  buyerUserId?: string | null;
};

export type PurchaseResult =
  | { ok: true; ticket: TicketRow }
  | { ok: false; error: 'invalid_request' | 'event_not_available' | 'sold_out' };

const CARD_RE = /^\d{16}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Único caminho de compra (vitrine e API de parceiros). Serializa por evento com
 * `SELECT ... FOR UPDATE`, então a contagem de vagas nunca fica velha (R07).
 */
export async function purchaseTicket(input: PurchaseInput, _now: Date = new Date()): Promise<PurchaseResult> {
  if (typeof input.cardNumber !== 'string' || !CARD_RE.test(input.cardNumber)) {
    return { ok: false, error: 'invalid_request' };
  }
  if (typeof input.buyerEmail !== 'string' || !EMAIL_RE.test(input.buyerEmail)) {
    return { ok: false, error: 'invalid_request' };
  }

  return withTransaction<PurchaseResult>(async (client) => {
    const ev = await client.query<{ id: string; status: string; capacity: number; price_cents: number }>(
      `SELECT id, status, capacity, price_cents FROM events WHERE id = $1 FOR UPDATE`,
      [input.eventId],
    );
    const event = ev.rows[0];
    if (!event || event.status !== 'published') return { ok: false, error: 'event_not_available' };

    const occupied = await occupiedSeats(client, event.id);
    if (occupied >= Number(event.capacity)) return { ok: false, error: 'sold_out' };

    let row: Record<string, any> | undefined;
    for (let attempt = 1; !row; attempt++) {
      await client.query('SAVEPOINT ticket_insert');
      try {
        const ins = await client.query(
          `INSERT INTO tickets (id, event_id, code, buyer_user_id, buyer_email, channel, status, price_cents)
           VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
           RETURNING ${TICKET_COLUMNS.replace(/t\./g, '')}`,
          [
            newId('tkt'),
            event.id,
            newTicketCode(),
            input.buyerUserId ?? null,
            input.buyerEmail,
            input.channel,
            Number(event.price_cents),
          ],
        );
        row = ins.rows[0];
        await client.query('RELEASE SAVEPOINT ticket_insert');
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT ticket_insert');
        if ((err as { code?: string }).code !== '23505' || attempt >= 5) throw err;
      }
    }

    const ticket = mapTicketRow(row);
    await requestAuthorization(client, { ticketId: ticket.id, cardNumber: input.cardNumber });
    return { ok: true, ticket };
  });
}
