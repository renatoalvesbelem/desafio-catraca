# F01 — Plataforma: spec

Wave 1. Base para todas as outras features: ambiente, banco, autenticação e a regra de vagas.

## Stack

- **Node 20 + TypeScript + Express 4**, HTML renderizado no servidor com template strings (sem framework de front). Poucas dependências, roda igual em qualquer máquina com Docker e o avaliador consegue exercitar tudo com `curl`.
- **PostgreSQL 16**. Precisamos de transação com lock de linha para R07 e de `UPDATE ... WHERE status = 'pending'` para R11; Postgres resolve os dois sem infraestrutura extra.
- Driver `pg`, sem ORM. SQL explícito facilita revisar as regras de concorrência.
- Testes com `node:test` executado via `tsx`. Checagem de tipos com `tsc --noEmit`.
- Hash de senha com `crypto.scrypt` (nativo, sem dependência nativa para compilar).

## Ambiente

- `Dockerfile` multi-stage: `deps` (npm ci), `build` (tsc → `dist/`), `runtime` (node dist/server.js), `test` (código-fonte + devDeps, comando `npm run typecheck && npm test`).
- `docker-compose.yml` (projeto `catraca`): serviços `db` (postgres:16-alpine, volume `catraca-db`, healthcheck `pg_isready`, sem porta publicada) e `app` (build target `runtime`, porta `3000:3000`, `depends_on: db: condition: service_healthy`, healthcheck em `GET /health`).
- `docker-compose.gates.yml` (projeto `catraca-gates`): `db` com `tmpfs` e `tests` (build target `test`, `DATABASE_URL` apontando para esse `db`, `GATEWAY_DELAY_SCALE=0.01`). Não publica porta; pode rodar com o produto no ar.
- `scripts/up.sh`: `docker compose up -d --build --wait` e imprime os endereços. `scripts/down.sh`: `docker compose down --remove-orphans`. `scripts/gates.sh`: `docker compose -p catraca-gates -f docker-compose.gates.yml up --build --abort-on-container-exit --exit-code-from tests`, sempre seguido de `down -v` (trap), propagando o código de saída dos testes.
- `package.json` com scripts `up`, `down`, `gates` (chamam os scripts), `build`, `start`, `typecheck`, `test` (`tsx --test --test-concurrency=1 test/*.test.ts`).

## Configuração (`src/config.ts`)

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | `3000` | porta HTTP |
| `DATABASE_URL` | `postgres://catraca:catraca@db:5432/catraca` | banco |
| `PARTNER_API_KEY` | `catraca-parceiro-local` | chave da API de parceiros |
| `GATEWAY_DELAY_SCALE` | `1` | multiplica os atrasos do gateway simulado (testes usam 0.01) |
| `GATEWAY_POLL_MS` | `200` | intervalo do worker do gateway |
| `SESSION_TTL_HOURS` | `72` | validade da sessão |

## Modelo de dados (`migrations/001_schema.sql`)

O esquema completo nasce aqui para que as features da wave paralela não briguem por migração.

```sql
users(id text pk, name text not null, email text unique not null /* minúsculo */,
      password_hash text not null, role text check (role in ('organizer','participant')),
      created_at timestamptz default now())
sessions(id text pk /* token aleatório 32 bytes hex */, user_id text fk users, expires_at timestamptz)
events(id text pk /* evt_xxxxxxxx */, organizer_id text fk users, name text, starts_at timestamptz,
       venue text, capacity int check (capacity >= 1), price_cents int check (price_cents > 0),
       status text check (status in ('draft','published','cancelled')) default 'draft',
       created_at, updated_at, published_at, cancelled_at)
tickets(id text pk /* tkt_xxxxxxxx */, event_id text fk events, code text unique /* 8 chars */,
        buyer_user_id text null fk users, buyer_email text not null,
        channel text check (channel in ('web','partner')),
        status text check (status in ('pending','confirmed','declined','cancelled','refunded')),
        price_cents int not null, checked_in_at timestamptz null, created_at, updated_at)
payments(id text pk, ticket_id text unique fk tickets, card_last4 text, outcome text check (outcome in ('approved','declined')),
         respond_at timestamptz not null, processed_at timestamptz null)
index tickets(event_id, status); index payments(respond_at) where processed_at is null
```

`src/migrate.ts` aplica arquivos de `migrations/` em ordem, registrando em `schema_migrations(name, applied_at)`, dentro de um advisory lock (`pg_advisory_lock`) para não correr duas vezes.

## Domínio compartilhado

