import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { pool } from '../src/db.js';
import { checkIn } from '../src/features/checkin/service.js';
import {
  createEvent,
  createOrganizer,
  createParticipant,
  createTicket,
  resetDb,
  startTestApp,
  type LoggedIn,
  type TestApp,
} from './helpers.js';

let app: TestApp;
let orgA: LoggedIn;
let orgB: LoggedIn;

before(async () => {
  app = await startTestApp();
});
after(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
  orgA = await createOrganizer(app);
  orgB = await createOrganizer(app);
});

const url = (eventId: string) => `/organizador/eventos/${eventId}/checkin`;
const checkedIn = async (id: string) =>
  (await pool.query('SELECT checked_in_at IS NOT NULL AS c FROM tickets WHERE id = $1', [id])).rows[0].c as boolean;
const resultOf = (body: string) => /<p class="checkin-result" data-result="([^"]+)">([^<]*)<\/p>/.exec(body);

describe('F05 check-in: mensagens (service)', () => {
  it('código inexistente ou de outro evento: inválido', async () => {
    const e1 = await createEvent({ organizerId: orgA.user.id });
    const e2 = await createEvent({ organizerId: orgB.user.id });
    const other = await createTicket({ eventId: e2.id, status: 'confirmed' });
    assert.deepEqual(await checkIn(e1.id, 'ZZZZZZZZ'), { result: 'invalid', message: 'Ingresso inválido para este evento' });
    assert.equal((await checkIn(e1.id, other.code)).result, 'invalid');
    assert.equal(await checkedIn(other.id), false);
  });

  it('confirmado: libera e depois já utilizado', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    assert.deepEqual(await checkIn(e.id, t.code), { result: 'ok', message: 'Entrada liberada' });
    assert.equal(await checkedIn(t.id), true);
    assert.deepEqual(await checkIn(e.id, t.code), { result: 'already_used', message: 'Ingresso já utilizado' });
  });

  it('pending, declined, refunded e cancelled: não confirmado', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    for (const status of ['pending', 'declined', 'refunded', 'cancelled'] as const) {
      const t = await createTicket({ eventId: e.id, status });
      assert.deepEqual(await checkIn(e.id, t.code), { result: 'not_confirmed', message: 'Ingresso não confirmado' });
      assert.equal(await checkedIn(t.id), false);
    }
  });

  it('evento cancelado: confirmado vira Evento cancelado; outro código continua inválido', async () => {
    const e = await createEvent({ organizerId: orgA.user.id, status: 'cancelled' });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    assert.deepEqual(await checkIn(e.id, t.code), { result: 'event_cancelled', message: 'Evento cancelado' });
    assert.equal(await checkedIn(t.id), false);
    assert.equal((await checkIn(e.id, 'ZZZZZZZZ')).result, 'invalid');
  });

  it('status do evento é lido na hora do check-in', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    await pool.query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [e.id]);
    assert.equal((await checkIn(e.id, t.code)).result, 'event_cancelled');
  });

  it('minúsculas e espaços são normalizados', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    assert.equal((await checkIn(e.id, `  ${t.code.toLowerCase()}  `)).result, 'ok');
  });

  it('check-in simultâneo: um libera e o outro já utilizado', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    const results = (await Promise.all([checkIn(e.id, t.code), checkIn(e.id, t.code)])).map((r) => r.result).sort();
    assert.deepEqual(results, ['already_used', 'ok']);
  });
});

describe('F05 check-in: HTTP', () => {
  it('a página de gestão mostra a seção Check-in com o campo code, também em evento cancelado', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    let res = await orgA.client.get(`/organizador/eventos/${e.id}`);
    assert.equal(res.status, 200);
    assert.match(res.body, /<h2>Check-in<\/h2>/);
    assert.match(res.body, new RegExp(`action="${url(e.id)}"`));
    assert.match(res.body, /name="code"/);
    await pool.query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [e.id]);
    res = await orgA.client.get(`/organizador/eventos/${e.id}`);
    assert.match(res.body, /name="code"/);
  });

  it('responde 200 com a mensagem em checkin-result', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    const pend = await createTicket({ eventId: e.id, status: 'pending' });
    let res = await orgA.client.post(url(e.id), { code: ` ${t.code.toLowerCase()} ` });
    assert.equal(res.status, 200);
    assert.deepEqual(resultOf(res.body)?.slice(1), ['ok', 'Entrada liberada']);
    res = await orgA.client.post(url(e.id), { code: t.code });
    assert.deepEqual(resultOf(res.body)?.slice(1), ['already_used', 'Ingresso já utilizado']);
    res = await orgA.client.post(url(e.id), { code: pend.code });
    assert.deepEqual(resultOf(res.body)?.slice(1), ['not_confirmed', 'Ingresso não confirmado']);
    res = await orgA.client.post(url(e.id), { code: 'ZZZZZZZZ' });
    assert.deepEqual(resultOf(res.body)?.slice(1), ['invalid', 'Ingresso inválido para este evento']);
    res = await orgA.client.post(url(e.id), {});
    assert.deepEqual(resultOf(res.body)?.slice(1), ['invalid', 'Ingresso inválido para este evento']);
  });

  it('evento cancelado: Evento cancelado na página', async () => {
    const e = await createEvent({ organizerId: orgA.user.id, status: 'cancelled' });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    const res = await orgA.client.post(url(e.id), { code: t.code });
    assert.equal(res.status, 200);
    assert.deepEqual(resultOf(res.body)?.slice(1), ['event_cancelled', 'Evento cancelado']);
  });

  it('organizador B recebe 404 e nada é marcado', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    const res = await orgB.client.post(url(e.id), { code: t.code });
    assert.equal(res.status, 404);
    assert.ok(!res.body.includes(e.name));
    assert.equal(await checkedIn(t.id), false);
  });

  it('código de ingresso de outro organizador na página de E1 é inválido', async () => {
    const e1 = await createEvent({ organizerId: orgA.user.id });
    const e2 = await createEvent({ organizerId: orgB.user.id });
    const c3 = await createTicket({ eventId: e2.id, status: 'confirmed' });
    const res = await orgA.client.post(url(e1.id), { code: c3.code });
    assert.deepEqual(resultOf(res.body)?.slice(1), ['invalid', 'Ingresso inválido para este evento']);
    assert.equal(await checkedIn(c3.id), false);
  });

  it('participante recebe 403 e visitante 302 para /entrar', async () => {
    const e = await createEvent({ organizerId: orgA.user.id });
    const t = await createTicket({ eventId: e.id, status: 'confirmed' });
    const p = await createParticipant(app);
    assert.equal((await p.client.post(url(e.id), { code: t.code })).status, 403);
    const anon = await app.client().post(url(e.id), { code: t.code });
    assert.equal(anon.status, 302);
    assert.match(anon.location ?? '', /^\/entrar/);
    assert.equal(await checkedIn(t.id), false);
  });
});
