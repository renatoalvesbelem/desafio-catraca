import type { Express } from 'express';
import { asyncHandler } from '../../http/async.js';
import { requireOrganizer } from '../../http/session.js';
import { requireOwnedEvent } from '../events/guard.js';
import { renderManagementPage } from '../events/management.js';
import { checkIn } from './service.js';
import { registerCheckinSection } from './section.js';

export function checkinRoutes(app: Express): void {
  registerCheckinSection();

  app.post(
    '/organizador/eventos/:id/checkin',
    requireOrganizer,
    requireOwnedEvent,
    asyncHandler(async (req, res) => {
      const raw = typeof req.body?.code === 'string' ? req.body.code : '';
      const { result, message } = await checkIn(res.locals.event!.id, raw);
      return renderManagementPage(req, res, {
        flash: { section: 'checkin', message, kind: result === 'ok' ? 'ok' : 'error' },
      });
    }),
  );
}
