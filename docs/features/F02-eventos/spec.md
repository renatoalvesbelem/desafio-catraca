# F02 — Eventos do organizador e vitrine: spec

Wave 2. Consome F01 (sessão, `requireOrganizer`, layout, esquema `events`/`tickets`, `seats`, `dates`, `money`).

## Rotas (`src/features/events/routes.ts`)

| Método | Rota | Quem | O quê |
|---|---|---|---|
| GET | `/` | todos | vitrine: eventos `published` (não cancelados), ordenados por data, com nome, data (`formatBrt`), local, preço (`formatBRL`) e link `/eventos/{id}` |
| GET | `/organizador` | organizador | lista **só** os eventos do organizador logado (nome, data, status em português: Rascunho/Publicado/Cancelado), link para a gestão e botão "Novo evento" |
| GET | `/organizador/eventos/novo` | organizador | formulário: `name`, `startsAt` (`datetime-local`), `venue`, `capacity`, `price` (texto, aceita `100,00`/`100.00`/`100`) |
| POST | `/organizador/eventos` | organizador | cria rascunho; erro → 422 com o formulário e mensagens; sucesso → 302 para a gestão |
| GET | `/organizador/eventos/:id` | dono | página de gestão |
| POST | `/organizador/eventos/:id/editar` | dono | edita; erro → 422 na página de gestão com a mensagem |
| POST | `/organizador/eventos/:id/publicar` | dono | `draft` → `published`; outro status → 422 |

## Validação (R01, R03)

`validateEventInput(body, now)` devolve `{ ok, value, errors }`:
- `name` e `venue` obrigatórios (trim, até 120 caracteres).
- `startsAt` obrigatório e **no futuro** em relação a `now` → senão `A data de início precisa estar no futuro`.
- `capacity` inteiro ≥ 1 → senão `Lotação deve ser um número inteiro maior ou igual a 1`.
- `price` > 0 → senão `Preço deve ser maior que zero`.

Edição (`updateEvent`), dentro de `withTransaction`:
1. `SELECT ... FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE` (o mesmo lock que a compra usa, então edição e compra não se atropelam).
2. Status `cancelled` → rejeita: `Evento cancelado não pode ser editado` (R11).
3. Valida a entrada (data futura também na edição).
4. `occupied = occupiedSeats(client, id)`; se `capacity < occupied` → `A lotação não pode ser menor que as vagas ocupadas (N)` (R03).
5. `UPDATE events SET ... , updated_at = now()`. O preço novo vale só para compras futuras porque o ingresso guarda o próprio `price_cents` (F03).

Publicação: `UPDATE events SET status='published', published_at=now() WHERE id=$1 AND organizer_id=$2 AND status='draft'`; 0 linhas → 422 `Só rascunhos podem ser publicados`.

## Isolamento por organizador (R13)

`requireOwnedEvent` (`src/features/events/guard.ts`): roda depois de `requireOrganizer`, carrega o evento por `id` **e** `organizer_id = req.user.id`. Não achou → 404 com página "Evento não encontrado" (sem nome, números ou ingressos). Coloca o evento em `res.locals.event`. Toda rota sob `/organizador/eventos/:id` usa esse guard, inclusive as das features F05–F07.

## Página de gestão e registro de seções

`src/features/events/management.ts`:

```ts
export type ManagementSection = {
  id: string; order: number;
  render(ctx: { event: EventRow; user: User; req: Request; flash?: { section: string; message: string; kind: 'ok'|'error' } }): Promise<string>;
};
export function registerManagementSection(s: ManagementSection): void;
export async function renderManagementPage(req, res, opts?: { status?: number; flash?; formError?: string | string[] }): Promise<void>;
```

`formError` pode ser uma mensagem ou a lista de erros de validação (reexibe o formulário com o que foi enviado). Seções registradas também podem ser removidas em testes com `unregisterManagementSection(id)`.

A página mostra: nome, status, data, local, lotação, preço e URL da página; a seção **Dados do evento** (formulário de edição preenchido, só quando o status não é `cancelled`; se cancelado, o texto `Evento cancelado — edição bloqueada`); botão **Publicar** se `draft`; e depois as seções registradas, ordenadas por `order`. F05–F07 registram as suas em arquivos próprios e usam `renderManagementPage(req, res, { flash })` para responder seus POSTs na mesma página.

## Consultas exportadas (`src/features/events/queries.ts`)

- `findEventById(q, id)` → `EventRow | null` (sem filtro de dono; usado por F03/F04).
- `listOnSaleEvents(q)` → `Array<EventRow & { availableSeats: number }>` com `status = 'published'`, ordenado por `starts_at`, usando `availableSeatsSql` de F01. Usado pela vitrine e por F04.
- `EventRow = { id, organizerId, name, startsAt: Date, venue, capacity, priceCents, status, createdAt, publishedAt, cancelledAt }`.

## Testes (`test/f02-eventos.test.ts`)

Validação (datas passada/futura, lotação, preço com vírgula), criar → rascunho fora da vitrine, publicar → na vitrine, edição de lotação com ingressos inseridos direto no banco (pending/confirmed/declined), edição de evento cancelado (status alterado direto no banco) rejeitada e formulário ausente, isolamento A × B na lista e na URL direta (GET e POSTs de editar/publicar → 404), seção registrada de teste aparece na página.
