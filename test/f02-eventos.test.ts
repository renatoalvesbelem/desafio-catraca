import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { pool } from '../src/db.js';
import { toInputValue } from '../src/domain/dates.js';
import { findEventById, listOnSaleEvents } from '../src/features/events/queries.js';
import { registerManagementSection, renderManagementPage, unregisterManagementSection } from '../src/features/events/management.js';
import { validateEventInput } from '../src/features/events/validation.js';
import { html } from '../src/http/html.js';
import {
  createEvent,
  createOrganizer,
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
const DAY = 24 * 3600 * 1000;
const fut = () => toInputValue(new Date(Date.now() + 30 * DAY));
const past = () => toInputValue(new Date(Date.now() - DAY));
const form = (over: Record<string, string> = {}) => ({
  name: 'Jazz E1',
  startsAt: fut(),
  venue: 'Porão',
  capacity: '2',
  price: '100,00',
  ...over,
});

before(async () => {
  app = await startTestApp();
});
after(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
});

async function createViaHttp(c: HttpClient, over: Record<string, string> = {}): Promise<string> {
  const res = await c.post('/organizador/eventos', form(over));
  assert.equal(res.status, 302);
  const m = /^\/organizador\/eventos\/(evt_\w+)$/.exec(res.location ?? '');
  assert.ok(m, `location inesperada: ${res.location}`);
  return m[1];
}

describe('validateEventInput', () => {
  const now = new Date();
  const base = { name: 'X', startsAt: fut(), venue: 'Y', capacity: '5', price: '10' };

  it('aceita entrada válida e preço com vírgula, ponto ou inteiro', () => {
    for (const [price, cents] of [['100,00', 10000], ['100.00', 10000], ['100', 10000], ['0,50', 50]] as const) {
      const r = validateEventInput({ ...base, price }, now);
      assert.equal(r.ok, true);
      assert.equal(r.ok && r.value.priceCents, cents);
    }
  });

  it('rejeita data passada, atual e inválida', () => {
    for (const startsAt of [past(), toInputValue(now), 'abc', '']) {
      const r = validateEventInput({ ...base, startsAt }, new Date(now.getTime() + 60_000));
      assert.equal(r.ok, false);
      assert.ok(r.errors.includes('A data de início precisa estar no futuro'), startsAt);
    }
  });

  it('rejeita lotação 0, fracionária, negativa e vazia', () => {
    for (const capacity of ['0', '1.5', '-1', '', 'dois']) {
      const r = validateEventInput({ ...base, capacity }, now);
      assert.ok(r.errors.includes('Lotação deve ser um número inteiro maior ou igual a 1'), capacity);
    }
  });

  it('rejeita preço zero, negativo e inválido', () => {
    for (const price of ['0', '0,00', '-5', '', 'abc']) {
      const r = validateEventInput({ ...base, price }, now);
      assert.ok(r.errors.includes('Preço deve ser maior que zero'), price);
    }
  });

  it('exige nome e local, com limite de 120 caracteres', () => {
    assert.equal(validateEventInput({ ...base, name: '  ' }, now).ok, false);
    assert.equal(validateEventInput({ ...base, venue: '' }, now).ok, false);
    assert.equal(validateEventInput({ ...base, name: 'a'.repeat(121) }, now).ok, false);
    assert.equal(validateEventInput({ ...base, name: 'a'.repeat(120) }, now).ok, true);
  });
});

