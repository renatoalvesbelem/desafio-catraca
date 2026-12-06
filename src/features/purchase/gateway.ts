import type { Queryable } from '../../db.js';
import { withTransaction } from '../../db.js';
import { config } from '../../config.js';
import { newId } from '../../domain/ids.js';

export type GatewayOutcome = 'approved' | 'declined';

export interface GatewayDecision {
  outcome: GatewayOutcome;
  /** Atraso em ms, já multiplicado por `GATEWAY_DELAY_SCALE`. */
  delayMs: number;
}

const FAST: [number, number] = [2000, 4500];
const SLOW: [number, number] = [30000, 39000];

function between([min, max]: [number, number], rnd: () => number): number {
  return min + rnd() * (max - min);
}

/** Resultado e atraso pelo final do cartão (0001/0003 aprovam; 0003/0004 demoram). */
export function decide(cardNumber: string, rnd: () => number = Math.random): GatewayDecision {
  const last4 = cardNumber.slice(-4);
  let outcome: GatewayOutcome = 'declined';
  let range = FAST;
  if (last4 === '0001') outcome = 'approved';
  else if (last4 === '0003') {
    outcome = 'approved';
    range = SLOW;
  } else if (last4 === '0004') range = SLOW;
  return { outcome, delayMs: Math.round(between(range, rnd) * config.gatewayDelayScale) };
}

/** Registra o pedido ao gateway (só os 4 últimos dígitos do cartão). Use o client da transação da compra. */
export async function requestAuthorization(
  q: Queryable,
  req: { ticketId: string; cardNumber: string },
): Promise<void> {
  const d = decide(req.cardNumber);
  await q.query(
    `INSERT INTO payments (id, ticket_id, card_last4, outcome, respond_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [newId('pay'), req.ticketId, req.cardNumber.slice(-4), d.outcome, d.delayMs / 1000],
  );
}

/** Aplica a resposta do gateway só se o ingresso ainda está `pending` (R08, R11). Devolve se alterou. */
export async function applyGatewayResponse(q: Queryable, ticketId: string, outcome: GatewayOutcome): Promise<boolean> {
  const status = outcome === 'approved' ? 'confirmed' : 'declined';
  const res = await q.query(
    `UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1 AND status = 'pending'`,
    [ticketId, status],
  );
  return (res.rowCount ?? 0) > 0;
}

/** Processa pedidos vencidos e ainda não processados. Devolve quantos foram processados. */
export async function processDuePayments(): Promise<number> {
  return withTransaction(async (client) => {
    const due = await client.query<{ id: string; ticket_id: string; outcome: GatewayOutcome }>(
      `SELECT id, ticket_id, outcome FROM payments
        WHERE processed_at IS NULL AND respond_at <= now()
        ORDER BY respond_at LIMIT 50
        FOR UPDATE SKIP LOCKED`,
    );
    for (const p of due.rows) {
      await applyGatewayResponse(client, p.ticket_id, p.outcome);
      await client.query(`UPDATE payments SET processed_at = now() WHERE id = $1`, [p.id]);
    }
    return due.rows.length;
  });
}

let timer: NodeJS.Timeout | null = null;
let running = false;
let idle: Promise<void> = Promise.resolve();

export function startGatewayWorker(): void {
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    idle = processDuePayments()
      .then(() => undefined)
      .catch((err) => console.error('gateway worker:', err))
      .finally(() => {
        running = false;
      });
  }, config.gatewayPollMs);
}

/** Para o worker e espera a rodada em andamento terminar. */
export async function stopGatewayWorker(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  await idle;
}

