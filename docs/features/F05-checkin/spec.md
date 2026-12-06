# F05 — Check-in: spec

Wave 4 (paralela). Consome F02 (`registerManagementSection`, `renderManagementPage`, `requireOwnedEvent`) e F03 (`findTicketByCodeForEvent`, status dos ingressos).

## Seção na página de gestão

`src/features/checkin/section.ts` registra `{ id: 'checkin', order: 20 }`: título **Check-in**, formulário `POST /organizador/eventos/{id}/checkin` com campo `code` e botão "Validar". O campo continua disponível em evento cancelado (a regra abaixo devolve `Evento cancelado`). Quando há resultado (flash da seção `checkin`), mostra a mensagem num elemento `<p class="checkin-result" data-result="...">`.

## Rota

`POST /organizador/eventos/:id/checkin` com `requireOrganizer` + `requireOwnedEvent` (evento de outro organizador → 404 e nada é marcado). Responde `200` renderizando a página de gestão (`renderManagementPage(req, res, { flash: { section: 'checkin', message } })`).

## Regra (R10) — `checkIn(eventId, rawCode)` em `src/features/checkin/service.ts`

`code = rawCode.trim().toUpperCase()`. A primeira condição verdadeira define a mensagem:

1. `findTicketByCodeForEvent(code, eventId)` não encontrou (código inexistente ou de outro evento) → `Ingresso inválido para este evento`
2. evento `cancelled` → `Evento cancelado`
3. ingresso não `confirmed` → `Ingresso não confirmado`
4. `checked_in_at` preenchido → `Ingresso já utilizado`
5. senão → `UPDATE tickets SET checked_in_at = now() WHERE id = $1 AND status = 'confirmed' AND checked_in_at IS NULL`; 1 linha → `Entrada liberada`; 0 linhas (alguém validou no meio do caminho) → reavalia e devolve `Ingresso já utilizado`.

O status do evento é lido do banco no momento do check-in (não do `res.locals` em cache), para não liberar entrada em evento cancelado entre o carregamento e o POST.

Retorno: `{ result: 'invalid' | 'event_cancelled' | 'not_confirmed' | 'already_used' | 'ok', message }`.

## Testes (`test/f05-checkin.test.ts`)

As cinco mensagens, na ordem (inclusive código de outro evento → inválido mesmo com o evento cancelado; ingresso confirmado em evento cancelado → `Evento cancelado`), ingressos `pending`/`declined`/`refunded`/`cancelled` → não confirmado (quando o evento não está cancelado), minúsculas e espaços, dois check-ins simultâneos → um liberado e um já utilizado, organizador B → 404 sem marcar.
