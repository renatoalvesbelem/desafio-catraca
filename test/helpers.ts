import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/features/auth/password.js';
import { pool } from '../src/db.js';
import { newId, newTicketCode } from '../src/domain/ids.js';
import { migrate } from '../src/migrate.js';
import { seed } from '../src/seed.js';

/** Resposta já lida: status, cabeçalhos, corpo em texto e atalhos. */
export interface HttpResponse {
  status: number;
  headers: Headers;
  body: string;
  /** Valor do cabeçalho Location (ou null). */
  location: string | null;
  /** Corpo interpretado como JSON (lança se não for JSON). */
  json<T = any>(): T;
}

export interface RequestOptions {
  headers?: Record<string, string>;
  /** Segue redirects (padrão: não segue, para poder inspecionar o 302). */
  follow?: boolean;
}

/** Cliente HTTP com cookie jar. Não segue redirects por padrão. */
export class HttpClient {
  private cookies = new Map<string, string>();

  constructor(readonly baseUrl: string) {}

  get cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  cookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  clearCookies(): void {
    this.cookies.clear();
  }

  async request(
    method: string,
    path: string,
    init: { body?: string; contentType?: string } & RequestOptions = {},
  ): Promise<HttpResponse> {
    let url = new URL(path, this.baseUrl).toString();
    let m = method;
    let body = init.body;
    let contentType = init.contentType;
    for (let hops = 0; hops < 10; hops++) {
      const headers: Record<string, string> = { ...(init.headers ?? {}) };
      if (contentType) headers['content-type'] = contentType;
      const cookie = this.cookieHeader;
      if (cookie) headers.cookie = cookie;
      const res = await fetch(url, { method: m, headers, body, redirect: 'manual' });
      this.storeCookies(res.headers);
      const text = await res.text();
      const location = res.headers.get('location');
      if (init.follow && location && res.status >= 300 && res.status < 400) {
        url = new URL(location, url).toString();
        m = 'GET';
        body = undefined;
        contentType = undefined;
        continue;
      }
      return {
        status: res.status,
        headers: res.headers,
        body: text,
        location,
        json: <T = any>() => JSON.parse(text) as T,
      };
    }
    throw new Error('redirects demais');
  }

  get(path: string, opts: RequestOptions = {}): Promise<HttpResponse> {
    return this.request('GET', path, opts);
  }

  /** POST de formulário (`application/x-www-form-urlencoded`). */
  post(path: string, form: Record<string, string> = {}, opts: RequestOptions = {}): Promise<HttpResponse> {
    return this.request('POST', path, {
      ...opts,
      body: new URLSearchParams(form).toString(),
      contentType: 'application/x-www-form-urlencoded',
    });
  }

  /** POST com corpo JSON (para `/api`). Aceita string crua para testar JSON inválido. */
  postJson(path: string, data: unknown, opts: RequestOptions = {}): Promise<HttpResponse> {
    return this.request('POST', path, {
      ...opts,
      body: typeof data === 'string' ? data : JSON.stringify(data),
      contentType: 'application/json',
    });
  }

