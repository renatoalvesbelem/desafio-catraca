import type { Express, Request } from 'express';
import { pool, withTransaction } from '../../db.js';
import { formatBrt } from '../../domain/dates.js';
import { newId } from '../../domain/ids.js';
import { formatBRL } from '../../domain/money.js';
import { occupiedSeats } from '../../domain/seats.js';
import { asyncHandler } from '../../http/async.js';
import { html, type Raw } from '../../http/html.js';
import { page, sendPage } from '../../http/layout.js';
import { requireOrganizer } from '../../http/session.js';
import { requireOwnedEvent } from './guard.js';
import {
  errorList,
  eventFormFields,
  formValuesFromBody,
  renderManagementPage,
  STATUS_LABEL,
} from './management.js';
import { findEventOwnedBy } from './owned.js';
import { listEventsByOrganizer, listOnSaleEvents, type EventRow } from './queries.js';
import { validateEventInput } from './validation.js';

function newEventPage(req: Request, errors?: string[]) {
  const body: Raw = html`
<p><a href="/organizador">&larr; Meus eventos</a></p>
<h1>Novo evento</h1>
${errorList(errors)}
<form method="post" action="/organizador/eventos">${eventFormFields(formValuesFromBody(errors ? req.body : undefined))}
  <p><button type="submit">Criar evento</button></p>
</form>`;
  return page({ title: 'Novo evento', user: req.user, body, status: errors ? 422 : 200 });
}

export function eventRoutes(app: Express): void {
  app.get(
    '/',
    asyncHandler(async (req, res) => {
      const events = await listOnSaleEvents(pool);
      const body: Raw = html`<h1>Vitrine</h1>
${
  events.length === 0
    ? html`<p>Nenhum evento à venda no momento.</p>`
    : html`<ul>${events.map(
        (e) => html`<li><a href="/eventos/${e.id}">${e.name}</a> — ${formatBrt(e.startsAt)} — ${e.venue} — ${formatBRL(e.priceCents)}</li>`,
      )}</ul>`
}`;
      sendPage(res, page({ title: 'Vitrine', user: req.user, body }));
    }),
  );

  app.get(
    '/organizador',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      const events = await listEventsByOrganizer(pool, req.user!.id);
      const body: Raw = html`<h1>Área do organizador</h1>
<p><a href="/organizador/eventos/novo">Novo evento</a></p>
${
  events.length === 0
    ? html`<p>Você ainda não criou eventos.</p>`
    : html`<table><thead><tr><th>Evento</th><th>Data</th><th>Status</th></tr></thead><tbody>${events.map(
        (e: EventRow) =>
          html`<tr><td><a href="/organizador/eventos/${e.id}">${e.name}</a></td><td>${formatBrt(e.startsAt)}</td><td>${STATUS_LABEL[e.status]}</td></tr>`,
      )}</tbody></table>`
}`;
      sendPage(res, page({ title: 'Área do organizador', user: req.user, body }));
    }),
  );

  app.get('/organizador/eventos/novo', requireOrganizer, (req, res) => {
    sendPage(res, newEventPage(req));
  });

  app.post(
    '/organizador/eventos',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      const v = validateEventInput(req.body);
      if (!v.ok) return sendPage(res, newEventPage(req, v.errors));
      const id = newId('evt');
      await pool.query(
        `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')`,
        [id, req.user!.id, v.value.name, v.value.startsAt, v.value.venue, v.value.capacity, v.value.priceCents],
      );
      res.redirect(302, `/organizador/eventos/${id}`);
    }),
  );

  app.get(
    '/organizador/eventos/:id',
    requireOrganizer,
    requireOwnedEvent,
    asyncHandler(async (req, res) => {
      await renderManagementPage(req, res);
    }),
  );

  app.post(
    '/organizador/eventos/:id/editar',
    requireOrganizer,
    requireOwnedEvent,
    asyncHandler(async (req, res) => {
      const eventId = res.locals.event!.id;
      const outcome = await withTransaction(async (client) => {
        // Mesmo lock da compra: edição e compra não se atropelam.
        const event = await findEventOwnedBy(client, eventId, req.user!.id, true);
        if (!event) return { error: ['Evento não encontrado'] as string[] };
        res.locals.event = event;
        if (event.status === 'cancelled') return { error: ['Evento cancelado não pode ser editado'] };
        const v = validateEventInput(req.body);
        if (!v.ok) return { error: v.errors };
        const occupied = await occupiedSeats(client, eventId);
        if (v.value.capacity < occupied) {
          return { error: [`A lotação não pode ser menor que as vagas ocupadas (${occupied})`] };
        }
        await client.query(
          `UPDATE events SET name = $2, starts_at = $3, venue = $4, capacity = $5, price_cents = $6, updated_at = now()
            WHERE id = $1`,
          [eventId, v.value.name, v.value.startsAt, v.value.venue, v.value.capacity, v.value.priceCents],
        );
        return { error: null };
      });
      if (outcome.error) return renderManagementPage(req, res, { status: 422, formError: outcome.error });
      res.redirect(302, `/organizador/eventos/${eventId}`);
    }),
  );

  app.post(
    '/organizador/eventos/:id/publicar',
    requireOrganizer,
    requireOwnedEvent,
    asyncHandler(async (req, res) => {
      const eventId = res.locals.event!.id;
      const r = await pool.query(
        `UPDATE events SET status = 'published', published_at = now(), updated_at = now()
          WHERE id = $1 AND organizer_id = $2 AND status = 'draft'`,
        [eventId, req.user!.id],
      );
      if (r.rowCount === 0) {
        const fresh = await findEventOwnedBy(pool, eventId, req.user!.id);
        if (fresh) res.locals.event = fresh;
        return renderManagementPage(req, res, {
          status: 422,
          flash: { section: 'publicar', message: 'Só rascunhos podem ser publicados', kind: 'error' },
        });
      }
      res.redirect(302, `/organizador/eventos/${eventId}`);
    }),
  );
}
