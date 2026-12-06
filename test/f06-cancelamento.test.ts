import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { pool } from '../src/db.js';
import { cancelEvent } from '../src/features/cancellation/service.js';
import { listOnSaleEvents } from '../src/features/events/queries.js';
import { processDuePayments, stopGatewayWorker } from '../src/features/purchase/gateway.js';
import { purchaseTicket } from '../src/features/purchase/service.js';
import {
  createEvent,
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
const SLOW = '4000000000000003';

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

const orgA = () => userIdByEmail(SEED.organizerA.email);
const newEvent = async (status: 'draft' | 'published' | 'cancelled' = 'published', capacity = 10) =>
  createEvent({ organizerId: await orgA(), status, capacity });
const buy = (eventId: string, card = OK) =>
  purchaseTicket({ eventId, buyerEmail: 'p@example.com', cardNumber: card, channel: 'web' });
const statuses = async (eventId: string) =>
  (await pool.query<{ status: string }>(`SELECT status FROM tickets WHERE event_id = $1`, [eventId])).rows.map(
    (r) => r.status,
  );
const statusOf = async (id: string) =>
  (await pool.query<{ status: string }>(`SELECT status FROM tickets WHERE id = $1`, [id])).rows[0].status;

describe('cancelEvent (serviço)', () => {
  it('confirmados viram refunded, pendentes cancelled, declined intacto', async () => {
    const ev = await newEvent();
    const c = await createTicket({ eventId: ev.id, status: 'confirmed' });
    const p = await createTicket({ eventId: ev.id, status: 'pending' });
    const d = await createTicket({ eventId: ev.id, status: 'declined' });
    const r = await cancelEvent(ev.id, ev.organizer_id);
    assert.deepEqual(r, { ok: true, refunded: 1, cancelled: 1 });
    assert.equal(await statusOf(c.id), 'refunded');
    assert.equal(await statusOf(p.id), 'cancelled');
    assert.equal(await statusOf(d.id), 'declined');
    const e = await pool.query(`SELECT status, cancelled_at FROM events WHERE id = $1`, [ev.id]);
    assert.equal(e.rows[0].status, 'cancelled');
    assert.ok(e.rows[0].cancelled_at);
  });

  it('resposta tardia do gateway é ignorada depois do cancelamento', async () => {
    const ev = await newEvent();
    const r = await buy(ev.id, OK);
    assert.ok(r.ok);
    const id = r.ok ? r.ticket.id : '';
    await cancelEvent(ev.id, ev.organizer_id);
    assert.equal(await statusOf(id), 'cancelled');
    await pool.query(`UPDATE payments SET respond_at = now() WHERE processed_at IS NULL`);
    assert.equal(await processDuePayments(), 1);
    assert.equal(await statusOf(id), 'cancelled');
    const pay = await pool.query(`SELECT processed_at FROM payments WHERE ticket_id = $1`, [id]);
    assert.ok(pay.rows[0].processed_at);
  });

  it('resposta tardia não altera ingresso já estornado', async () => {
    const ev = await newEvent();
    const r = await buy(ev.id, OK);
    const id = r.ok ? r.ticket.id : '';
    await pool.query(`UPDATE payments SET respond_at = now() WHERE processed_at IS NULL`);
    await processDuePayments();
    assert.equal(await statusOf(id), 'confirmed');
    await cancelEvent(ev.id, ev.organizer_id);
    assert.equal(await statusOf(id), 'refunded');
    await processDuePayments();
    assert.equal(await statusOf(id), 'refunded');
  });

  it('compra após cancelar é rejeitada e o evento sai da vitrine', async () => {
    const ev = await newEvent();
    assert.ok((await listOnSaleEvents(pool)).some((e) => e.id === ev.id));
    await cancelEvent(ev.id, ev.organizer_id);
    assert.ok(!(await listOnSaleEvents(pool)).some((e) => e.id === ev.id));
    const r = await buy(ev.id);
    assert.deepEqual(r, { ok: false, error: 'event_not_available' });
    assert.deepEqual(await statuses(ev.id), []);
  });

  it('cancelar de novo, rascunho e evento de outro organizador não cancelam', async () => {
    const ev = await newEvent();
    await cancelEvent(ev.id, ev.organizer_id);
    assert.deepEqual(await cancelEvent(ev.id, ev.organizer_id), { ok: false, error: 'not_published' });
    const draft = await newEvent('draft');
    assert.deepEqual(await cancelEvent(draft.id, draft.organizer_id), { ok: false, error: 'not_published' });
    const e2 = await newEvent();
    const other = await userIdByEmail(SEED.organizerB.email);
    assert.deepEqual(await cancelEvent(e2.id, other), { ok: false, error: 'not_found' });
  });

  it('cancelamento concorrente com rajada de compras: nada pending/confirmed sobra', async () => {
    const ev = await newEvent('published', 50);
    const buys = Array.from({ length: 30 }, () => buy(ev.id, SLOW));
    await new Promise((r) => setTimeout(r, 15));
    const [cancel] = await Promise.all([cancelEvent(ev.id, ev.organizer_id), ...buys]);
    assert.equal(cancel.ok, true);
    // respostas tardias de todos os pagamentos
    await pool.query(`UPDATE payments SET respond_at = now() WHERE processed_at IS NULL`);
    while ((await processDuePayments()) > 0);
    const s = await statuses(ev.id);
    assert.ok(!s.includes('pending'), 'sobrou pending');
    assert.ok(!s.includes('confirmed'), 'sobrou confirmed');
    assert.ok(s.every((x) => x === 'cancelled' || x === 'declined' || x === 'refunded'));
  });
});

describe('HTTP', () => {
  it('seção, cancelamento e bloqueios na gestão', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const ev = await newEvent();
    const page = `/organizador/eventos/${ev.id}`;

    const g = await a.get(page);
    assert.match(g.body, /Cancelar evento/);
    assert.match(g.body, /O cancelamento é irreversível/);
    assert.match(g.body, new RegExp(`action="${page}/cancelar"`));

    const t = await createTicket({ eventId: ev.id, status: 'confirmed' });
    const res = await a.post(`${page}/cancelar`);
    assert.equal(res.status, 302);
    assert.equal(res.location, page);
    assert.equal(await statusOf(t.id), 'refunded');

    const after = await a.get(page);
    assert.match(after.body, /Evento cancelado/);
    assert.match(after.body, /edição bloqueada/);
    assert.doesNotMatch(after.body, /action="[^"]*\/cancelar"/);
    assert.doesNotMatch(after.body, /action="[^"]*\/publicar"/);

    assert.equal((await a.post(`${page}/cancelar`)).status, 422);
    assert.equal((await a.post(`${page}/publicar`)).status, 422);
    const edit = await a.post(`${page}/editar`, {
      name: 'Novo', startsAt: '2030-01-01T20:00', venue: 'X', capacity: '10', price: '10,00',
    });
    assert.equal(edit.status, 422);
    const again = await a.post(`${page}/cancelar`);
    assert.match(again.body, /Só eventos publicados podem ser cancelados/);

    const home = await app.client().get('/');
    assert.doesNotMatch(home.body, new RegExp(ev.name));
    const p = await createParticipant(app);
    const buyRes = await p.client.post(`/eventos/${ev.id}/comprar`, { cardNumber: OK });
    assert.equal(buyRes.status, 404);
    assert.match(buyRes.body, /Evento indisponível/);
    assert.equal((await p.client.get(`/eventos/${ev.id}`)).status, 404);
  });

  it('rascunho: sem seção e 422; outro organizador: 404', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const draft = await newEvent('draft');
    const g = await a.get(`/organizador/eventos/${draft.id}`);
    assert.doesNotMatch(g.body, /Cancelar evento/);
    const r = await a.post(`/organizador/eventos/${draft.id}/cancelar`);
    assert.equal(r.status, 422);
    assert.match(r.body, /Só eventos publicados podem ser cancelados/);

    const pub = await newEvent();
    const b = await loggedInSeed(app, 'organizerB');
    assert.equal((await b.post(`/organizador/eventos/${pub.id}/cancelar`)).status, 404);
    const row = await pool.query(`SELECT status FROM events WHERE id = $1`, [pub.id]);
    assert.equal(row.rows[0].status, 'published');
    assert.equal((await app.client().post(`/organizador/eventos/${pub.id}/cancelar`)).status, 302);
  });
});