- `src/domain/ids.ts`: `newId(prefix)` → `prefix_` + 8 caracteres base32 minúsculos aleatórios; `newTicketCode()` → 8 caracteres de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`.
- `src/domain/seats.ts` (R05):
  - `OCCUPYING_STATUSES = ['pending','confirmed']`
  - `occupiedSeats(q, eventId): Promise<number>` — `count(*)` de tickets nesses status. `q` é pool ou client (para usar dentro da transação que já trancou o evento).
  - `availableSeats(event: {capacity, status}, occupied): number` — `status === 'cancelled' ? 0 : max(0, capacity - occupied)`.
  - `availableSeatsSql(alias)` — fragmento SQL para listagens (`CASE WHEN e.status='cancelled' THEN 0 ELSE GREATEST(0, e.capacity - (SELECT count(*) ...)) END`).
- `src/domain/money.ts`: `formatBRL(cents)` → `R$ 350,00`; `parseBRL("150,00" | "150.00" | "150")` → cents ou `null`.
- `src/domain/dates.ts`: o produto trabalha em −03:00. `parseLocalDateTime("2026-12-05T21:00")` → `Date` (ou `null` se o texto for inválido); `toIsoBrt(date)` → `2026-12-05T21:00:00-03:00`; `formatBrt(date)` → `05/12/2026 21:00`; `toInputValue(date)` → `2026-12-05T21:00`.
- `src/db.ts`: `pool`, `withTransaction(fn)` (BEGIN/COMMIT/ROLLBACK com client dedicado).

## HTTP

- `src/app.ts`: `createApp()` monta express com `express.urlencoded`, `express.json` (só em `/api`), `loadUser`, rota `GET /health` e as rotas das features, nesta ordem: `authRoutes` (F01) e um array `featureRoutes` onde cada feature acrescenta a sua linha. Handler de erro genérico 500.
- `src/http/html.ts`: `h()` escapa HTML; `html` tagged template que escapa interpolações (com `raw()` para HTML confiável).
- `src/http/async.ts`: `asyncHandler(fn)` repassa rejeições de handlers async ao `next` (Express 4 não faz isso sozinho).
- `src/http/layout.ts`: `page({title, user, body, status?})` devolve `{status, html}` e `sendPage(res, page(...))` envia — HTML com `<nav>`: Vitrine (`/`); se participante, Meus ingressos (`/meus-ingressos`); se organizador, Área do organizador (`/organizador`); se logado, nome + botão Sair (POST `/sair`); senão Entrar e Criar conta.
- `src/http/session.ts`: cookie `catraca_sid` (httpOnly, SameSite=Lax). `loadUser` coloca `req.user` (`{id, name, email, role}`) ou `null`. `requireLogin`, `requireParticipant`, `requireOrganizer`: visitante → 302 para `/entrar?next=...`; papel errado → 403 com página "Acesso restrito" sem dados.

## Autenticação (`src/features/auth`)

- `GET /cadastro`, `POST /cadastro` (nome, email, senha ≥ 6 caracteres; e-mail normalizado em minúsculas; duplicado → 422 "E-mail já cadastrado"). Cria `participant` e já loga.
- `GET /entrar`, `POST /entrar` (credencial inválida → 401 "E-mail ou senha inválidos"). Após login, organizador vai para `/organizador`, participante para `next` ou `/`.
- `POST /sair` apaga a sessão e o cookie.

## Seed (`src/seed.ts`)

Roda a cada subida, depois das migrações. `INSERT ... ON CONFLICT (email) DO UPDATE SET password_hash, name, role` para os três usuários do AGENTS.md (idempotente e garante que as credenciais documentadas sempre funcionam). Não cria eventos. O arquivo também roda sozinho (`node dist/seed.js`, aplica migrações e seed e encerra o pool), para o avaliador conferir a idempotência.

## Rotas provisórias

As rotas ficam em `src/features/provisional.ts`, registradas depois de `featureRoutes`: a F02 as substitui registrando `/` e `/organizador` em `featureRoutes` e apagando o arquivo. F01 entrega `GET /` com o título "Vitrine" e lista vazia; F02 substitui. `GET /organizador` responde uma página simples protegida por `requireOrganizer`; F02 substitui.

## Testes (`test/f01-plataforma.test.ts`)

`test/helpers.ts` fornece `startTestApp()` (sobe `createApp()` em porta aleatória, roda migração e seed), `resetDb()` (TRUNCATE de tudo e seed de novo), um cliente HTTP simples com cookie jar (`client.get/post(form)`), e `login(email, senha)`.
