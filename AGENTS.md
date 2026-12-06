# AGENTS.md

Porta de entrada para qualquer agente (implementador, avaliador ou corretor) que for mexer na Catraca. Leia inteiro antes de começar.

## Comandos

| O quê | Comando | Observação |
|---|---|---|
| Subir tudo | `./scripts/up.sh` | build + migrações + seed; produto em `http://localhost:3000` |
| Derrubar tudo | `./scripts/down.sh` | para e remove containers e rede do projeto (o volume do banco fica) |
| Gates | `./scripts/gates.sh` | typecheck + testes em containers isolados (projeto compose `catraca-gates`); não precisa do produto no ar |
| Logs | `docker compose logs -f app` | |

Também existem os atalhos `npm run up`, `npm run down` e `npm run gates`, que chamam os mesmos scripts.

**Trabalhando em worktree em paralelo com outros agentes?** Os três scripts aceitam `CATRACA_PROJECT` (nome do projeto compose, padrão `catraca`) e `up.sh` aceita `CATRACA_PORT` (padrão `3000`). Use valores próprios por worktree, por exemplo `CATRACA_PROJECT=f05 CATRACA_PORT=3105 ./scripts/up.sh`, `CATRACA_PROJECT=f05 ./scripts/gates.sh` e `CATRACA_PROJECT=f05 ./scripts/down.sh`. O volume do banco fica `<projeto>_catraca-db`. Sem as variáveis, tudo funciona como descrito acima (é o modo do avaliador).

Desenvolvimento local fora do Docker não é necessário. Se quiser rodar os testes direto na máquina, suba um Postgres e use `DATABASE_URL=... npm test`.

## Contas da seed e chave de parceiro

| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.dev` | `catraca-a` |
| Organizador B | `organizador.b@catraca.dev` | `catraca-b` |
| Participante | `participante@catraca.dev` | `catraca-p` |

Chave de parceiro: `catraca-parceiro-local` (cabeçalho `X-Api-Key`).

## Mapa dos artefatos

- `docs/prd.md` — features, provê/consome, grafo, waves e critérios (inclusive cross-feature X01–X14).
- `docs/features/Fxx-nome/spec.md` — decisões técnicas da feature.
- `docs/features/Fxx-nome/plano.md` — etapas de implementação.
- `docs/features/Fxx-nome/contrato.md` — o que o avaliador exercita e o mapeamento critério → item.
- `docs/features/Fxx-nome/avaliacoes/` — relatórios de avaliação, um arquivo por rodada.
- `estado.json` — status de cada feature e caminho do relatório mais recente.

## Estrutura do código

```
src/
  server.ts            sobe: migra, roda a seed, inicia o worker do gateway, escuta a porta
  app.ts               createApp(): monta o express e registra as rotas de cada feature
  config.ts            variáveis de ambiente e padrões
  db.ts                pool do pg e withTransaction()
  migrate.ts           aplica migrations/*.sql em ordem
  seed.ts              seed idempotente
  http/                layout HTML, escape, middlewares de sessão e papel
  domain/              regras compartilhadas (seats.ts, ids.ts, money.ts, dates.ts)
  features/<nome>/     código de cada feature (auth, events, purchase, partner, checkin, cancellation, dashboard)
migrations/            SQL versionado (o esquema completo nasce em F01)
test/                  testes (node:test via tsx), um arquivo por feature
```

## Regras do projeto

1. **Uma feature por branch.** Nome `feat/Fxx-nome`. Não altere código de outra feature além do necessário para registrar rotas ou seções.
2. **Siga a spec e o contrato da feature.** Se precisar mudar uma decisão, atualize a spec no mesmo commit e explique no PR.
3. **Toda compra passa por `purchaseTicket`** (F03). Ninguém insere ingresso direto no banco fora de testes.
4. **Toda mudança de status vinda do gateway passa por `applyGatewayResponse`**, que só altera ingresso `pending`.
5. **Vagas sempre via `src/domain/seats.ts`.** Não recalcule ocupação em outro lugar.
6. **Rotas de evento do organizador usam `requireOwnedEvent`** (F02). Evento de outro organizador responde 404 sem dados.
7. **Mensagens e rótulos são os do brief, exatos** (`Ingressos esgotados`, mensagens de check-in, nomes do painel, rótulos de status).
8. **Gates verdes antes de abrir PR.** Teste novo para cada critério da feature que dá para automatizar.
9. **Quem implementa não avalia.** A avaliação é feita por outra sessão/subagente de contexto vazio, que grava um relatório novo em `avaliacoes/` e nunca edita relatórios antigos.
10. **Atualize `estado.json`** ao concluir implementação (`implementada`) e depois de cada avaliação (`concluida` só se o relatório mais recente aprovar tudo).
11. Commits pequenos, mensagem em português no imperativo (`feat(F03): ...`, `fix(F05): ...`, `docs: ...`).

## Como avaliar uma feature

1. `./scripts/down.sh && ./scripts/up.sh` no commit avaliado (anote o hash com `git rev-parse --short HEAD`).
2. Execute cada item do `contrato.md` da feature, guardando a evidência (comando + saída, resposta HTTP).
3. Grave `docs/features/Fxx-nome/avaliacoes/AAAA-MM-DD-NN.md` com data, commit avaliado, ferramenta e modelo, e o veredito de cada item (aprovado/reprovado + evidência).
4. Faça commit só do relatório (e do `estado.json`). O relatório nunca é editado depois.
