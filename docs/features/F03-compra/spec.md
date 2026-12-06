# F03 — Compra e ingressos: spec

Wave 3. Consome F01 (sessão de participante, `seats`, `ids`, esquema `tickets`/`payments`) e F02 (`findEventById`, vitrine que linka `/eventos/{id}`).

## Serviço de compra (`src/features/purchase/service.ts`)

Único caminho para criar ingresso, usado pela vitrine e pela API de parceiros (F04).

```ts
type PurchaseInput = { eventId: string; buyerEmail: string; cardNumber: string; channel: 'web' | 'partner'; buyerUserId?: string | null };
type PurchaseResult =
  | { ok: true; ticket: TicketRow }
  | { ok: false; error: 'invalid_request' | 'event_not_available' | 'sold_out' };
export async function purchaseTicket(input: PurchaseInput, now?: Date): Promise<PurchaseResult>;
```

Ordem das verificações (a mesma do contrato da API):
1. `invalid_request`: `cardNumber` não é exatamente 16 dígitos (`/^\d{16}$/`), ou `buyerEmail` ausente/mal formado (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`). Nada é gravado.
2. Abre `withTransaction` e faz `SELECT * FROM events WHERE id = $1 FOR UPDATE`. Inexistente ou `status <> 'published'` → `event_not_available`.
3. `occupied = occupiedSeats(client, eventId)`; `occupied >= capacity` → `sold_out`.
4. Insere o ingresso `pending` com `price_cents = event.price_cents` (preço vigente, R03), `code = newTicketCode()` (retry em violação de unicidade, até 5 vezes), `buyer_email`, `buyer_user_id`, `channel`.
5. Chama `gateway.requestAuthorization(client, { ticketId, cardNumber })`, que grava o pedido em `payments` **na mesma transação**.
6. COMMIT e retorna o ingresso. A resposta HTTP sai sem esperar o gateway (R06).

### Por que isso garante R07

Toda compra do mesmo evento serializa no `SELECT ... FOR UPDATE` da linha do evento: a segunda transação espera a primeira terminar e só então conta as vagas ocupadas, já enxergando o ingresso recém-inserido (READ COMMITTED relê depois do lock). Assim a contagem nunca fica velha e as vagas ocupadas não passam da lotação. Edição de lotação (F02) e cancelamento (F06) usam o mesmo lock. O lock é por evento, então eventos diferentes não disputam entre si.

## Gateway simulado (`src/features/purchase/gateway.ts`)

O gateway é tratado como externo: o pedido é registrado e a resposta chega depois, de forma assíncrona.

- `decide(cardNumber)` pelo final do cartão:

| Final | Resultado | Atraso base |
|---|---|---|
| `0001` | `approved` | aleatório entre 2 000 e 4 500 ms |
| `0002` | `declined` | 2 000–4 500 ms |
| `0003` | `approved` | 30 000–39 000 ms |
| `0004` | `declined` | 30 000–39 000 ms |
| outro | `declined` | 2 000–4 500 ms |

  As faixas ficam dentro das do brief (2–5 s e 30–40 s) com folga para o intervalo do worker, assim o `0001` confirma em menos de 5 s.
- `requestAuthorization` grava `payments(ticket_id, card_last4, outcome, respond_at = now() + atraso × GATEWAY_DELAY_SCALE)`. O cartão completo nunca é gravado.
- **Worker** (`startGatewayWorker()` / `stopGatewayWorker()`), iniciado em `server.ts`: a cada `GATEWAY_POLL_MS` (200 ms), numa transação, `SELECT ... FROM payments WHERE processed_at IS NULL AND respond_at <= now() ORDER BY respond_at LIMIT 50 FOR UPDATE SKIP LOCKED`; para cada um chama `applyGatewayResponse` e marca `processed_at = now()`. Como o pedido fica no banco, um restart do app não perde respostas pendentes.
- `applyGatewayResponse(q, ticketId, outcome)`:
  ```sql
  UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1 AND status = 'pending'
  ```
  com `$2 = 'confirmed'` ou `'declined'`. Se o ingresso já não está `pending` (por exemplo, cancelado por F06), nada muda (R11). Recusa libera a vaga automaticamente porque `declined` não ocupa (R05, R08).
- Testes chamam `processDuePayments()` diretamente ou usam `GATEWAY_DELAY_SCALE=0.01`.

## Interface do participante

| Método | Rota | O quê |
|---|---|---|
| GET | `/eventos/:id` | página pública do evento (só `published`; outros → 404 "Evento indisponível"): nome, data, local, preço, vagas disponíveis. Com vaga: formulário com `cardNumber` (participante logado) ou link "Entre para comprar" (visitante/organizador). Sem vaga: o texto `Ingressos esgotados` no lugar do formulário (R07). |
| POST | `/eventos/:id/comprar` | `requireParticipant`; chama `purchaseTicket({ channel: 'web', buyerUserId, buyerEmail: user.email })`. `ok` → 302 `/meus-ingressos`. `sold_out` → 409 com a página do evento e `Ingressos esgotados`. `invalid_request` → 422 `Número do cartão deve ter 16 dígitos`. `event_not_available` → 404 `Evento indisponível`. |
| GET | `/meus-ingressos` | `requireParticipant`; tabela com evento (nome e data), status (rótulo), código e "Check-in feito" quando houver; só ingressos com `buyer_user_id = req.user.id`, mais recentes primeiro. |

Rótulos (`src/features/purchase/labels.ts`): `pending` → `Pendente`, `confirmed` → `Confirmado`, `declined` → `Recusado`, `cancelled` → `Cancelado`, `refunded` → `Estornado`.

## Consultas exportadas (`src/features/purchase/queries.ts`)

- `getTicketById(q, id)` → `TicketRow | null`.
- `findTicketByCodeForEvent(q, code, eventId)` → `TicketRow | null` (para F05).
- `listTicketsByUser(q, userId)`.
- `TicketRow = { id, eventId, code, buyerUserId, buyerEmail, channel, status, priceCents, checkedInAt: Date | null, createdAt }`.

## Testes (`test/f03-compra.test.ts`)

Validação de cartão/e-mail, compra nasce `pending` e ocupa vaga, `0001` confirma e `0002` recusa (com escala reduzida), `0099` recusa, rascunho → `event_not_available`, esgotado → `sold_out` e página com `Ingressos esgotados`, **concorrência**: 30 `purchaseTicket` em paralelo num evento de lotação 5 → exatamente 5 ok, repetido 5 vezes em eventos novos; `applyGatewayResponse` não altera ingresso `cancelled`/`refunded`; preço gravado no ingresso não muda quando o evento muda de preço; "Meus ingressos" mostra só os do usuário.