describe('criar, publicar e vitrine', () => {
  it('cria rascunho, que aparece na gestão mas não na vitrine', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const id = await createViaHttp(a);
    const page = await a.get(`/organizador/eventos/${id}`);
    assert.equal(page.status, 200);
    assert.match(page.body, /Jazz E1/);
    assert.match(page.body, /Rascunho/);
    assert.match(page.body, /Publicar/);
    assert.match(page.body, /action="\/organizador\/eventos\/evt_\w+\/editar"/);
    assert.equal((await app.client().get('/')).body.includes('Jazz E1'), false);
  });

  it('data passada, lotação e preço inválidos respondem 422 com a mensagem e não criam evento', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const r1 = await a.post('/organizador/eventos', form({ startsAt: past() }));
    assert.equal(r1.status, 422);
    assert.match(r1.body, /A data de início precisa estar no futuro/);
    for (const capacity of ['0', '1.5']) {
      const r = await a.post('/organizador/eventos', form({ capacity }));
      assert.equal(r.status, 422);
      assert.match(r.body, /Lotação deve ser um número inteiro maior ou igual a 1/);
    }
    const r3 = await a.post('/organizador/eventos', form({ price: '0' }));
    assert.equal(r3.status, 422);
    assert.match(r3.body, /Preço deve ser maior que zero/);
    assert.match(r3.body, /value="Jazz E1"/, 'reexibe o que foi digitado');
    const n = await pool.query('SELECT count(*)::int AS n FROM events');
    assert.equal(n.rows[0].n, 0);
  });

  it('publicar leva o evento à vitrine; publicar de novo é 422', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const id = await createViaHttp(a);
    const pub = await a.post(`/organizador/eventos/${id}/publicar`);
    assert.equal(pub.status, 302);
    const home = await app.client().get('/');
    assert.match(home.body, /Jazz E1/);
    assert.match(home.body, /R\$ 100,00/);
    assert.match(home.body, /Porão/);
    assert.match(home.body, new RegExp(`/eventos/${id}`));
    const again = await a.post(`/organizador/eventos/${id}/publicar`);
    assert.equal(again.status, 422);
    assert.match(again.body, /Só rascunhos podem ser publicados/);
  });

  it('vitrine ordena por data e não mostra cancelados', async () => {
    const a = await userIdByEmail(SEED.organizerA.email);
    await createEvent({ organizerId: a, name: 'Depois', startsAt: new Date(Date.now() + 40 * DAY) });
    await createEvent({ organizerId: a, name: 'Antes', startsAt: new Date(Date.now() + 10 * DAY) });
    await createEvent({ organizerId: a, name: 'Cancelado Z', status: 'cancelled' });
    await createEvent({ organizerId: a, name: 'Rascunho Z', status: 'draft' });
    const body = (await app.client().get('/')).body;
    assert.ok(body.indexOf('Antes') < body.indexOf('Depois'));
    assert.equal(body.includes('Cancelado Z'), false);
    assert.equal(body.includes('Rascunho Z'), false);
  });
});

describe('consultas exportadas', () => {
  it('findEventById acha qualquer evento; listOnSaleEvents traz availableSeats', async () => {
    const a = await userIdByEmail(SEED.organizerA.email);
    const ev = await createEvent({ organizerId: a, capacity: 5 });
    await createTicket({ eventId: ev.id, status: 'pending' });
    await createTicket({ eventId: ev.id, status: 'confirmed' });
    await createTicket({ eventId: ev.id, status: 'declined' });
    await createEvent({ organizerId: a, status: 'draft' });
    const found = await findEventById(pool, ev.id);
    assert.equal(found?.organizerId, a);
    assert.equal(found?.capacity, 5);
    assert.equal(found?.priceCents, 10000);
    assert.equal(await findEventById(pool, 'evt_naoexiste'), null);
    const list = await listOnSaleEvents(pool);
    assert.equal(list.length, 1);
    assert.equal(list[0].availableSeats, 3);
  });
});

