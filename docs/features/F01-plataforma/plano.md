# F01 — Plataforma: plano

1. **Projeto Node/TS**: `package.json`, `tsconfig.json` (strict, ES2022, NodeNext), dependências (`express`, `pg`; dev: `typescript`, `tsx`, `@types/express`, `@types/pg`, `@types/node`), `package-lock.json`, `.gitignore`, `.dockerignore`.
2. **Docker**: `Dockerfile` multi-stage, `docker-compose.yml`, `docker-compose.gates.yml`.
3. **Scripts**: `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh` (executáveis, `set -euo pipefail`).
4. **Config, banco e migração**: `src/config.ts`, `src/db.ts`, `src/migrate.ts`, `migrations/001_schema.sql`.
5. **Domínio**: `ids.ts`, `seats.ts`, `money.ts`, `dates.ts`.
6. **HTTP base**: `html.ts`, `layout.ts`, `session.ts`, `app.ts`, `server.ts`, `GET /health`.
7. **Auth**: cadastro, login, logout; rotas provisórias `/` e `/organizador`.
8. **Seed** idempotente.
9. **Testes**: helpers + `test/f01-plataforma.test.ts` (seats, money, dates, cadastro/login/logout, guards, seed 2×).
10. **Verificação manual**: `up.sh`, login das três contas com curl, `down.sh`, `up.sh` de novo, `gates.sh`.
