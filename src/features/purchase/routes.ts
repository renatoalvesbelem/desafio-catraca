import type { Express, Request, Response } from 'express';
import { pool } from '../../db.js';
import { formatBrt } from '../../domain/dates.js';
import { formatBRL } from '../../domain/money.js';
import { availableSeats, occupiedSeats } from '../../domain/seats.js';
import { asyncHandler } from '../../http/async.js';
import { html, type Raw } from '../../http/html.js';
import { page, sendPage } from '../../http/layout.js';
import { requireParticipant } from '../../http/session.js';
import { findEventById, type EventRow } from '../events/queries.js';
import { TICKET_STATUS_LABEL } from './labels.js';
import { listTicketsByUser } from './queries.js';
import { purchaseTicket } from './service.js';

function unavailablePage(req: Request, res: Response): void {
  sendPage(
    res,
    page({
      title: 'Evento indisponível',
      user: req.user,
      status: 404,
      body: html`<h1>Evento indisponível</h1><p><a href="/">Voltar à vitrine</a></p>`,
    }),
  );
}

async function renderEventPage(
  req: Request,
  res: Response,
  event: EventRow,
  opts: { status?: number; error?: string } = {},
): Promise<void> {
  const available = availableSeats(event, await occupiedSeats(pool, event.id));
  let action: Raw;
  if (available <= 0) {
    action = html`<p class="error">Ingressos esgotados</p>`;
  } else if (req.user?.role === 'participant') {
    action = html`<form method="post" action="/eventos/${event.id}/comprar">
  <label for="cardNumber">Número do cartão</label>
  <input id="cardNumber" name="cardNumber" inputmode="numeric" autocomplete="off" required>
  <p><button type="submit">Comprar ingresso</button></p>
</form>`;
  } else {
    action = html`<p><a href="/entrar?next=${encodeURIComponent(`/eventos/${event.id}`)}">Entre para comprar</a></p>`;
  }
  const body = html`<h1>${event.name}</h1>
<ul>
  <li>Data: ${formatBrt(event.startsAt)}</li>
  <li>Local: ${event.venue}</li>
  <li>Preço: ${formatBRL(event.priceCents)}</li>
  <li>Vagas disponíveis: ${available}</li>
</ul>
${opts.error ? html`<p class="error">${opts.error}</p>` : ''}
${action}`;
  sendPage(res, page({ title: event.name, user: req.user, body, status: opts.status ?? 200 }));
}

export function purchaseRoutes(app: Express): void {
  app.get(
    '/eventos/:id',
    asyncHandler(async (req, res) => {
      const event = await findEventById(pool, String(req.params.id));
      if (!event || event.status !== 'published') return unavailablePage(req, res);
      await renderEventPage(req, res, event);
    }),
  );

  app.post(
    '/eventos/:id/comprar',
    requireParticipant,
    asyncHandler(async (req, res) => {
      const eventId = String(req.params.id);
      const result = await purchaseTicket({
        eventId,
        buyerEmail: req.user!.email,
        cardNumber: typeof req.body?.cardNumber === 'string' ? req.body.cardNumber.trim() : '',
        channel: 'web',
        buyerUserId: req.user!.id,
      });
      if (result.ok) return res.redirect(302, '/meus-ingressos');
      if (result.error === 'event_not_available') return unavailablePage(req, res);
      const event = await findEventById(pool, eventId);
      if (!event || event.status !== 'published') return unavailablePage(req, res);
      if (result.error === 'sold_out') return renderEventPage(req, res, event, { status: 409 });
      return renderEventPage(req, res, event, { status: 422, error: 'Número do cartão deve ter 16 dígitos' });
    }),
  );

  app.get(
    '/meus-ingressos',
    requireParticipant,
    asyncHandler(async (req, res) => {
      const tickets = await listTicketsByUser(pool, req.user!.id);
      const body =
        tickets.length === 0
          ? html`<h1>Meus ingressos</h1><p>Você ainda não comprou ingressos.</p>`
          : html`<h1>Meus ingressos</h1>
<table><thead><tr><th>Evento</th><th>Data</th><th>Status</th><th>Código</th><th>Check-in</th></tr></thead><tbody>${tickets.map(
              (t) =>
                html`<tr><td>${t.eventName}</td><td>${formatBrt(t.eventStartsAt)}</td><td>${TICKET_STATUS_LABEL[t.status]}</td><td>${t.code}</td><td>${t.checkedInAt ? 'Check-in feito' : ''}</td></tr>`,
            )}</tbody></table>`;
      sendPage(res, page({ title: 'Meus ingressos', user: req.user, body }));
    }),
  );
}
