import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { pool } from '../src/db.js';
import { stopGatewayWorker } from '../src/features/purchase/gateway.js';
import { createEvent, createTicket, resetDb, startTestApp, userIdByEmail, SEED, type TestApp } from './helpers.js';

let app: TestApp;
const KEY = 'catraca-parceiro-local';
const OK = '4000000000000001';
const DECLINED = '4000000000000002';
const auth = { 'x-api-key': KEY };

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

const newEvent = async (over: Parameters<typeof createEvent>[0] extends infer T ? Partial<T> : never = {}) =>
  createEvent({ organizerId: await userIdByEmail(SEED.organizerA.email), ...over });

const buy = (eventId: string, body: unknown = { buyerEmail: 'p@example.com', cardNumber: OK }, headers = auth) =>
  app.client().postJson(`/api/partner/events/${eventId}/purchases`, body, { headers });

const listing = async () => (await app.client().get('/api/partner/events', { headers: auth })).json<any[]>();

describe('F04 autenticação', () => {
  const calls = (headers?: Record<string, string>) => [
    app.client().get('/api/partner/events', { headers }),
    app.client().postJson('/api/partner/events/qualquer/purchases', 'não é json', { headers }),
    app.client().get('/api/partner/tickets/qualquer', { headers }),
  ];

  for (const [nome, headers] of [
    ['sem cabeçalho', undefined],
    ['chave errada', { 'x-api-key': 'errada' }],
    ['chave com prefixo da certa', { 'x-api-key': 'catraca-parceiro-local-extra' }],
    ['chave vazia', { 'x-api-key': '' }],
  ] as const) {
    it(`401 nas três rotas: ${nome}`, async () => {
      for (const res of await Promise.all(calls(headers as Record<string, string> | undefined))) {
        assert.equal(res.status, 401);
        assert.deepEqual(res.json(), { error: 'unauthorized' });
        assert.match(res.headers.get('content-type') ?? '', /application\/json/);
      }
    });
  }

  it('rota desconhecida com chave válida: 404 not_found em JSON', async () => {
    const res = await app.client().get('/api/partner/nada', { headers: auth });
    assert.equal(res.status, 404);
    assert.deepEqual(res.json(), { error: 'not_found' });
  });
});

describe('F04 GET /events', () => {
  it('lista só publicados, com os campos exatos', async () => {
    const pub = await newEvent({ name: 'Publicado', capacity: 2, priceCents: 10000, startsAt: new Date('2030-12-05T21:00:00-03:00') });
    await newEvent({ status: 'draft', name: 'Rascunho' });
    await newEvent({ status: 'cancelled', name: 'Cancelado' });
    const res = await app.client().get('/api/partner/events', { headers: auth });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), [
      { id: pub.id, name: 'Publicado', startsAt: '2030-12-05T21:00:00-03:00', priceCents: 10000, availableSeats: 2 },
    ]);
  });

  it('availableSeats acompanha compras, recusa e mudanças de preço e lotação', async () => {
    const ev = await newEvent({ capacity: 2 });
    assert.equal((await buy(ev.id)).status, 202);
    assert.equal((await listing())[0].availableSeats, 1);

    await pool.query(`UPDATE events SET price_cents = 15000, capacity = 3 WHERE id = $1`, [ev.id]);
    const [e] = await listing();
    assert.equal(e.priceCents, 15000);
    assert.equal(e.availableSeats, 2);

    const declined = await buy(ev.id, { buyerEmail: 'd@example.com', cardNumber: DECLINED });
    const { ticketId } = declined.json();
    assert.equal((await listing())[0].availableSeats, 1);
    await pool.query(`UPDATE tickets SET status = 'declined' WHERE id = $1`, [ticketId]);
    assert.equal((await listing())[0].availableSeats, 2);
  });
});