  private storeCookies(headers: Headers): void {
    for (const line of headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(';').map((s) => s.trim());
      const i = pair.indexOf('=');
      if (i < 0) continue;
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      const maxAge = attrs.find((a) => a.toLowerCase().startsWith('max-age='));
      const expires = attrs.find((a) => a.toLowerCase().startsWith('expires='));
      const expired =
        value === '' ||
        (maxAge !== undefined && Number(maxAge.split('=')[1]) <= 0) ||
        (expires !== undefined && new Date(expires.slice(8)).getTime() <= Date.now());
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
}

export interface TestApp {
  baseUrl: string;
  /** Novo cliente HTTP (sem cookies). */
  client(): HttpClient;
  close(): Promise<void>;
}

/** Roda migração e seed, sobe `createApp()` em porta aleatória. */
export async function startTestApp(): Promise<TestApp> {
  await migrate();
  await seed();
  const server: Server = await new Promise((resolve) => {
    const s = createApp().listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    client: () => new HttpClient(baseUrl),
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      await pool.end();
    },
  };
}

/** Esvazia todas as tabelas do produto e roda a seed de novo. */
export async function resetDb(): Promise<void> {
  await pool.query('TRUNCATE payments, tickets, events, sessions, users RESTART IDENTITY CASCADE');
  await seed();
}

/** POST /entrar com o cliente informado; devolve a resposta (302 em caso de sucesso). */
export function login(client: HttpClient, email: string, password: string, next?: string): Promise<HttpResponse> {
  return client.post('/entrar', { email, password, ...(next ? { next } : {}) });
}

export const SEED = {
  organizerA: { email: 'organizador.a@catraca.dev', password: 'catraca-a' },
  organizerB: { email: 'organizador.b@catraca.dev', password: 'catraca-b' },
  participant: { email: 'participante@catraca.dev', password: 'catraca-p' },
} as const;

export interface TestUser {
  id: string;
  name: string;
  email: string;
  password: string;
  role: 'organizer' | 'participant';
}

let counter = 0;

/** Cria usuário direto no banco (organizador ou participante), com e-mail único. */
export async function createUser(
  role: 'organizer' | 'participant',
  overrides: Partial<Omit<TestUser, 'id' | 'role'>> = {},
): Promise<TestUser> {
  counter += 1;
  const user: TestUser = {
    id: newId('usr'),
    name: overrides.name ?? `${role === 'organizer' ? 'Organizador' : 'Participante'} Teste ${counter}`,
    email: overrides.email ?? `${role}.${Date.now().toString(36)}.${counter}@example.com`,
    password: overrides.password ?? 'senha-teste',
    role,
  };
  await pool.query(`INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)`, [
    user.id,
    user.name,
    user.email.toLowerCase(),
    await hashPassword(user.password),
    role,
  ]);
  return user;
}

export interface LoggedIn {
  client: HttpClient;
  user: TestUser;
}

/** Cria um usuário novo e devolve um cliente já logado como ele. */
export async function loggedInAs(
  app: TestApp,
  role: 'organizer' | 'participant',
  overrides: Partial<Omit<TestUser, 'id' | 'role'>> = {},
): Promise<LoggedIn> {
  const user = await createUser(role, overrides);
  const client = app.client();
  const res = await login(client, user.email, user.password);
  if (res.status !== 302) throw new Error(`login de teste falhou: ${res.status}`);
  return { client, user };
}

export const createOrganizer = (app: TestApp, overrides: Partial<Omit<TestUser, 'id' | 'role'>> = {}) =>
  loggedInAs(app, 'organizer', overrides);

export const createParticipant = (app: TestApp, overrides: Partial<Omit<TestUser, 'id' | 'role'>> = {}) =>
  loggedInAs(app, 'participant', overrides);

/** Cliente logado com uma das contas da seed. */
export async function loggedInSeed(app: TestApp, which: keyof typeof SEED): Promise<HttpClient> {
  const client = app.client();
  const res = await login(client, SEED[which].email, SEED[which].password);
  if (res.status !== 302) throw new Error(`login da seed falhou: ${res.status}`);
  return client;
}

export async function userIdByEmail(email: string): Promise<string> {
  const r = await pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  if (!r.rows[0]) throw new Error(`usuário ${email} não existe`);
  return r.rows[0].id;
}

export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  venue: string;
  capacity: number;
  price_cents: number;
  status: 'draft' | 'published' | 'cancelled';
}

export interface EventInput {
  organizerId: string;
  name?: string;
  startsAt?: Date;
  venue?: string;
  capacity?: number;
  priceCents?: number;
  status?: 'draft' | 'published' | 'cancelled';
}

/** Insere evento direto no banco (só para testes). Padrão: publicado, daqui a 30 dias, 10 vagas, R$ 100,00. */
export async function createEvent(input: EventInput): Promise<EventRow> {
  const status = input.status ?? 'published';
  const r = await pool.query<EventRow>(
    `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status, published_at, cancelled_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
             CASE WHEN $8 IN ('published', 'cancelled') THEN now() END,
             CASE WHEN $8 = 'cancelled' THEN now() END)
     RETURNING id, organizer_id, name, starts_at, venue, capacity, price_cents, status`,
    [
      newId('evt'),
      input.organizerId,
      input.name ?? 'Evento de teste',
      input.startsAt ?? new Date(Date.now() + 30 * 24 * 3600 * 1000),
      input.venue ?? 'Bar do Teste',
      input.capacity ?? 10,
      input.priceCents ?? 10000,
      status,
    ],
  );
  return r.rows[0];
}

export interface TicketRow {
  id: string;
  event_id: string;
  code: string;
  buyer_user_id: string | null;
  buyer_email: string;
  channel: 'web' | 'partner';
  status: 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
  price_cents: number;
  checked_in_at: Date | null;
}

export interface TicketInput {
  eventId: string;
  status?: TicketRow['status'];
  buyerUserId?: string | null;
  buyerEmail?: string;
  channel?: 'web' | 'partner';
  priceCents?: number;
  code?: string;
  checkedIn?: boolean;
}

/** Insere ingresso direto no banco (só para testes; produto usa `purchaseTicket`). */
export async function createTicket(input: TicketInput): Promise<TicketRow> {
  const r = await pool.query<TicketRow>(
    `INSERT INTO tickets (id, event_id, code, buyer_user_id, buyer_email, channel, status, price_cents, checked_in_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9::boolean THEN now() END)
     RETURNING id, event_id, code, buyer_user_id, buyer_email, channel, status, price_cents, checked_in_at`,
    [
      newId('tkt'),
      input.eventId,
      input.code ?? newTicketCode(),
      input.buyerUserId ?? null,
      input.buyerEmail ?? 'comprador@example.com',
      input.channel ?? 'web',
      input.status ?? 'pending',
      input.priceCents ?? 10000,
      input.checkedIn ?? false,
    ],
  );
  return r.rows[0];
}
