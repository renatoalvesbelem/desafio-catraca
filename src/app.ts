import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { authRoutes } from './features/auth/routes.js';
import { cancellationRoutes } from './features/cancellation/routes.js';
import { checkinRoutes } from './features/checkin/routes.js';
import './features/dashboard/section.js'; // F07
import { eventRoutes } from './features/events/routes.js';
import { partnerRoutes } from './features/partner/routes.js';
import { purchaseRoutes } from './features/purchase/routes.js';
import { html } from './http/html.js';
import { page, sendPage } from './http/layout.js';
import { loadUser } from './http/session.js';

export type RouteRegistrar = (app: Express) => void;

/**
 * Rotas de cada feature, registradas nesta ordem depois de `authRoutes` (F01).
 * Cada feature acrescenta UMA linha aqui (e o import no topo):
 *
 *   F02: eventRoutes         (vitrine `/`, `/organizador`, `/organizador/eventos/...`, página pública do evento)
 *   F03: purchaseRoutes      (compra, `/meus-ingressos`)
 *   F04: partnerRoutes       (`/api/partner/...`)
 *   F05: checkinRoutes       (seção de check-in na gestão)
 *   F06: cancellationRoutes  (cancelamento na gestão)
 *   F07: import de dashboard/section (painel na gestão, sem rotas)
 */
export const featureRoutes: RouteRegistrar[] = [
  eventRoutes, // F02
  purchaseRoutes, // F03
  partnerRoutes, // F04
  checkinRoutes, // F05
  cancellationRoutes, // F06
  // F07 (painel) não tem rotas: a seção é registrada pelo import acima.
];

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(express.urlencoded({ extended: false }));
  // `/api/partner` (F04) faz o próprio parse de JSON: 401 vem antes e JSON inválido vira 422.
  app.use(loadUser);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  authRoutes(app);
  for (const register of featureRoutes) register(app);

  app.use((req: Request, res: Response) => {
    sendPage(
      res,
      page({
        title: 'Não encontrado',
        user: req.user,
        status: 404,
        body: html`<h1>Página não encontrada</h1>`,
      }),
    );
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    if (res.headersSent) return;
    sendPage(
      res,
      page({
        title: 'Erro',
        user: req.user,
        status: 500,
        body: html`<h1>Erro interno</h1><p>Algo deu errado. Tente novamente.</p>`,
      }),
    );
  });

  return app;
}