describe('edição', () => {
  it('data passada na edição é 422', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const id = await createViaHttp(a);
    const r = await a.post(`/organizador/eventos/${id}/editar`, form({ startsAt: past() }));
    assert.equal(r.status, 422);
    assert.match(r.body, /A data de início precisa estar no futuro/);
  });

  it('lotação abaixo das vagas ocupadas é 422; aumento e preço novo são aceitos', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const id = await createViaHttp(a);
    await createTicket({ eventId: id, status: 'pending' });
    await createTicket({ eventId: id, status: 'confirmed' });
    await createTicket({ eventId: id, status: 'declined' });
    const low = await a.post(`/organizador/eventos/${id}/editar`, form({ capacity: '1' }));
    assert.equal(low.status, 422);
    assert.match(low.body, /A lotação não pode ser menor que as vagas ocupadas \(2\)/);
    const same = await a.post(`/organizador/eventos/${id}/editar`, form({ capacity: '2' }));
    assert.equal(same.status, 302);
    const up = await a.post(`/organizador/eventos/${id}/editar`, form({ capacity: '3', price: '150,00' }));
    assert.equal(up.status, 302);
    const page = (await a.get(`/organizador/eventos/${id}`)).body;
    assert.match(page, /<dt>Lotação<\/dt><dd>3<\/dd>/);
    assert.match(page, /R\$ 150,00/);
    const row = await pool.query('SELECT capacity, price_cents FROM events WHERE id = $1', [id]);
    assert.deepEqual(row.rows[0], { capacity: 3, price_cents: 15000 });
  });

  it('ingressos recusados liberam a vaga para reduzir a lotação', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const id = await createViaHttp(a);
    await createTicket({ eventId: id, status: 'pending' });
    await createTicket({ eventId: id, status: 'declined' });
    const r = await a.post(`/organizador/eventos/${id}/editar`, form({ capacity: '1' }));
    assert.equal(r.status, 302);
  });

  it('evento cancelado: sem formulário, edição e publicação são 422', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const id = await createViaHttp(a);
    await pool.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [id]);
    const page = await a.get(`/organizador/eventos/${id}`);
    assert.equal(page.status, 200);
    assert.match(page.body, /Evento cancelado — edição bloqueada/);
    assert.doesNotMatch(page.body, /\/editar/);
    assert.doesNotMatch(page.body, /Publicar/);
    const edit = await a.post(`/organizador/eventos/${id}/editar`, form({ name: 'Outro nome' }));
    assert.equal(edit.status, 422);
    assert.match(edit.body, /Evento cancelado não pode ser editado/);
    const pub = await a.post(`/organizador/eventos/${id}/publicar`);
    assert.equal(pub.status, 422);
    const row = await pool.query('SELECT name, status FROM events WHERE id = $1', [id]);
    assert.deepEqual(row.rows[0], { name: 'Jazz E1', status: 'cancelled' });
  });
});

describe('isolamento e papéis', () => {
  it('B não vê o evento de A na lista nem por URL direta (GET e POSTs → 404)', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const b = await loggedInSeed(app, 'organizerB');
    const id = await createViaHttp(a);
    assert.match((await a.get('/organizador')).body, /Jazz E1/);
    assert.equal((await b.get('/organizador')).body.includes('Jazz E1'), false);

    const get = await b.get(`/organizador/eventos/${id}`);
    assert.equal(get.status, 404);
    for (const leak of ['Jazz E1', 'Porão', '100,00', id]) assert.equal(get.body.includes(leak), false, leak);

    const edit = await b.post(`/organizador/eventos/${id}/editar`, form({ name: 'Invadido' }));
    assert.equal(edit.status, 404);
    const pub = await b.post(`/organizador/eventos/${id}/publicar`);
    assert.equal(pub.status, 404);
    const row = await pool.query('SELECT name, status FROM events WHERE id = $1', [id]);
    assert.deepEqual(row.rows[0], { name: 'Jazz E1', status: 'draft' });
  });

  it('id inexistente também é 404', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    assert.equal((await a.get('/organizador/eventos/evt_zzzzzzzz')).status, 404);
  });

  it('participante recebe 403 e visitante 302 para /entrar, sem dados do evento', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const p = await loggedInSeed(app, 'participant');
    const id = await createViaHttp(a);
    for (const path of [`/organizador/eventos/${id}`, '/organizador', '/organizador/eventos/novo']) {
      const rp = await p.get(path);
      assert.equal(rp.status, 403, path);
      assert.equal(rp.body.includes('Jazz E1'), false);
      const rv = await app.client().get(path);
      assert.equal(rv.status, 302, path);
      assert.match(rv.location ?? '', /^\/entrar/);
    }
    assert.equal((await p.post('/organizador/eventos', form())).status, 403);
    assert.equal((await app.client().post(`/organizador/eventos/${id}/publicar`)).status, 302);
  });

  it('organizador A abre /organizador com "Novo evento"', async () => {
    const a = await loggedInSeed(app, 'organizerA');
    const r = await a.get('/organizador');
    assert.equal(r.status, 200);
    assert.match(r.body, /Novo evento/);
    assert.equal((await a.get('/organizador/eventos/novo')).status, 200);
  });

  it('a lista mostra status em português e só os eventos do próprio organizador', async () => {
    const org = await createOrganizer(app);
    const other = await createOrganizer(app);
    await createEvent({ organizerId: org.user.id, name: 'Meu Rascunho', status: 'draft' });
    await createEvent({ organizerId: org.user.id, name: 'Meu Publicado' });
    await createEvent({ organizerId: org.user.id, name: 'Meu Cancelado', status: 'cancelled' });
    await createEvent({ organizerId: other.user.id, name: 'Alheio' });
    const body = (await org.client.get('/organizador')).body;
    for (const t of ['Meu Rascunho', 'Meu Publicado', 'Meu Cancelado', 'Rascunho', 'Publicado', 'Cancelado']) {
      assert.ok(body.includes(t), t);
    }
    assert.equal(body.includes('Alheio'), false);
  });
});

