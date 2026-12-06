import { timingSafeEqual } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { config } from '../../config.js';
import { pool } from '../../db.js';
import { toIsoBrt } from '../../domain/dates.js';
import { asyncHandler } from '../../http/async.js';
import { listOnSaleEvents } from '../events/queries.js';
import { getTicketById } from '../purchase/queries.js';
import { purchaseTicket } from '../purchase/service.js';

function keyMatches(given: string | undefined): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(config.partnerApiKey);
  // Compara sempre buffers do mesmo tamanho; o tamanho só decide o resultado no fim.
  const padded = Buffer.alloc(b.length);
  a.copy(padded, 0, 0, b.length);
  return timingSafeEqual(padded, b) && a.length === b.length;
}

export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  if (!keyMatches(req.header('x-api-key'))) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }
  next();
}

export function partnerRouter(): Router {
  const router = Router();

  router.use(requireApiKey);
  router.use(express.json({ limit: '10kb' }));

  router.get(
    '/events',
    asyncHandler(async (_req, res) => {
      const events = await listOnSaleEvents(pool);
      res.json(
        events.map((e) => ({
          id: e.id,
          name: e.name,
          startsAt: toIsoBrt(e.startsAt),
          priceCents: e.priceCents,
          availableSeats: e.availableSeats,
        })),
      );
    }),
  );

  router.post(
    '/events/:eventId/purchases',
    asyncHandler(async (req, res) => {
      const body: unknown = req.body;
      const obj = body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
      const result = await purchaseTicket({
        eventId: String(req.params.eventId),
        buyerEmail: obj.buyerEmail as string,
        cardNumber: obj.cardNumber as string,
        channel: 'partner',
        buyerUserId: null,
      });
      if (result.ok) {
        res.status(202).json({ ticketId: result.ticket.id, code: result.ticket.code, status: 'pending' });
        return;
      }
      const status = result.error === 'invalid_request' ? 422 : result.error === 'event_not_available' ? 404 : 409;
      res.status(status).json({ error: result.error });
    }),
  );

  router.get(
    '/tickets/:ticketId',
    asyncHandler(async (req, res) => {
      const t = await getTicketById(pool, String(req.params.ticketId));
      if (!t) {
        res.status(404).json({ error: 'ticket_not_found' });
        return;
      }
      res.json({
        ticketId: t.id,
        code: t.code,
        eventId: t.eventId,
        status: t.status,
        checkedIn: t.checkedInAt !== null,
      });
    }),
  );

  router.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.parse.failed' || e?.type === 'entity.too.large' || e?.type === 'charset.unsupported' || e?.type === 'encoding.unsupported') {
      res.status(422).json({ error: 'invalid_request' });
      return;
    }
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: 'internal_error' });
  });

  return router;
}

export const partnerRoutes = (app: express.Express): void => {
  app.use('/api/partner', partnerRouter());
};
