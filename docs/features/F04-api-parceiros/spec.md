# F04 — API de parceiros: spec

Wave 4 (paralela). Consome F01 (`config.partnerApiKey`), F02 (`listOnSaleEvents`) e F03 (`purchaseTicket`, `getTicketById`).

## Montagem

`src/features/partner/routes.ts` exporta um `Router` montado em `/api/partner` em `app.ts`. Ordem dos middlewares no router:

1. `requireApiKey`: compara `X-Api-Key` com `config.partnerApiKey` (`crypto.timingSafeEqual` sobre buffers de mesmo tamanho). Ausente ou diferente → `401 {"error":"unauthorized"}`. Vale para qualquer rota sob `/api/partner`, antes de qualquer outra verificação.
2. `express.json({ limit: '10kb' })` com tratamento de erro próprio: JSON inválido → `422 {"error":"invalid_request"}`.

O `express.json` global de `/api` em `app.ts` foi removido (nenhuma outra rota usa `/api`): o router de parceiros é o único dono do parse, senão JSON inválido cairia no handler 500 antes do 401/422. Corpo acima de 10kb ou sem corpo também resulta em `422 invalid_request`. Erro inesperado no router responde `500 {"error":"internal_error"}` em JSON.

Respostas sempre `Content-Type: application/json`.

## Rotas

### `GET /api/partner/events` → 200

```json
[{ "id": "evt_8f2k...", "name": "Jazz no Porão", "startsAt": "2026-12-05T21:00:00-03:00", "priceCents": 10000, "availableSeats": 2 }]
```

`listOnSaleEvents(pool)` mapeado para esse formato; `startsAt` via `toIsoBrt` (F01). Só `published` (cancelado e rascunho ficam de fora — R02).

### `POST /api/partner/events/:eventId/purchases`

Corpo `{ "buyerEmail": string, "cardNumber": string }`. Chama `purchaseTicket({ eventId, buyerEmail, cardNumber, channel: 'partner', buyerUserId: null })`.

| Resultado | HTTP | Corpo |
|---|---|---|
| ok | 202 | `{"ticketId","code","status":"pending"}` |
| `invalid_request` (inclui corpo que não é objeto, campo ausente ou não-string) | 422 | `{"error":"invalid_request"}` |
| `event_not_available` | 404 | `{"error":"event_not_available"}` |
| `sold_out` | 409 | `{"error":"sold_out"}` |

A ordem 422 → 404 → 409 vem de `purchaseTicket` (F03). A API não reimplementa regra de vaga nem de evento.

### `GET /api/partner/tickets/:ticketId` → 200

```json
{ "ticketId": "tkt_...", "code": "K7Q2M9XA", "eventId": "evt_...", "status": "confirmed", "checkedIn": false }
```

`checkedIn = checked_in_at !== null`. Ingresso de qualquer canal. Inexistente → `404 {"error":"ticket_not_found"}`.

Rotas desconhecidas sob `/api/partner` (com chave válida) → `404 {"error":"not_found"}`.

## Testes (`test/f04-api-parceiros.test.ts`)

401 nas três rotas (sem cabeçalho e com chave errada); listagem só com publicados e `availableSeats` correto; 202 e formato; ordem dos erros (corpo inválido em evento inexistente → 422; evento rascunho → 404; esgotado → 409); JSON malformado → 422; consulta de ingresso da vitrine; 404 `ticket_not_found`; rajada de 30 requisições HTTP simultâneas em evento de lotação 5 → 5 × 202 e 25 × 409, repetida 3 vezes.
