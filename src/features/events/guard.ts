import type { NextFunction, Request, Response } from 'express';
import { pool } from '../../db.js';
import { html } from '../../http/html.js';
import { page, sendPage } from '../../http/layout.js';
import { findEventOwnedBy } from './owned.js';
import type { EventRow } from './queries.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      event?: EventRow;
    }
  }
}

/**
 * Use DEPOIS de `requireOrganizer`. Carrega o evento por `id` E `organizer_id = req.user.id`;
 * se não achar, responde 404 sem nenhum dado do evento. Põe o evento em `res.locals.event`.
 * Toda rota sob `/organizador/eventos/:id` (inclusive F05–F07) deve usar este guard.
 */
export function requireOwnedEvent(req: Request, res: Response, next: NextFunction): void {
  findEventOwnedBy(pool, String(req.params.id), req.user!.id)
    .then((event) => {
      if (!event) {
        sendPage(
          res,
          page({
            title: 'Evento não encontrado',
            user: req.user,
            status: 404,
            body: html`<h1>Evento não encontrado</h1><p><a href="/organizador">Voltar à área do organizador</a></p>`,
          }),
        );
        return;
      }
      res.locals.event = event;
      next();
    })
    .catch(next);
}
