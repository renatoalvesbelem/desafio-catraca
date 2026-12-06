# F04 — API de parceiros: contrato

## Pré-requisitos

- Produto no ar com `./scripts/up.sh` (modo padrão); `API=http://localhost:3000`; `KEY=catraca-parceiro-local` (valor padrão, documentado no README; nenhuma variável extra).
- Sessão curl do organizador A (`a.txt`) para criar/publicar/editar eventos pela interface (F02). `FUT` como no contrato de F02.
- Helper para criar e publicar evento: POST `/organizador/eventos` e POST `/organizador/eventos/{id}/publicar`.

## Itens verificáveis

| Item | Como verificar | Resultado esperado |
|---|---|---|
| F04-01 | Sem cabeçalho: `curl -s -w " %{http_code}" $API/api/partner/events`; idem `POST .../events/qualquer/purchases` e `GET .../tickets/qualquer` | as três: `{"error":"unauthorized"} 401` |
| F04-02 | Com `-H "X-Api-Key: errada"` nas três rotas | as três: `{"error":"unauthorized"} 401` |
| F04-03 | A cria `E1` (lotação 2, `100,00`) sem publicar; `curl -s -H "X-Api-Key: $KEY" $API/api/partner/events` | E1 não aparece |
| F04-04 | A publica E1; listar de novo | E1 aparece com `id`, `name`, `startsAt` (ISO com `-03:00`), `priceCents: 10000`, `availableSeats: 2`, e só esses campos |
| F04-05 | `curl -s -w " %{http_code}" -X POST -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"t1@example.com","cardNumber":"4000000000000001"}' $API/api/partner/events/$E1/purchases` | `202` e `{"ticketId":"tkt_...","code":"<8 chars>","status":"pending"}`; listagem mostra `availableSeats: 1` |
| F04-06 | `GET /api/partner/tickets/{ticketId}` após 5 s | `200`, `status: "confirmed"`, `checkedIn: false`, `eventId` = E1 |
| F04-07 | Compra com `"cardNumber":"123"`; sem `buyerEmail`; com `"buyerEmail":"semarroba"`; com corpo `{not json` | todas `422 {"error":"invalid_request"}` |
| F04-08 | Corpo inválido em evento inexistente (`/events/evt_naoexiste/purchases` com `cardNumber:"1"`) | `422` (validação vem antes do evento) |
| F04-09 | Corpo válido em evento inexistente e em evento rascunho | `404 {"error":"event_not_available"}` |
| F04-10 | Esgotar E1 e comprar de novo | `409 {"error":"sold_out"}` |
| F04-11 | `GET /api/partner/tickets/tkt_naoexiste` | `404 {"error":"ticket_not_found"}` |
| F04-12 | Rajada: novo evento `E4` (lotação 5, `10,00`) publicado; `seq 30 \| xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" -X POST "$API/api/partner/events/$E4/purchases" -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' \| sort \| uniq -c`; repetir em `E5` e mais uma vez em `E6` | cada rodada: `5 202` e `25 409` |
| F04-13 | Depois da rajada, listagem de E4 | `availableSeats: 0` |
| F04-14 | A (F02) muda o preço de E1 para `150,00` e a lotação para 3; listar | E1 com `priceCents: 15000` e `availableSeats` = 3 − ocupadas |
| F04-15 | Esgotar pela API um evento de lotação 1 (cartão `...0001`); participante logado abre `/eventos/{id}` na vitrine | página com `Ingressos esgotados` |
| F04-16 | Participante compra pela vitrine (F03) e pega o `ticketId` no banco (`select id from tickets where channel='web' order by created_at desc limit 1`); `GET /api/partner/tickets/{id}` | `200` com o mesmo `code` mostrado em "Meus ingressos" |
| F04-17 | Compra pela API com `"cardNumber":"4000000000000002"`; consultar após 6 s | `declined`; `availableSeats` volta ao valor anterior à compra |
| F04-18 | Gates: `test/f04-api-parceiros.test.ts` | passa |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F04-C1 | F04-01, F04-02 |
| F04-C2 | F04-03, F04-04, F04-13 |
| F04-C3 | F04-05 |
| F04-C4 | F04-07, F04-08, F04-09, F04-10 |
| F04-C5 | F04-12, F04-18 |
| F04-C6 | F04-06, F04-11, F04-16 |
| X05 (F04 ← F01) | F04-05, F04-01 |
| X06 (F04 ← F02) | F04-03, F04-04, F04-14 |
| X07 (F04 ← F03) | F04-12, F04-15, F04-16, F04-17 |
