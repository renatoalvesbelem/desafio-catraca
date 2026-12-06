import type { Queryable } from '../../db.js';
import type { TicketStatus } from './labels.js';

export interface TicketRow {
  id: string;
  eventId: string;
  code: string;
  buyerUserId: string | null;
  buyerEmail: string;
  channel: 'web' | 'partner';
  status: TicketStatus;
  priceCents: number;
  checkedInAt: Date | null;
  createdAt: Date;
}

export const TICKET_COLUMNS = `t.id, t.event_id, t.code, t.buyer_user_id, t.buyer_email, t.channel, t.status,
  t.price_cents, t.checked_in_at, t.created_at`;

export function mapTicketRow(r: Record<string, any>): TicketRow {
  return {
    id: r.id,
    eventId: r.event_id,
    code: r.code,
    buyerUserId: r.buyer_user_id ?? null,
    buyerEmail: r.buyer_email,
    channel: r.channel,
    status: r.status,
    priceCents: Number(r.price_cents),
    checkedInAt: r.checked_in_at ?? null,
    createdAt: r.created_at,
  };
}

export async function getTicketById(q: Queryable, id: string): Promise<TicketRow | null> {
  const res = await q.query(`SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.id = $1`, [id]);
  return res.rows[0] ? mapTicketRow(res.rows[0]) : null;
}

/** Ingresso pelo código dentro de um evento (usado pelo check-in, F05). */
export async function findTicketByCodeForEvent(q: Queryable, code: string, eventId: string): Promise<TicketRow | null> {
  const res = await q.query(`SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.code = $1 AND t.event_id = $2`, [
    code,
    eventId,
  ]);
  return res.rows[0] ? mapTicketRow(res.rows[0]) : null;
}

export interface UserTicketRow extends TicketRow {
  eventName: string;
  eventStartsAt: Date;
}

/** Ingressos do participante, mais recentes primeiro, com nome e data do evento. */
export async function listTicketsByUser(q: Queryable, userId: string): Promise<UserTicketRow[]> {
  const res = await q.query(
    `SELECT ${TICKET_COLUMNS}, e.name AS event_name, e.starts_at AS event_starts_at
       FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE t.buyer_user_id = $1
      ORDER BY t.created_at DESC, t.id`,
    [userId],
  );
  return res.rows.map((r) => ({ ...mapTicketRow(r), eventName: r.event_name, eventStartsAt: r.event_starts_at }));
}
