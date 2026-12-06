import type { Express } from 'express';
import { html } from '../http/html.js';
import { page, sendPage } from '../http/layout.js';
import { requireOrganizer } from '../http/session.js';

/**
 * Rotas provisórias da F01: vitrine vazia e área do organizador mínima.
 * Registradas DEPOIS de `featureRoutes` (ver app.ts), então a F02 as substitui
 * simplesmente registrando `/` e `/organizador` em `featureRoutes` e apagando este arquivo.
 */
export function provisionalRoutes(app: Express): void {
  app.get('/', (req, res) => {
    sendPage(
      res,
      page({
        title: 'Vitrine',
        user: req.user,
        body: html`<h1>Vitrine</h1><p>Nenhum evento à venda no momento.</p>`,
      }),
    );
  });

  app.get('/organizador', requireOrganizer, (req, res) => {
    sendPage(
      res,
      page({
        title: 'Área do organizador',
        user: req.user,
        body: html`<h1>Área do organizador</h1><p>Olá, ${req.user!.name}.</p>`,
      }),
    );
  });
}
