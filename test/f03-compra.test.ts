import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { pool } from '../src/db.js';
import {
  applyGatewayResponse,
  decide,
  processDuePayments,
  startGatewayWorker,
  stopGatewayWorker,
} from '../src/features/purchase/gateway.js';
import { findTicketByCodeForEvent, getTicketById, listTicketsByUser } from '../src/features/purchase/queries.js';
import { purchaseTicket } from '../src/features/purchase/service.js';
import {
  createEvent,
  createOrganizer,
  createParticipant,
  createTicket,
  loggedInSeed,
  resetDb,
  startTestApp,
  userIdByEmail,
  SEED,
  type TestApp,
} from './helpers.js';

let app: TestApp;
const OK = '4000000000000001';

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

async function organizerId(): Promise<string> {
  return userIdByEmail(SEED.organizerA.email);
}

async function newEvent(over: { capacity?: number; priceCents?: number; status?: 'draft' | 'published' | 'cancelled' } = {}) {
  return createEvent({ organizerId: await organizerId(), ...over });
}

const buy = (eventId: string, cardNumber = OK, buyerEmail = 'a@example.com') =>
  purchaseTicket({ eventId, buyerEmail, cardNumber, channel: 'web' });

/** Faz todos os pedidos do gateway vencerem agora e processa. */
async function settleAll(): Promise<void> {
  await pool.query(`UPDATE payments SET respond_at = now() WHERE processed_at IS NULL`);
  await processDuePayments();
}

async function statusOf(id: string): Promise<string> {
  return (await getTicketById(pool, id))!.status;
}

describe('F03 validação', () => {
  it('rejeita cartão sem 16 dígitos e e-mail inválido sem gravar nada', async () => {
    const ev = await newEvent();
    for (const card of ['123', '40000000000000011', '4000 0000 0000 0001', 'abcdabcdabcdabcd', '']) {
      assert.deepEqual(await buy(ev.id, card), { ok: false, error: 'invalid_request' });
    }
    for (const email of ['', 'sem-arroba', 'a@b', 'a b@c.com']) {
      assert.deepEqual(await buy(ev.id, OK, email), { ok: false, error: 'invalid_request' });
    }
    const n = await pool.query('SELECT count(*)::int AS n FROM tickets');
    assert.equal(n.rows[0].n, 0);
  });
});

describe('F03 serviço de compra', () => {
  it('compra nasce pending, ocupa vaga, guarda preço e só os 4 últimos dígitos do cartão', async () => {
    const ev = await newEvent({ capacity: 3, priceCents: 12345 });
    const r = await buy(ev.id);
    assert.ok(r.ok);
    assert.equal(r.ticket.status, 'pending');
    assert.equal(r.ticket.priceCents, 12345);
    assert.match(r.ticket.code, /^[A-HJ-NP-Z2-9]{8}$/);
    const p = await pool.query('SELECT * FROM payments WHERE ticket_id = $1', [r.ticket.id]);
    assert.equal(p.rows[0].card_last4, '0001');
    assert.ok(!JSON.stringify(p.rows[0]).includes(OK));
    const occ = await pool.query(`SELECT count(*)::int AS n FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')`, [ev.id]);
    assert.equal(occ.rows[0].n, 1);
  });

  it('rascunho, cancelado e inexistente → event_not_available', async () => {
    const draft = await newEvent({ status: 'draft' });
    const cancelled = await newEvent({ status: 'cancelled' });
    for (const id of [draft.id, cancelled.id, 'evt_naoexiste']) {
      assert.deepEqual(await buy(id), { ok: false, error: 'event_not_available' });
    }
    const n = await pool.query('SELECT count(*)::int AS n FROM tickets');
    assert.equal(n.rows[0].n, 0);
  });

  it('esgotado → sold_out; recusa libera a vaga', async () => {
    const ev = await newEvent({ capacity: 1 });
    const first = await buy(ev.id, '4000000000000002');
    assert.ok(first.ok);
    assert.deepEqual(await buy(ev.id), { ok: false, error: 'sold_out' });
    await settleAll();
    assert.equal(await statusOf(first.ticket.id), 'declined');
    assert.ok((await buy(ev.id)).ok);
  });

  it('preço gravado não muda quando o evento muda de preço', async () => {
    const ev = await newEvent({ priceCents: 10000 });
    const a = await buy(ev.id);
    await pool.query('UPDATE events SET price_cents = 15000 WHERE id = $1', [ev.id]);
    const b = await buy(ev.id);
    assert.ok(a.ok && b.ok);
    assert.equal((await getTicketById(pool, a.ticket.id))!.priceCents, 10000);
    assert.equal((await getTicketById(pool, b.ticket.id))!.priceCents, 15000);
  });

  it('códigos únicos e consultas por código', async () => {
    const ev = await newEvent({ capacity: 20 });
    const results = await Promise.all(Array.from({ length: 20 }, () => buy(ev.id)));
    const codes = results.map((r) => (r.ok ? r.ticket.code : ''));
    assert.equal(new Set(codes).size, 20);
    const found = await findTicketByCodeForEvent(pool, codes[0], ev.id);
    assert.equal(found?.code, codes[0]);
    assert.equal(await findTicketByCodeForEvent(pool, codes[0], 'evt_outro'), null);
    assert.equal(await getTicketById(pool, 'tkt_naoexiste'), null);
  });
});

