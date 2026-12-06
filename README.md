# Catraca

MVP de venda de ingressos para eventos pequenos (show em bar, workshop, meetup): vitrine, compra com gateway de pagamento simulado, check-in, cancelamento com estorno, painel do organizador e API para parceiros.

Construído em modo agente a partir do brief: PRD → spec, plano e contrato por feature → implementação por agentes em waves (a última em paralelo) → avaliação de cada feature por um agente separado de quem implementou.

## Como rodar

**Pré-requisitos:** Linux ou macOS com Docker (Compose v2), Git e Bash. Node não é necessário na máquina: tudo roda em container. A porta 3000 precisa estar livre.

| O quê | Comando |
|---|---|
| Subir tudo (build, migrações e seed) | `./scripts/up.sh` |
| Derrubar tudo | `./scripts/down.sh` |
| Gates (typecheck + testes automatizados) | `./scripts/gates.sh` |

Os mesmos comandos existem como `npm run up`, `npm run down` e `npm run gates`.

- `up.sh` só termina quando o app responde ao healthcheck. A seed roda em toda subida e é idempotente.
- `down.sh` remove os containers e a rede do projeto. O volume do banco fica, então os dados sobrevivem a um down/up. Para zerar o banco: `docker volume rm catraca_catraca-db`.
- `gates.sh` sobe um Postgres descartável (tmpfs) num projeto compose separado (`catraca-gates`), roda `tsc --noEmit` e os testes, e derruba tudo no final. Não interfere no produto no ar.
- O gateway de pagamento é simulado e não precisa de nenhuma chave.

## Endereços

| | Endereço |
|---|---|
| Produto (`$WEB`) | http://localhost:3000 |
| API de parceiros (`$API`) | http://localhost:3000 (rotas em `/api/partner/...`) |
| Healthcheck | http://localhost:3000/health |

## Credenciais

| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.dev` | `catraca-a` |
| Organizador B | `organizador.b@catraca.dev` | `catraca-b` |
| Participante (seed) | `participante@catraca.dev` | `catraca-p` |

Chave de parceiro (`$KEY`, cabeçalho `X-Api-Key`): `catraca-parceiro-local`

```bash
curl -s -H "X-Api-Key: catraca-parceiro-local" http://localhost:3000/api/partner/events
```

## Mapa dos artefatos

| Artefato | Onde |
|---|---|
| PRD (features, provê/consome, grafo, waves, critérios, fora de escopo) | [`docs/prd.md`](docs/prd.md) |
| Porta de entrada dos agentes | [`AGENTS.md`](AGENTS.md) ([`CLAUDE.md`](CLAUDE.md) aponta para ele) |
| Estado do projeto | [`estado.json`](estado.json) |
| Fluxo do avaliador rodado na `main` (clone limpo, passos 1–18) | [`docs/fluxo-avaliador/`](docs/fluxo-avaliador/) |
| F01 Plataforma | [`docs/features/F01-plataforma/`](docs/features/F01-plataforma/) |
| F02 Eventos e vitrine | [`docs/features/F02-eventos/`](docs/features/F02-eventos/) |
| F03 Compra e ingressos | [`docs/features/F03-compra/`](docs/features/F03-compra/) |
| F04 API de parceiros | [`docs/features/F04-api-parceiros/`](docs/features/F04-api-parceiros/) |
| F05 Check-in | [`docs/features/F05-checkin/`](docs/features/F05-checkin/) |
| F06 Cancelamento | [`docs/features/F06-cancelamento/`](docs/features/F06-cancelamento/) |
| F07 Painel | [`docs/features/F07-painel/`](docs/features/F07-painel/) |

Cada pasta de feature tem `spec.md`, `plano.md`, `contrato.md` e `avaliacoes/` (um relatório por rodada de avaliação, nunca editado depois do commit).

### Waves e PRs

| Wave | Features | Como foi integrada |
|---|---|---|
| W1 | F01 | branch `feat/F01-plataforma`, merge na `main` |
| W2 | F02 | branch `feat/F02-eventos`, merge na `main` |
| W3 | F03 | branch `feat/F03-compra`, merge na `main` |
| W4 (paralela) | F04, F05, F06, F07 | uma branch e um worktree por feature, implementadas ao mesmo tempo, integradas por PR |

PRs da wave paralela:

- F04 API de parceiros — https://github.com/renatoalvesbelem/desafio-catraca/pull/1
- F05 Check-in — https://github.com/renatoalvesbelem/desafio-catraca/pull/2
- F07 Painel — https://github.com/renatoalvesbelem/desafio-catraca/pull/3
- F06 Cancelamento — https://github.com/renatoalvesbelem/desafio-catraca/pull/4

## Decisões

### Stack

Node 20 + TypeScript + Express, HTML renderizado no servidor, PostgreSQL 16 e `pg` sem ORM, tudo em Docker Compose.

- A máquina do avaliador tem Docker e Node. Com tudo em container, subir é um comando só e não depende de versão local de nada.
- HTML no servidor, sem SPA: menos peças, e dá para exercitar a interface inteira com `curl` (cookies + formulários). Isso ajudou a escrever contratos verificáveis por comando.
- Postgres porque as duas regras mais delicadas (lotação sob concorrência e cancelamento × resposta do gateway) se resolvem com transação e lock de linha, sem fila nem infraestrutura extra.
- SQL explícito, sem ORM, para que as regras de concorrência fiquem visíveis na revisão.
- Poucas dependências: `express` e `pg` em produção. Testes com `node:test` via `tsx`, hash de senha com `crypto.scrypt`.

### R07: lotação garantida sob concorrência

Toda compra, da vitrine ou da API, passa por uma única função (`purchaseTicket`, em `src/features/purchase/service.ts`), que:

1. abre uma transação e faz `SELECT ... FROM events WHERE id = $1 FOR UPDATE`;
2. conta as vagas ocupadas (`pending` + `confirmed`) já dentro da transação;
3. se houver vaga, insere o ingresso `pending` e o pedido ao gateway, e faz commit.

O lock na linha do evento serializa as compras daquele evento. A segunda transação espera a primeira terminar e, como o Postgres relê a linha depois do lock, já conta o ingresso recém-criado. A contagem nunca fica velha, então as vagas ocupadas não passam da lotação. Edição de lotação e cancelamento usam o mesmo lock, e eventos diferentes não disputam entre si.

Como foi provado:
- teste automatizado com 30 chamadas paralelas a `purchaseTicket` num evento de lotação 5, repetido 5 vezes em eventos novos, que precisa dar exatamente 5 sucessos;
- teste HTTP com rajada de 30 requisições na API (e outra na vitrine) em evento de lotação 5, que precisa dar 5 × 202 e 25 × 409;
- a rajada do passo 15 do fluxo (`seq 30 | xargs -P 30 curl ...`), rodada várias vezes em eventos novos durante as avaliações.

### Resposta assíncrona do gateway

O gateway é tratado como serviço externo que responde depois:

- Na compra, dentro da mesma transação que cria o ingresso, gravamos um pedido em `payments` com o resultado decidido pelo final do cartão e o horário da resposta (`respond_at`). Só os 4 últimos dígitos são guardados. A requisição responde na hora, com o ingresso `pending`.
- Um worker dentro do app consulta `payments` a cada 200 ms, pega os pedidos vencidos com `FOR UPDATE SKIP LOCKED` e aplica a resposta com `UPDATE tickets SET status = $2 WHERE id = $1 AND status = 'pending'`.
- Esse `AND status = 'pending'` resolve R11: se o evento foi cancelado antes de o gateway responder, o ingresso já está `cancelled`, e a resposta tardia não muda nada.
- Como o pedido fica no banco, um restart do app não perde respostas pendentes.
- Atrasos: 2–4,5 s para os cartões rápidos e 30–39 s para os lentos, dentro das faixas do brief e com folga para o intervalo do worker. `GATEWAY_DELAY_SCALE` reduz os atrasos nos testes; o padrão (1) é o do avaliador.

### Avaliação isolada do implementador

- Cada feature foi implementada por um subagente (Claude Code, modelo Sonnet) com o brief da feature: AGENTS.md, PRD, spec, plano e contrato.
- A avaliação foi feita por outro subagente, criado do zero só para isso, sem o contexto de quem implementou. Ele recebeu só o caminho do repositório, a branch e a instrução de avaliar contra o `contrato.md`.
- O avaliador sobe o ambiente do zero (banco limpo), executa cada item com `curl`/`psql`/gates e grava um relatório novo em `avaliacoes/`, com data, commit avaliado, ferramenta, modelo e veredito com evidência por item. O commit contém só o relatório e o `estado.json`.
- O avaliador não corrige código. Item reprovado volta para correção e gera um relatório novo.
- Na wave paralela, cada avaliador rodou no worktree da feature, com projeto compose e porta próprios (`CATRACA_PROJECT`/`CATRACA_PORT`), para não esbarrar nos outros.

## Estrutura

```
src/
  app.ts, server.ts, config.ts, db.ts, migrate.ts, seed.ts
  domain/        vagas (R05), ids, dinheiro, datas
  http/          layout, sessão, guards de papel
  features/      auth, events, purchase, partner, checkin, cancellation, dashboard
migrations/      esquema SQL
test/            um arquivo de teste por feature
scripts/         up.sh, down.sh, gates.sh
docs/            PRD e pastas das features
```
