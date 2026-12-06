import type { Queryable } from '../../db.js';
import { EVENT_COLUMNS, mapEventRow, type EventRow } from './queries.js';

/** Evento pelo id restrito ao dono. `forUpdate` tranca a linha (use dentro de transação). */
export async function findEventOwnedBy(
  q: Queryable,
  id: string,
  organizerId: string,
  forUpdate = false,
): Promise<EventRow | null> {
  const res = await q.query(
    `SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1 AND e.organizer_id = $2${forUpdate ? ' FOR UPDATE' : ''}`,
    [id, organizerId],
  );
  return res.rows[0] ? mapEventRow(res.rows[0]) : null;
}
