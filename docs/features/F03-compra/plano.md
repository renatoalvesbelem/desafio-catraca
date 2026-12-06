# F03 — Compra e ingressos: plano

1. `queries.ts` e `labels.ts`: tipo `TicketRow`, consultas e rótulos.
2. `gateway.ts`: `decide`, `requestAuthorization`, `applyGatewayResponse`, `processDuePayments`, `startGatewayWorker`/`stopGatewayWorker`; iniciar o worker em `server.ts`.
3. `service.ts`: `purchaseTicket` com a ordem de verificações e o lock por evento.
4. `routes.ts`: `/eventos/:id`, `/eventos/:id/comprar`, `/meus-ingressos`; registrar em `app.ts`; link de "Meus ingressos" já existe no layout.
5. Testes `test/f03-compra.test.ts`, incluindo a rajada concorrente repetida.
6. Gates verdes; conferir à mão com `up.sh`: compra com `4000000000000001` aparece pendente e confirma em menos de 5 s.