describe('F03 gateway', () => {
  it('decide: finais, faixas de atraso e escala', () => {
    const lo = () => 0;
    const hi = () => 0.999999;
    const scale = Number(process.env.GATEWAY_DELAY_SCALE ?? 1);
    assert.equal(decide(OK, lo).outcome, 'approved');
    assert.equal(decide('4000000000000002', lo).outcome, 'declined');
    assert.equal(decide('4000000000000003', lo).outcome, 'approved');
    assert.equal(decide('4000000000000004', lo).outcome, 'declined');
    assert.equal(decide('4000000000000099', lo).outcome, 'declined');
    assert.equal(decide(OK, lo).delayMs, Math.round(2000 * scale));
    assert.ok(decide(OK, hi).delayMs <= Math.round(4500 * scale));
    assert.equal(decide('4000000000000003', lo).delayMs, Math.round(30000 * scale));
    assert.ok(decide('4000000000000004', hi).delayMs <= Math.round(39000 * scale));
  });

  it('0001 confirma, 0002 e 0099 recusam, só depois do respond_at', async () => {
    const ev = await newEvent({ capacity: 5 });
    const [a, b, c] = await Promise.all([buy(ev.id, OK), buy(ev.id, '4000000000000002'), buy(ev.id, '4000000000000099')]);
    assert.ok(a.ok && b.ok && c.ok);
    await pool.query(`UPDATE payments SET respond_at = now() + interval '1 hour'`);
    assert.equal(await processDuePayments(), 0);
    assert.equal(await statusOf(a.ticket.id), 'pending');
    await settleAll();
    assert.equal(await statusOf(a.ticket.id), 'confirmed');
    assert.equal(await statusOf(b.ticket.id), 'declined');
    assert.equal(await statusOf(c.ticket.id), 'declined');
    const left = await pool.query('SELECT count(*)::int AS n FROM payments WHERE processed_at IS NULL');
    assert.equal(left.rows[0].n, 0);
    assert.equal(await processDuePayments(), 0);
  });

  it('resposta tardia ignorada: cancelled e refunded não mudam', async () => {
    const ev = await newEvent();
    const cancelled = await createTicket({ eventId: ev.id, status: 'cancelled' });
    const refunded = await createTicket({ eventId: ev.id, status: 'refunded' });
    assert.equal(await applyGatewayResponse(pool, cancelled.id, 'approved'), false);
    assert.equal(await applyGatewayResponse(pool, refunded.id, 'declined'), false);
    assert.equal(await statusOf(cancelled.id), 'cancelled');
    assert.equal(await statusOf(refunded.id), 'refunded');
    const pending = await createTicket({ eventId: ev.id, status: 'pending' });
    assert.equal(await applyGatewayResponse(pool, pending.id, 'approved'), true);
    assert.equal(await applyGatewayResponse(pool, pending.id, 'declined'), false);
    assert.equal(await statusOf(pending.id), 'confirmed');
  });

  it('o worker processa pedidos vencidos e para sem timers pendurados', async () => {
    const ev = await newEvent();
    const r = await buy(ev.id);
    assert.ok(r.ok);
    await pool.query(`UPDATE payments SET respond_at = now()`);
    startGatewayWorker();
    startGatewayWorker();
    const deadline = Date.now() + 5000;
    while ((await statusOf(r.ticket.id)) === 'pending' && Date.now() < deadline) {
      await new Promise((res) => setTimeout(res, 50));
    }
    await stopGatewayWorker();
    assert.equal(await statusOf(r.ticket.id), 'confirmed');
  });
});

