import type { Queryable } from '../../db.js';
import { availableSeatsSql } from '../../domain/seats.js';

export type EventStatus = 'draft' | 'published' | 'cancelled';

export interface EventRow {
  id: string;
  organizerId: string;
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  createdAt: Date;
  publishedAt: Date | null;
  cancelledAt: Date | null;
}

export const EVENT_COLUMNS = `e.id, e.organizer_id, e.name, e.starts_at, e.venue, e.capacity, e.price_cents,
  e.status, e.created_at, e.published_at, e.cancelled_at`;

/** Converte uma linha do banco (snake_case) em `EventRow`. */
export function mapEventRow(r: Record<string, any>): EventRow {
  return {
    id: r.id,
    organizerId: r.organizer_id,
    name: r.name,
    startsAt: r.starts_at,
    venue: r.venue,
    capacity: Number(r.capacity),
    priceCents: Number(r.price_cents),
    status: r.status,
    createdAt: r.created_at,
    publishedAt: r.published_at ?? null,
    cancelledAt: r.cancelled_at ?? null,
  };
}

/** Busca por id, sem filtro de dono (usado por F03/F04). */
export async function findEventById(q: Queryable, id: string): Promise<EventRow | null> {
  const res = await q.query(`SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1`, [id]);
  return res.rows[0] ? mapEventRow(res.rows[0]) : null;
}

/** Eventos `published`, por data, com vagas disponíveis (vitrine e API de parceiros). */
export async function listOnSaleEvents(q: Queryable): Promise<Array<EventRow & { availableSeats: number }>> {
  const res = await q.query(
    `SELECT ${EVENT_COLUMNS}, ${availableSeatsSql('e')} AS available_seats
       FROM events e
      WHERE e.status = 'published'
      ORDER BY e.starts_at, e.id`,
  );
  return res.rows.map((r) => ({ ...mapEventRow(r), availableSeats: Number(r.available_seats) }));
}

/** Eventos de um organizador (todos os status), do mais recente para o mais antigo. */
export async function listEventsByOrganizer(q: Queryable, organizerId: string): Promise<EventRow[]> {
  const res = await q.query(
    `SELECT ${EVENT_COLUMNS} FROM events e WHERE e.organizer_id = $1 ORDER BY e.starts_at DESC, e.id`,
    [organizerId],
  );
  return res.rows.map(mapEventRow);
}