describe('F04 POST /purchases', () => {
  it('202 com ticketId, code e pending, e só esses campos', async () => {
    const ev = await newEvent({ capacity: 2 });
    const res = await buy(ev.id);
    assert.equal(res.status, 202);
    const body = res.json();
    assert.deepEqual(Object.keys(body).sort(), ['code', 'status', 'ticketId']);
    assert.match(body.ticketId, /^tkt_/);
    assert.equal(body.code.length, 8);
    assert.equal(body.status, 'pending');
    const row = await pool.query(`SELECT channel, buyer_user_id FROM tickets WHERE id = $1`, [body.ticketId]);
    assert.equal(row.rows[0].channel, 'partner');
    assert.equal(row.rows[0].buyer_user_id, null);
  });

  it('422 para cartão curto, e-mail ausente, e-mail sem arroba, JSON malformado, corpo que não é objeto', async () => {
    const ev = await newEvent();
    const casos: unknown[] = [
      { buyerEmail: 'a@example.com', cardNumber: '123' },
      { cardNumber: OK },
      { buyerEmail: 'semarroba', cardNumber: OK },
      { buyerEmail: 123, cardNumber: OK },
      '{not json',
      '[]',
      '"texto"',
      'null',
    ];
    for (const c of casos) {
      const res = await buy(ev.id, c);
      assert.equal(res.status, 422, JSON.stringify(c));
      assert.deepEqual(res.json(), { error: 'invalid_request' });
    }
    assert.equal((await pool.query('SELECT 1 FROM tickets')).rowCount, 0);
  });

  it('422 para corpo grande demais e para requisição sem corpo', async () => {
    const ev = await newEvent();
    const big = await buy(ev.id, JSON.stringify({ buyerEmail: 'a@example.com', cardNumber: OK, x: 'y'.repeat(20000) }));
    assert.equal(big.status, 422);
    const empty = await app.client().request('POST', `/api/partner/events/${ev.id}/purchases`, { headers: auth });
    assert.equal(empty.status, 422);
    assert.deepEqual(empty.json(), { error: 'invalid_request' });
  });

  it('ordem dos erros: 422 antes de 404 antes de 409', async () => {
    const invalid = await buy('evt_naoexiste', { buyerEmail: 'a@example.com', cardNumber: '1' });
    assert.equal(invalid.status, 422);

    const missing = await buy('evt_naoexiste');
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.json(), { error: 'event_not_available' });

    const draft = await newEvent({ status: 'draft' });
    const d = await buy(draft.id);
    assert.equal(d.status, 404);
    assert.deepEqual(d.json(), { error: 'event_not_available' });

    const cancelled = await newEvent({ status: 'cancelled' });
    assert.equal((await buy(cancelled.id)).status, 404);

    const full = await newEvent({ capacity: 1 });
    assert.equal((await buy(full.id)).status, 202);
    const sold = await buy(full.id);
    assert.equal(sold.status, 409);
    assert.deepEqual(sold.json(), { error: 'sold_out' });
    const soldInvalid = await buy(full.id, { buyerEmail: 'x', cardNumber: OK });
    assert.equal(soldInvalid.status, 422);
  });

  it('esgotar pela API reflete na vitrine', async () => {
    const ev = await newEvent({ capacity: 1 });
    assert.equal((await buy(ev.id)).status, 202);
    const page = await app.client().get(`/eventos/${ev.id}`);
    assert.match(page.body, /Ingressos esgotados/);
  });
});

describe('F04 GET /tickets/:id', () => {
  it('404 ticket_not_found', async () => {
    const res = await app.client().get('/api/partner/tickets/tkt_naoexiste', { headers: auth });
    assert.equal(res.status, 404);
    assert.deepEqual(res.json(), { error: 'ticket_not_found' });
  });

  it('devolve ingresso da API, pending e depois confirmed, sem check-in', async () => {
    const ev = await newEvent();
    const { ticketId, code } = (await buy(ev.id)).json();
    const first = await app.client().get(`/api/partner/tickets/${ticketId}`, { headers: auth });
    assert.equal(first.status, 200);
    assert.deepEqual(first.json(), { ticketId, code, eventId: ev.id, status: 'pending', checkedIn: false });

    await pool.query(`UPDATE tickets SET status = 'confirmed' WHERE id = $1`, [ticketId]);
    const second = (await app.client().get(`/api/partner/tickets/${ticketId}`, { headers: auth })).json();
    assert.equal(second.status, 'confirmed');
  });

  it('ingresso da vitrine também é consultável, com checkedIn verdadeiro quando houve check-in', async () => {
    const ev = await newEvent();
    const web = await createTicket({ eventId: ev.id, channel: 'web', status: 'confirmed', checkedIn: true, code: 'ABCD2345' });
    const res = await app.client().get(`/api/partner/tickets/${web.id}`, { headers: auth });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), { ticketId: web.id, code: 'ABCD2345', eventId: ev.id, status: 'confirmed', checkedIn: true });
  });
});

describe('F04 concorrência', () => {
  for (let rodada = 1; rodada <= 3; rodada++) {
    it(`rajada ${rodada}/3: 30 compras HTTP simultâneas em lotação 5 → 5 × 202 e 25 × 409`, async () => {
      const ev = await newEvent({ capacity: 5, priceCents: 1000 });
      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) => buy(ev.id, { buyerEmail: `carga${i}@example.com`, cardNumber: OK })),
      );
      const counts = new Map<number, number>();
      for (const r of results) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
      assert.deepEqual([...counts].sort(), [
        [202, 5],
        [409, 25],
      ]);
      const [e] = (await listing()).filter((x) => x.id === ev.id);
      assert.equal(e.availableSeats, 0);
      const n = await pool.query(`SELECT count(*)::int AS n FROM tickets WHERE event_id = $1`, [ev.id]);
      assert.equal(n.rows[0].n, 5);
    });
  }
});
