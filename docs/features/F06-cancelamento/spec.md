# F06 — Cancelamento de evento: spec

Wave 4 (paralela). Consome F02 (status do evento, página de gestão, `requireOwnedEvent`, bloqueio de edição de cancelado) e F03 (ingressos, `applyGatewayResponse` condicional).

## Seção na página de gestão

`src/features/cancellation/section.ts` registra `{ id: 'cancellation', order: 90 }`:
- evento `published`: título **Cancelar evento**, aviso "O cancelamento é irreversível: o evento sai da vitrine e da API, e os ingressos são estornados ou cancelados." e formulário `POST /organizador/eventos/{id}/cancelar` com botão "Cancelar evento";
- evento `cancelled`: texto `Evento cancelado` e data do cancelamento, sem botão;
- evento `draft`: nada (rascunho não é cancelável pelo produto).

## Rota

`POST /organizador/eventos/:id/cancelar` com `requireOrganizer` + `requireOwnedEvent`. Sucesso → `302` para a página de gestão. Evento que não está `published` → `422` na página de gestão com `Só eventos publicados podem ser cancelados`.

## Regra (R11) — `cancelEvent(eventId, organizerId)` em `src/features/cancellation/service.ts`

Uma única transação:

```sql
SELECT * FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE;      -- mesmo lock de compra/edição
-- status <> 'published' → { ok: false, error: 'not_published' }
UPDATE events  SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1;
UPDATE tickets SET status = 'refunded',  updated_at = now() WHERE event_id = $1 AND status = 'confirmed';
UPDATE tickets SET status = 'cancelled', updated_at = now() WHERE event_id = $1 AND status = 'pending';
```

Retorna `{ ok: true, refunded, cancelled }`.

Consequências, sem código extra nas outras features:
- **Vitrine e API**: `listOnSaleEvents` filtra `status = 'published'`.
- **Compra**: `purchaseTicket` trava o evento e rejeita status ≠ `published` → `event_not_available`. Como as duas operações disputam o mesmo lock, nenhuma compra entra depois do cancelamento.
- **Resposta tardia do gateway**: `applyGatewayResponse` só atualiza `WHERE status = 'pending'`; depois do cancelamento o ingresso está `cancelled`, então a resposta é ignorada. Se a resposta e o cancelamento disputarem a mesma linha, o Postgres serializa: ou o gateway confirma antes e o cancelamento estorna, ou o cancelamento vem antes e o gateway não acha mais `pending`.
- **Edição/publicação**: F02 já rejeita para `cancelled`.
- **Prazo de 10 s**: a transição acontece na própria requisição de cancelamento (bem abaixo de 10 s).

O pedido de pagamento em `payments` continua sendo processado pelo worker (marca `processed_at`), mas sem efeito no ingresso.

## Testes (`test/f06-cancelamento.test.ts`)

Cancelar publicado: confirmados → `refunded`, pendentes → `cancelled`, declined intacto; resposta tardia (chamar `processDuePayments` depois) não muda; compra após cancelar → `event_not_available`; sai de `listOnSaleEvents`; cancelar de novo e cancelar rascunho → 422; republicar e editar → rejeitados; organizador B → 404; cancelamento concorrente com uma rajada de compras: nenhum ingresso `pending`/`confirmed` sobra depois.
