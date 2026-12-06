# F04 — API de parceiros: plano

1. Branch `feat/F04-api-parceiros` em worktree próprio, a partir da `main` com F01–F03.
2. `src/features/partner/routes.ts`: `requireApiKey`, parser JSON com erro 422, as três rotas, 404 genérico.
3. Registrar o router em `app.ts` (uma linha em `featureRoutes`).
4. `test/f04-api-parceiros.test.ts` cobrindo o contrato, incluindo a rajada HTTP concorrente.
5. Gates verdes; rodar com `up.sh` o `curl` + `xargs -P 30` do contrato algumas vezes.
6. Abrir PR para a `main`.
