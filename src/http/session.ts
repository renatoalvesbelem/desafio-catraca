import { randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { pool } from '../db.js';
import { html } from './html.js';
import { page, sendPage, type SessionUser } from './layout.js';

export const COOKIE_NAME = 'catraca_sid';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user: SessionUser | null;
    }
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function getSessionId(req: Request): string | null {
  return parseCookies(req.headers.cookie)[COOKIE_NAME] || null;
}

/** Cria a sessão no banco e grava o cookie `catraca_sid` (httpOnly, SameSite=Lax). */
export async function createSession(res: Response, userId: string): Promise<void> {
  const id = randomBytes(32).toString('hex');
  const maxAge = config.sessionTtlHours * 3600;
  await pool.query(`INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))`, [
    id,
    userId,
    maxAge,
  ]);
  res.cookie(COOKIE_NAME, id, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: maxAge * 1000 });
}

/** Apaga a sessão do banco e o cookie. */
export async function destroySession(req: Request, res: Response): Promise<void> {
  const sid = getSessionId(req);
  if (sid) await pool.query('DELETE FROM sessions WHERE id = $1', [sid]);
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'lax', path: '/' });
}

/** Coloca `req.user` (`{id, name, email, role}`) ou `null`. */
export async function loadUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  req.user = null;
  try {
    const sid = getSessionId(req);
    if (sid) {
      const r = await pool.query<SessionUser>(
        `SELECT u.id, u.name, u.email, u.role
           FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.id = $1 AND s.expires_at > now()`,
        [sid],
      );
      req.user = r.rows[0] ?? null;
    }
    next();
  } catch (err) {
    next(err);
  }
}

/** Só aceita caminhos internos como destino pós-login (evita redirect aberto). */
export function safeNext(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  return value;
}

function redirectToLogin(req: Request, res: Response): void {
  res.redirect(302, `/entrar?next=${encodeURIComponent(req.originalUrl)}`);
}

function forbidden(req: Request, res: Response): void {
  sendPage(
    res,
    page({
      title: 'Acesso restrito',
      user: req.user,
      status: 403,
      body: html`<h1>Acesso restrito</h1><p>Você não tem permissão para acessar esta página.</p>`,
    }),
  );
}

/** Visitante → 302 para `/entrar?next=...`. */
export function requireLogin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) return redirectToLogin(req, res);
  next();
}

/** Visitante → 302 para o login; organizador → 403 sem dados. */
export function requireParticipant(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) return redirectToLogin(req, res);
  if (req.user.role !== 'participant') return forbidden(req, res);
  next();
}

/** Visitante → 302 para o login; participante → 403 sem dados. */
export function requireOrganizer(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) return redirectToLogin(req, res);
  if (req.user.role !== 'organizer') return forbidden(req, res);
  next();
}
