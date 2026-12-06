import { pool, type Queryable } from '../../db.js';
import { findTicketByCodeForEvent } from '../purchase/queries.js';

export type CheckInResult = 'invalid' | 'event_cancelled' | 'not_confirmed' | 'already_used' | 'ok';

export const CHECKIN_MESSAGES: Record<CheckInResult, string> = {
  invalid: 'Ingresso inválido para este evento',
  event_cancelled: 'Evento cancelado',
  not_confirmed: 'Ingresso não confirmado',
  already_used: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
};

export interface CheckInOutcome {
  result: CheckInResult;
  message: string;
}

function outcome(result: CheckInResult): CheckInOutcome {
  return { result, message: CHECKIN_MESSAGES[result] };
}

/** Regra R10: a primeira condição verdadeira define a mensagem. O status do evento é lido do banco na hora. */
export async function checkIn(eventId: string, rawCode: string, q: Queryable = pool): Promise<CheckInOutcome> {
  const code = rawCode.trim().toUpperCase();

  const ticket = await findTicketByCodeForEvent(q, code, eventId);
  if (!ticket) return outcome('invalid');

  const ev = await q.query<{ status: string }>('SELECT status FROM events WHERE id = $1', [eventId]);
  if (ev.rows[0]?.status === 'cancelled') return outcome('event_cancelled');

  if (ticket.status !== 'confirmed') return outcome('not_confirmed');
  if (ticket.checkedInAt) return outcome('already_used');

  const upd = await q.query(
    `UPDATE tickets SET checked_in_at = now()
      WHERE id = $1 AND status = 'confirmed' AND checked_in_at IS NULL`,
    [ticket.id],
  );
  if (upd.rowCount === 1) return outcome('ok');
  return outcome('already_used');
}
