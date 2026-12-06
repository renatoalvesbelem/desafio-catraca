import type { Express } from 'express';
import { pool } from '../../db.js';
import { asyncHandler } from '../../http/async.js';
import { requireOrganizer } from '../../http/session.js';
import { requireOwnedEvent } from '../events/guard.js';
import { renderManagementPage } from '../events/management.js';
import { findEventOwnedBy } from '../events/owned.js';
import { cancelEvent } from './service.js';
import { registerCancellationSection } from './section.js';

export function cancellationRoutes(app: Express): void {
  registerCancellationSection();

  app.post(
    '/organizador/eventos/:id/cancelar',
    requireOrganizer,
    requireOwnedEvent,
    asyncHandler(async (req, res) => {
      const eventId = res.locals.event!.id;
      const result = await cancelEvent(eventId, req.user!.id);
      if (!result.ok) {
        const fresh = await findEventOwnedBy(pool, eventId, req.user!.id);
        if (fresh) res.locals.event = fresh;
        return renderManagementPage(req, res, {
          status: 422,
          flash: { section: 'cancellation', message: 'Só eventos publicados podem ser cancelados', kind: 'error' },
        });
      }
      res.redirect(302, `/organizador/eventos/${eventId}`);
    }),
  );
}