describe('seções da página de gestão', () => {
  it('seções registradas aparecem na página de gestão, ordenadas por order', async () => {
    registerManagementSection({
      id: 'teste-b',
      order: 200,
      render: async ({ event }) => html`<h2>Seção B</h2><p>evento ${event.name}</p>`,
    });
    registerManagementSection({
      id: 'teste-a',
      order: 100,
      render: async ({ user, flash }) => html`<h2>Seção A</h2><p>user ${user.name}</p>${flash ? html`<p>${flash.message}</p>` : ''}`,
    });
    try {
      const a = await loggedInSeed(app, 'organizerA');
      const id = await createViaHttp(a);
      const body = (await a.get(`/organizador/eventos/${id}`)).body;
      assert.match(body, /Seção A/);
      assert.match(body, /Seção B/);
      assert.ok(body.indexOf('Seção A') < body.indexOf('Seção B'));
      assert.ok(body.indexOf('Dados do evento') < body.indexOf('Seção A'));
      assert.match(body, /evento Jazz E1/);
      // outro organizador não vê seção alguma
      const b = await loggedInSeed(app, 'organizerB');
      assert.doesNotMatch((await b.get(`/organizador/eventos/${id}`)).body, /Seção A/);
    } finally {
      unregisterManagementSection('teste-a');
      unregisterManagementSection('teste-b');
    }
  });

  it('flash é entregue só à seção indicada', async () => {
    const got: Record<string, string | undefined> = {};
    for (const id of ['teste-f1', 'teste-f2']) {
      registerManagementSection({
        id,
        order: 100,
        render: async ({ flash }) => {
          got[id] = flash?.message;
          return html`<h2>${id}</h2>${flash ? html`<p>${flash.message}</p>` : ''}`;
        },
      });
    }
    try {
      const org = await createOrganizer(app);
      const ev = await createEvent({ organizerId: org.user.id });
      const event = (await findEventById(pool, ev.id))!;
      let sent: { status?: number; body?: string } = {};
      const res: any = {
        locals: { event },
        status(n: number) {
          sent.status = n;
          return res;
        },
        type() {
          return res;
        },
        send(b: string) {
          sent.body = b;
        },
      };
      const req: any = { user: { id: org.user.id, name: 'Org', email: 'o@x', role: 'organizer' }, body: {} };
      await renderManagementPage(req, res, { status: 422, flash: { section: 'teste-f2', message: 'Deu ruim', kind: 'error' } });
      assert.equal(sent.status, 422);
      assert.equal(got['teste-f1'], undefined);
      assert.equal(got['teste-f2'], 'Deu ruim');
      assert.match(sent.body ?? '', /Deu ruim/);
    } finally {
      unregisterManagementSection('teste-f1');
      unregisterManagementSection('teste-f2');
    }
  });
});
