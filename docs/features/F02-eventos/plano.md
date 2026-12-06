# F02 — Eventos e vitrine: plano

1. `queries.ts`: tipo `EventRow`, mapeamento de linha, `findEventById`, `listOnSaleEvents`, `listEventsByOrganizer`.
2. `validation.ts`: `validateEventInput` com as mensagens da spec.
3. `guard.ts`: `requireOwnedEvent`.
4. `management.ts`: registro de seções e `renderManagementPage`.
5. `routes.ts`: vitrine, lista do organizador, novo/criar, gestão, editar (transação com lock e R03), publicar. Substituir as rotas provisórias de F01 e registrar em `app.ts`.
6. Testes `test/f02-eventos.test.ts` cobrindo o contrato.
7. Gates verdes; conferir no navegador/curl o fluxo criar → publicar → vitrine.
