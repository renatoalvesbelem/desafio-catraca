import type { Express, Request, Response } from 'express';
import { pool } from '../../db.js';
import { newId } from '../../domain/ids.js';
import { asyncHandler } from '../../http/async.js';
import { html, type Raw } from '../../http/html.js';
import { page, sendPage } from '../../http/layout.js';
import { createSession, destroySession, safeNext } from '../../http/session.js';
import { hashPassword, verifyPassword } from './password.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function loginPage(req: Request, opts: { error?: string; email?: string; next?: string | null; status?: number }) {
  const body: Raw = html`
<h1>Entrar</h1>
${opts.error ? html`<p class="error">${opts.error}</p>` : ''}
<form method="post" action="/entrar">
  <input type="hidden" name="next" value="${opts.next ?? ''}">
  <label for="email">E-mail</label>
  <input id="email" name="email" type="email" value="${opts.email ?? ''}" required>
  <label for="password">Senha</label>
  <input id="password" name="password" type="password" required>
  <p><button type="submit">Entrar</button></p>
</form>
<p>Não tem conta? <a href="/cadastro">Criar conta</a></p>`;
  return page({ title: 'Entrar', user: req.user, body, status: opts.status });
}

function signupPage(req: Request, opts: { error?: string; name?: string; email?: string; status?: number }) {
  const body: Raw = html`
<h1>Criar conta</h1>
${opts.error ? html`<p class="error">${opts.error}</p>` : ''}
<form method="post" action="/cadastro">
  <label for="name">Nome</label>
  <input id="name" name="name" value="${opts.name ?? ''}" required>
  <label for="email">E-mail</label>
  <input id="email" name="email" type="email" value="${opts.email ?? ''}" required>
  <label for="password">Senha (mínimo 6 caracteres)</label>
  <input id="password" name="password" type="password" required>
  <p><button type="submit">Criar conta</button></p>
</form>
<p>Já tem conta? <a href="/entrar">Entrar</a></p>`;
  return page({ title: 'Criar conta', user: req.user, body, status: opts.status });
}

export function authRoutes(app: Express): void {
  app.get('/cadastro', (req: Request, res: Response) => {
    if (req.user) return res.redirect(302, '/');
    sendPage(res, signupPage(req, {}));
  });

  app.post(
    '/cadastro',
    asyncHandler(async (req, res) => {
      const name = str(req.body?.name).trim();
      const email = str(req.body?.email).trim().toLowerCase();
      const password = str(req.body?.password);
      const fail = (error: string) => sendPage(res, signupPage(req, { error, name, email, status: 422 }));

      if (!name) return fail('Informe o nome');
      if (!EMAIL_RE.test(email)) return fail('Informe um e-mail válido');
      if (password.length < 6) return fail('A senha deve ter pelo menos 6 caracteres');

      const id = newId('usr');
      const hash = await hashPassword(password);
      const ins = await pool.query(
        `INSERT INTO users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'participant')
         ON CONFLICT (email) DO NOTHING`,
        [id, name, email, hash],
      );
      if (ins.rowCount === 0) return fail('E-mail já cadastrado');

      await createSession(res, id);
      res.redirect(302, '/');
    }),
  );

  app.get('/entrar', (req: Request, res: Response) => {
    if (req.user) return res.redirect(302, req.user.role === 'organizer' ? '/organizador' : '/');
    sendPage(res, loginPage(req, { next: safeNext(req.query.next) }));
  });

  app.post(
    '/entrar',
    asyncHandler(async (req, res) => {
      const email = str(req.body?.email).trim().toLowerCase();
      const password = str(req.body?.password);
      const next = safeNext(req.body?.next);

      const r = await pool.query<{ id: string; password_hash: string; role: string }>(
        'SELECT id, password_hash, role FROM users WHERE email = $1',
        [email],
      );
      const user = r.rows[0];
      const ok = user ? await verifyPassword(password, user.password_hash) : false;
      if (!user || !ok) {
        return sendPage(res, loginPage(req, { error: 'E-mail ou senha inválidos', email, next, status: 401 }));
      }

      await createSession(res, user.id);
      res.redirect(302, user.role === 'organizer' ? '/organizador' : next || '/');
    }),
  );

  app.post(
    '/sair',
    asyncHandler(async (req, res) => {
      await destroySession(req, res);
      res.redirect(302, '/');
    }),
  );
}