describe('F03 concorrência', () => {
  it('30 compras paralelas, lotação 5: exatamente 5 ok e 25 sold_out, 5 rodadas', async () => {
    for (let round = 1; round <= 5; round++) {
      const ev = await newEvent({ capacity: 5 });
      const results = await Promise.all(Array.from({ length: 30 }, (_, i) => buy(ev.id, OK, `c${i}@example.com`)));
      const ok = results.filter((r) => r.ok).length;
      const sold = results.filter((r) => !r.ok && r.error === 'sold_out').length;
      assert.equal(ok, 5, `rodada ${round}: ok`);
      assert.equal(sold, 25, `rodada ${round}: sold_out`);
      const n = await pool.query(`SELECT count(*)::int AS n FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')`, [ev.id]);
      assert.equal(n.rows[0].n, 5);
    }
  });

  it('30 compras paralelas pela vitrine (HTTP), lotação 5: 5 × 302 e 25 × 409', async () => {
    const ev = await newEvent({ capacity: 5 });
    const people = await Promise.all(Array.from({ length: 30 }, () => createParticipant(app)));
    const responses = await Promise.all(people.map((p) => p.client.post(`/eventos/${ev.id}/comprar`, { cardNumber: OK })));
    assert.equal(responses.filter((r) => r.status === 302).length, 5);
    const full = responses.filter((r) => r.status === 409);
    assert.equal(full.length, 25);
    assert.ok(full.every((r) => r.body.includes('Ingressos esgotados')));
  });
});

