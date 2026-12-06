import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { pool } from '../src/db.js';
import { toIsoBrt, formatBrt, parseLocalDateTime, toInputValue } from '../src/domain/dates.js';
import { newId, newTicketCode } from '../src/domain/ids.js';
import { formatBRL, parseBRL } from '../src/domain/money.js';
import { availableSeats, availableSeatsSql, occupiedSeats, OCCUPYING_STATUSES } from '../src/domain/seats.js';
import { migrate } from '../src/migrate.js';
import { seed } from '../src/seed.js';
import {
  createEvent,
  createOrganizer,
  createParticipant,
  createTicket,
  createUser,
  login,
  loggedInSeed,
  resetDb,
  SEED,
  startTestApp,
  userIdByEmail,
  type TestApp,
} from './helpers.js';

let app: TestApp;

before(async () => {
  app = await startTestApp();
});
after(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
});

describe('saúde e vitrine provisória', () => {
  it('GET /health responde {"status":"ok"}', async () => {
    const res = await app.client().get('/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), { status: 'ok' });
  });

  it('GET / responde 200 com o título Vitrine', async () => {
    const res = await app.client().get('/');
    assert.equal(res.status, 200);
    assert.match(res.body, /<h1>Vitrine<\/h1>/);
  });

  it('rota inexistente responde 404', async () => {
    const res = await app.client().get('/nao-existe');
    assert.equal(res.status, 404);
  });
});

describe('seed', () => {
  it('as três contas da seed entram com as credenciais documentadas', async () => {
    for (const [who, dest] of [
      ['organizerA', '/organizador'],
      ['organizerB', '/organizador'],
      ['participant', '/'],
    ] as const) {
      const c = app.client();
      const res = await login(c, SEED[who].email, SEED[who].password);
      assert.equal(res.status, 302, who);
      assert.equal(new URL(res.location!, app.baseUrl).pathname, dest, who);
    }
  });

  it('roda duas vezes sem erro e sem duplicar usuários', async () => {
    await seed();
    await seed();
    const r = await pool.query(`SELECT count(*)::int AS n FROM users WHERE email LIKE '%@catraca.dev'`);
    assert.equal(r.rows[0].n, 3);
    const c = app.client();
    assert.equal((await login(c, SEED.organizerA.email, SEED.organizerA.password)).status, 302);
  });

  it('migrate é idempotente e o esquema completo existe', async () => {
    assert.deepEqual(await migrate(), []);
    const r = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const names = r.rows.map((x) => x.table_name);
    for (const t of ['users', 'sessions', 'events', 'tickets', 'payments', 'schema_migrations']) {
      assert.ok(names.includes(t), `tabela ${t}`);
    }
  });
});

describe('cadastro, login e logout', () => {
  it('cadastro cria participante, loga e mostra nome e Sair', async () => {
    const c = app.client();
    const res = await c.post('/cadastro', { name: 'Teste', email: 'Novo1@Example.com', password: 'segredo1' });
    assert.equal(res.status, 302);
    const home = await c.get('/');
    assert.match(home.body, /Teste/);
    assert.match(home.body, /Sair/);
    const row = await pool.query(`SELECT role, email FROM users WHERE email = 'novo1@example.com'`);
    assert.equal(row.rows[0].role, 'participant');
  });

  it('e-mail duplicado (mesmo com caixa diferente) responde 422 "E-mail já cadastrado"', async () => {
    const c = app.client();
    await c.post('/cadastro', { name: 'Teste', email: 'dup@example.com', password: 'segredo1' });
    const res = await app.client().post('/cadastro', { name: 'Outro', email: 'DUP@example.com', password: 'segredo1' });
    assert.equal(res.status, 422);
    assert.match(res.body, /E-mail já cadastrado/);
    const n = await pool.query(`SELECT count(*)::int AS n FROM users WHERE email = 'dup@example.com'`);
    assert.equal(n.rows[0].n, 1);
  });

  it('e-mail da seed também é duplicado', async () => {
    const res = await app.client().post('/cadastro', { name: 'X', email: SEED.organizerA.email, password: 'segredo1' });
    assert.equal(res.status, 422);
  });

  it('senha vazia ou curta, nome vazio e e-mail inválido são rejeitados com 422 sem criar usuário', async () => {
    const cases = [
      { name: 'A', email: 'a1@example.com', password: '' },
      { name: 'A', email: 'a2@example.com', password: '12345' },
      { name: '  ', email: 'a3@example.com', password: 'segredo1' },
      { name: 'A', email: 'sem-arroba', password: 'segredo1' },
    ];
    for (const body of cases) {
      const res = await app.client().post('/cadastro', body);
      assert.equal(res.status, 422, JSON.stringify(body));
    }
    const n = await pool.query(`SELECT count(*)::int AS n FROM users WHERE email LIKE 'a_@example.com'`);
    assert.equal(n.rows[0].n, 0);
  });

  it('senha de 6 caracteres é aceita', async () => {
    const res = await app.client().post('/cadastro', { name: 'Seis', email: 'seis@example.com', password: '123456' });
    assert.equal(res.status, 302);
  });

  it('login inválido responde 401 "E-mail ou senha inválidos"', async () => {
    const c = app.client();
    const wrongPass = await login(c, SEED.participant.email, 'errada');
    assert.equal(wrongPass.status, 401);
    assert.match(wrongPass.body, /E-mail ou senha inválidos/);
    const unknown = await login(c, 'ninguem@example.com', 'qualquer');
    assert.equal(unknown.status, 401);
    assert.equal(c.cookie('catraca_sid'), undefined);
  });

  it('login de participante respeita next; organizador sempre vai para /organizador', async () => {
    const p = app.client();
    const rp = await login(p, SEED.participant.email, SEED.participant.password, '/meus-ingressos');
    assert.equal(rp.location, '/meus-ingressos');
    const o = app.client();
    const ro = await login(o, SEED.organizerA.email, SEED.organizerA.password, '/meus-ingressos');
    assert.equal(ro.location, '/organizador');
  });

  it('next externo é ignorado (sem redirect aberto)', async () => {
    const c = app.client();
    const r = await login(c, SEED.participant.email, SEED.participant.password, 'https://evil.example.com');
    assert.equal(r.location, '/');
    const r2 = await login(app.client(), SEED.participant.email, SEED.participant.password, '//evil.example.com');
    assert.equal(r2.location, '/');
  });

  it('cookie de sessão é httpOnly e SameSite=Lax', async () => {
    const res = await app.client().post('/entrar', {
      email: SEED.participant.email,
      password: SEED.participant.password,
    });
    const setCookie = res.headers.getSetCookie().find((c) => c.startsWith('catraca_sid='));
    assert.ok(setCookie);
    assert.match(setCookie!, /HttpOnly/i);
    assert.match(setCookie!, /SameSite=Lax/i);
  });

  it('senha é guardada com hash (não em texto puro)', async () => {
    const r = await pool.query(`SELECT password_hash FROM users WHERE email = $1`, [SEED.participant.email]);
    assert.ok(r.rows[0].password_hash.startsWith('scrypt$'));
    assert.ok(!r.rows[0].password_hash.includes(SEED.participant.password));
  });

  it('logout apaga a sessão: página volta a mostrar Entrar e não mostra o nome', async () => {
    const c = app.client();
    await c.post('/cadastro', { name: 'Teste', email: 'out@example.com', password: 'segredo1' });
    assert.match((await c.get('/')).body, /Sair/);
    const sid = c.cookie('catraca_sid')!;
    const res = await c.post('/sair');
    assert.equal(res.status, 302);
    const home = await c.get('/');
    assert.match(home.body, /Entrar/);
    assert.doesNotMatch(home.body, /Teste/);
    const left = await pool.query('SELECT 1 FROM sessions WHERE id = $1', [sid]);
    assert.equal(left.rowCount, 0);
  });

  it('cookie antigo não vale depois do logout', async () => {
    const c = app.client();
    await login(c, SEED.organizerA.email, SEED.organizerA.password);
    const old = c.cookieHeader;
    await c.post('/sair');
    const res = await app.client().get('/organizador', { headers: { cookie: old } });
    assert.equal(res.status, 302);
  });

  it('sessão expirada não autentica', async () => {
    const c = app.client();
    await login(c, SEED.organizerA.email, SEED.organizerA.password);
    await pool.query(`UPDATE sessions SET expires_at = now() - interval '1 minute'`);
    const res = await c.get('/organizador');
    assert.equal(res.status, 302);
  });

  it('nome com HTML é escapado no layout', async () => {
    const c = app.client();
    await c.post('/cadastro', { name: '<script>alert(1)</script>', email: 'xss@example.com', password: 'segredo1' });
    const home = await c.get('/');
    assert.doesNotMatch(home.body, /<script>alert\(1\)<\/script>/);
    assert.match(home.body, /&lt;script&gt;/);
  });

  it('navegação muda conforme o papel', async () => {
    const visitor = await app.client().get('/');
    assert.match(visitor.body, /Entrar/);
    assert.match(visitor.body, /Criar conta/);
    const part = await (await loggedInSeed(app, 'participant')).get('/');
    assert.match(part.body, /Meus ingressos/);
    assert.doesNotMatch(part.body, /Área do organizador/);
    const org = await (await loggedInSeed(app, 'organizerA')).get('/');
    assert.match(org.body, /Área do organizador/);
    assert.doesNotMatch(org.body, /Meus ingressos/);
  });
});

describe('guards de papel', () => {
  it('visitante em /organizador é mandado para /entrar?next=', async () => {
    const res = await app.client().get('/organizador');
    assert.equal(res.status, 302);
    assert.equal(res.location, '/entrar?next=%2Forganizador');
  });

  it('participante recebe 403 sem dados do organizador', async () => {
    const c = await loggedInSeed(app, 'participant');
    const res = await c.get('/organizador');
    assert.equal(res.status, 403);
    assert.match(res.body, /Acesso restrito/);
    assert.doesNotMatch(res.body, /Olá,/);
  });

  it('organizador acessa /organizador', async () => {
    const c = await loggedInSeed(app, 'organizerA');
    const res = await c.get('/organizador');
    assert.equal(res.status, 200);
    assert.match(res.body, /Área do organizador/);
  });

  it('seguir o redirect do visitante cai no login com next preservado', async () => {
    const res = await app.client().get('/organizador', { follow: true });
    assert.equal(res.status, 200);
    assert.match(res.body, /name="next" value="\/organizador"/);
  });

  it('organizador autenticado com cadastro novo (createOrganizer) entra na área', async () => {
    const { client } = await createOrganizer(app);
    assert.equal((await client.get('/organizador')).status, 200);
    const { client: p } = await createParticipant(app);
    assert.equal((await p.get('/organizador')).status, 403);
  });
});

describe('seats (R05)', () => {
  it('só pending e confirmed ocupam vaga', async () => {
    assert.deepEqual([...OCCUPYING_STATUSES], ['pending', 'confirmed']);
    const org = await createUser('organizer');
    const ev = await createEvent({ organizerId: org.id, capacity: 10 });
    for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded'] as const) {
      await createTicket({ eventId: ev.id, status });
    }
    assert.equal(await occupiedSeats(pool, ev.id), 2);
    assert.equal(availableSeats({ capacity: 10, status: 'published' }, 2), 8);
  });

  it('declined, cancelled e refunded não ocupam', async () => {
    const org = await createUser('organizer');
    const ev = await createEvent({ organizerId: org.id, capacity: 3 });
    await createTicket({ eventId: ev.id, status: 'declined' });
    await createTicket({ eventId: ev.id, status: 'cancelled' });
    await createTicket({ eventId: ev.id, status: 'refunded' });
    assert.equal(await occupiedSeats(pool, ev.id), 0);
  });

  it('contagem é por evento', async () => {
    const org = await createUser('organizer');
    const a = await createEvent({ organizerId: org.id });
    const b = await createEvent({ organizerId: org.id });
    await createTicket({ eventId: a.id, status: 'pending' });
    await createTicket({ eventId: a.id, status: 'confirmed' });
    await createTicket({ eventId: b.id, status: 'confirmed' });
    assert.equal(await occupiedSeats(pool, a.id), 2);
    assert.equal(await occupiedSeats(pool, b.id), 1);
  });

  it('disponíveis = lotação − ocupadas, nunca negativo', () => {
    assert.equal(availableSeats({ capacity: 5, status: 'published' }, 0), 5);
    assert.equal(availableSeats({ capacity: 5, status: 'draft' }, 3), 2);
    assert.equal(availableSeats({ capacity: 5, status: 'published' }, 5), 0);
    assert.equal(availableSeats({ capacity: 5, status: 'published' }, 9), 0);
  });

  it('evento cancelado tem zero disponíveis', () => {
    assert.equal(availableSeats({ capacity: 50, status: 'cancelled' }, 0), 0);
    assert.equal(availableSeats({ capacity: 50, status: 'cancelled' }, 10), 0);
  });

  it('occupiedSeats funciona dentro de transação (client)', async () => {
    const org = await createUser('organizer');
    const ev = await createEvent({ organizerId: org.id });
    await createTicket({ eventId: ev.id, status: 'pending' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      assert.equal(await occupiedSeats(client, ev.id), 1);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('availableSeatsSql concorda com o módulo em listagens (inclusive cancelado)', async () => {
    const org = await createUser('organizer');
    const open = await createEvent({ organizerId: org.id, capacity: 4 });
    const cancelled = await createEvent({ organizerId: org.id, capacity: 4, status: 'cancelled' });
    await createTicket({ eventId: open.id, status: 'pending' });
    await createTicket({ eventId: open.id, status: 'confirmed' });
    await createTicket({ eventId: open.id, status: 'declined' });
    await createTicket({ eventId: cancelled.id, status: 'confirmed' });
    const r = await pool.query<{ id: string; disp: number }>(
      `SELECT e.id, ${availableSeatsSql('e')} AS disp FROM events e WHERE e.id = ANY($1)`,
      [[open.id, cancelled.id]],
    );
    const byId = Object.fromEntries(r.rows.map((x) => [x.id, x.disp]));
    assert.equal(byId[open.id], 2);
    assert.equal(byId[cancelled.id], 0);
  });
});

describe('domínio: money, dates, ids', () => {
  it('formatBRL', () => {
    assert.equal(formatBRL(35000), 'R$ 350,00');
    assert.equal(formatBRL(5), 'R$ 0,05');
    assert.equal(formatBRL(123456789), 'R$ 1.234.567,89');
    assert.equal(formatBRL(0), 'R$ 0,00');
  });

  it('parseBRL', () => {
    assert.equal(parseBRL('150,00'), 15000);
    assert.equal(parseBRL('150.00'), 15000);
    assert.equal(parseBRL('150'), 15000);
    assert.equal(parseBRL(' 9,5 '), 950);
    assert.equal(parseBRL('0,99'), 99);
    for (const bad of ['', 'abc', '-5', '1,234', '1.2.3', '12,', ',50']) {
      assert.equal(parseBRL(bad), null, bad);
    }
  });

  it('dates trabalham em −03:00', () => {
    const d = parseLocalDateTime('2026-12-05T21:00')!;
    assert.equal(d.toISOString(), '2026-12-06T00:00:00.000Z');
    assert.equal(toIsoBrt(d), '2026-12-05T21:00:00-03:00');
    assert.equal(formatBrt(d), '05/12/2026 21:00');
    assert.equal(toInputValue(d), '2026-12-05T21:00');
  });

  it('dates: ida e volta, virada de dia e entradas inválidas', () => {
    const d = parseLocalDateTime('2027-01-01T01:30')!;
    assert.equal(toInputValue(d), '2027-01-01T01:30');
    assert.equal(d.toISOString(), '2027-01-01T04:30:00.000Z');
    assert.equal(parseLocalDateTime('2026-12-05T21:00:30')!.toISOString(), '2026-12-06T00:00:30.000Z');
    for (const bad of ['', 'ontem', '2026-02-30T10:00', '2026-12-05', '2026-12-05T25:00']) {
      assert.equal(parseLocalDateTime(bad), null, bad);
    }
  });

  it('ids e códigos de ingresso', () => {
    assert.match(newId('evt'), /^evt_[a-z2-7]{8}$/);
    assert.match(newId('tkt'), /^tkt_[a-z2-7]{8}$/);
    const codes = new Set(Array.from({ length: 200 }, () => newTicketCode()));
    assert.equal(codes.size, 200);
    for (const c of codes) assert.match(c, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  });
});

describe('helpers de teste', () => {
  it('createEvent e createTicket gravam o que se pede', async () => {
    const org = await createUser('organizer');
    const ev = await createEvent({ organizerId: org.id, name: 'Show', capacity: 7, priceCents: 15000, status: 'draft' });
    assert.equal(ev.status, 'draft');
    assert.equal(ev.capacity, 7);
    const t = await createTicket({
      eventId: ev.id,
      status: 'confirmed',
      buyerUserId: await userIdByEmail(SEED.participant.email),
      checkedIn: true,
    });
    assert.equal(t.status, 'confirmed');
    assert.ok(t.checked_in_at);
    assert.equal(t.code.length, 8);
  });
});
