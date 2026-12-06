import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { pool } from '../src/db.js';
import { toInputValue } from '../src/domain/dates.js';
import { processDuePayments, stopGatewayWorker } from '../src/features/purchase/gateway.js';
import { purchaseTicket } from '../src/features/purchase/service.js';
import {
  createEvent,
  createTicket,
  loggedInSeed,
  resetDb,
  startTestApp,
  userIdByEmail,
  SEED,
  type HttpClient,
  type TestApp,
} from './helpers.js';

let app: TestApp;
const OK = '4000000000000001';
const PENDING_THEN_DECLINED = '4000000000000004';

before(async () => {
  app = await startTestApp();
});
after(async () => {
  await stopGatewayWorker();
  await app.close();
});
beforeEach(async () => {
  await resetDb();
});

const METRICS = ['confirmed', 'pending', 'checkins', 'available', 'revenue', 'refunded'] as const;
type Metrics = Record<(typeof METRICS)[number], string>;

/** Lê os `data-metric` da página de gestão. */
async function panel(client: HttpClient, eventId: string): Promise<Metrics> {
  const res = await client.get(`/organizador/eventos/${eventId}`);
  assert.equal(res.status, 200);
  const out = {} as Metrics;
  for (const m of METRICS) {
    const found = new RegExp(`data-metric="${m}">([^<]*)<`).exec(res.body);
    assert.ok(found, `métrica ${m} ausente`);
    out[m] = found[1];
  }
  return out;
}

const buy = (eventId: string, cardNumber = OK, buyerEmail = 'a@example.com') =>
  purchaseTicket({ eventId, buyerEmail, cardNumber, channel: 'web' });

async function settleAll(): Promise<void> {
  await pool.query(`UPDATE payments SET respond_at = now() WHERE processed_at IS NULL`);
  await processDuePayments();
}

async function newEvent(over: { capacity?: number; priceCents?: number } = {}) {
  const ev = await createEvent({ organizerId: await userIdByEmail(SEED.organizerA.email), ...over });
  return { ev, a: await loggedInSeed(app, 'organizerA') };
}

describe('F07 painel do evento', () => {
  it('mostra os rótulos exatos e zeros num evento sem ingressos', async () => {
    const { ev, a } = await newEvent({ capacity: 2 });
    const res = await a.get(`/organizador/eventos/${ev.id}`);
    for (const label of ['Painel', 'Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados']) {
      assert.match(res.body, new RegExp(`>${label}<`));
    }
    assert.deepEqual(await panel(a, ev.id), {
      confirmed: '0',
      pending: '0',
      checkins: '0',
      available: '2',
      revenue: 'R$ 0,00',
      refunded: '0',
    });
  });

  it('cenário do brief: troca de preço não altera ingressos antigos (R$ 350,00)', async () => {
    const { ev, a } = await newEvent({ capacity: 2, priceCents: 10000 });
    await buy(ev.id);
    await buy(ev.id, OK, 'b@example.com');
    await settleAll();
    const mid = await panel(a, ev.id);
    assert.equal(mid.revenue, 'R$ 200,00');
    assert.equal(mid.available, '0');

    const edit = await a.post(`/organizador/eventos/${ev.id}/editar`, {
      name: ev.name,
      startsAt: toInputValue(ev.starts_at),
      venue: ev.venue,
      capacity: '3',
      price: '150,00',
    });
    assert.equal(edit.status, 302);
    await buy(ev.id, OK, 'c@example.com');
    await settleAll();
    assert.deepEqual(await panel(a, ev.id), {
      confirmed: '3',
      pending: '0',
      checkins: '0',
      available: '0',
      revenue: 'R$ 350,00',
      refunded: '0',
    });
  });

  it('pendente conta em Pendentes e ocupa vaga; recusado libera a vaga e não conta', async () => {
    const { ev, a } = await newEvent({ capacity: 2 });
    await buy(ev.id, PENDING_THEN_DECLINED);
    await buy(ev.id, OK, 'b@example.com');
    let p = await panel(a, ev.id);
    assert.equal(p.pending, '2');
    assert.equal(p.available, '0');
    assert.equal(p.revenue, 'R$ 0,00');

    // o gateway recusa o cartão ...0004 e aprova o ...0001
    await settleAll();
    p = await panel(a, ev.id);
    assert.equal(p.pending, '0');
    assert.equal(p.confirmed, '1');
    assert.equal(p.available, '1');
  });

  it('check-in de confirmado conta em Check-ins e continua em Confirmados', async () => {
    const { ev, a } = await newEvent({ capacity: 3 });
    await createTicket({ eventId: ev.id, status: 'confirmed', checkedIn: true });
    await createTicket({ eventId: ev.id, status: 'confirmed' });
    const p = await panel(a, ev.id);
    assert.equal(p.checkins, '1');
    assert.equal(p.confirmed, '2');
    assert.equal(p.revenue, 'R$ 200,00');
  });

  it('evento cancelado com estornados: Confirmados 0, Vagas 0, Receita R$ 0,00', async () => {
    const { ev, a } = await newEvent({ capacity: 5 });
    await createTicket({ eventId: ev.id, status: 'confirmed' });
    await createTicket({ eventId: ev.id, status: 'confirmed', checkedIn: true });
    await createTicket({ eventId: ev.id, status: 'confirmed' });
    await pool.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [ev.id]);
    await pool.query(`UPDATE tickets SET status = 'refunded' WHERE event_id = $1 AND status = 'confirmed'`, [ev.id]);
    assert.deepEqual(await panel(a, ev.id), {
      confirmed: '0',
      pending: '0',
      checkins: '0',
      available: '0',
      revenue: 'R$ 0,00',
      refunded: '3',
    });
  });

  it('organizador B recebe 404 sem métricas', async () => {
    const { ev } = await newEvent();
    const b = await loggedInSeed(app, 'organizerB');
    const res = await b.get(`/organizador/eventos/${ev.id}`);
    assert.equal(res.status, 404);
    assert.doesNotMatch(res.body, /data-metric/);
  });
});