describe('F03 interface', () => {
  it('página do evento: formulário com vaga, Ingressos esgotados sem vaga, 404 para rascunho', async () => {
    const ev = await newEvent({ capacity: 1 });
    const draft = await newEvent({ status: 'draft' });
    const { client } = await createParticipant(app);
    const open = await client.get(`/eventos/${ev.id}`);
    assert.equal(open.status, 200);
    assert.ok(open.body.includes('name="cardNumber"'));
    assert.ok(!open.body.includes('Ingressos esgotados'));
    const visitor = await app.client().get(`/eventos/${ev.id}`);
    assert.equal(visitor.status, 200);
    assert.ok(visitor.body.includes('Entre para comprar'));
    assert.ok(!visitor.body.includes('name="cardNumber"'));

    assert.ok((await buy(ev.id)).ok);
    const full = await client.get(`/eventos/${ev.id}`);
    assert.equal(full.status, 200);
    assert.ok(full.body.includes('Ingressos esgotados'));
    assert.ok(!full.body.includes('cardNumber'));

    for (const method of ['get', 'post'] as const) {
      const res =
        method === 'get'
          ? await client.get(`/eventos/${draft.id}`)
          : await client.post(`/eventos/${draft.id}/comprar`, { cardNumber: OK });
      assert.equal(res.status, 404);
      assert.ok(res.body.includes('Evento indisponível'));
    }
    const leak = await client.post(`/eventos/${draft.id}/comprar`, { cardNumber: '123' });
    assert.equal(leak.status, 404);
    assert.ok(!leak.body.includes('Evento de teste'));
    assert.equal((await app.client().get('/eventos/evt_naoexiste')).status, 404);
  });

  it('POST: 302 para /meus-ingressos, 422 com cartão curto, 409 esgotado, login exigido', async () => {
    const ev = await newEvent({ capacity: 1 });
    const { client } = await createParticipant(app);
    const bad = await client.post(`/eventos/${ev.id}/comprar`, { cardNumber: '123' });
    assert.equal(bad.status, 422);
    assert.ok(bad.body.includes('Número do cartão deve ter 16 dígitos'));
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM tickets')).rows[0].n, 0);

    const t0 = Date.now();
    const ok = await client.post(`/eventos/${ev.id}/comprar`, { cardNumber: OK });
    assert.equal(ok.status, 302);
    assert.equal(ok.location, '/meus-ingressos');
    assert.ok(Date.now() - t0 < 1000);

    const full = await client.post(`/eventos/${ev.id}/comprar`, { cardNumber: OK });
    assert.equal(full.status, 409);
    assert.ok(full.body.includes('Ingressos esgotados'));

    const anon = await app.client().post(`/eventos/${ev.id}/comprar`, { cardNumber: OK });
    assert.equal(anon.status, 302);
    assert.ok(anon.location?.startsWith('/entrar'));
    const org = await createOrganizer(app);
    assert.equal((await org.client.post(`/eventos/${ev.id}/comprar`, { cardNumber: OK })).status, 403);
  });

  it('Meus ingressos mostra evento, rótulo, código e check-in só do usuário', async () => {
    const ev = await newEvent({ capacity: 5 });
    const mine = await createParticipant(app);
    const other = await loggedInSeed(app, 'participant');
    assert.equal((await mine.client.post(`/eventos/${ev.id}/comprar`, { cardNumber: OK })).status, 302);
    const list = await mine.client.get('/meus-ingressos');
    assert.equal(list.status, 200);
    assert.ok(list.body.includes('Evento de teste'));
    assert.ok(list.body.includes('Pendente'));
    const t = (await listTicketsByUser(pool, mine.user.id))[0];
    assert.ok(list.body.includes(t.code));
    assert.ok(!(await other.get('/meus-ingressos')).body.includes(t.code));

    await settleAll();
    assert.ok((await mine.client.get('/meus-ingressos')).body.includes('Confirmado'));
    await pool.query('UPDATE tickets SET checked_in_at = now() WHERE id = $1', [t.id]);
    assert.ok((await mine.client.get('/meus-ingressos')).body.includes('Check-in feito'));

    assert.equal((await app.client().get('/meus-ingressos')).status, 302);
    const org = await createOrganizer(app);
    assert.equal((await org.client.get('/meus-ingressos')).status, 403);
  });

  it('X04: pendentes ocupam vaga na edição de lotação (F02)', async () => {
    const ev = await newEvent({ capacity: 2 });
    const a = await buy(ev.id, '4000000000000004');
    const b = await buy(ev.id, '4000000000000004');
    assert.ok(a.ok && b.ok);
    const org = await loggedInSeed(app, 'organizerA');
    const edit = (cap: string) =>
      org.post(`/organizador/eventos/${ev.id}/editar`, {
        name: 'Evento de teste',
        startsAt: '2030-01-01T20:00',
        venue: 'Bar',
        capacity: cap,
        price: '100,00',
      });
    const rejected = await edit('1');
    assert.equal(rejected.status, 422);
    assert.ok(rejected.body.includes('vagas ocupadas (2)'));
    await pool.query(`UPDATE payments SET respond_at = now() WHERE ticket_id = $1`, [a.ticket.id]);
    await pool.query(`UPDATE payments SET outcome = 'declined' WHERE ticket_id = $1`, [a.ticket.id]);
    await processDuePayments();
    assert.equal((await edit('1')).status, 302);
  });
});
