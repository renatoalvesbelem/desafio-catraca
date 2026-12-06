# F06 — Cancelamento: contrato

## Pré-requisitos

- Produto no ar com `./scripts/up.sh` (modo padrão); `WEB=http://localhost:3000`.
- Sessões curl de A (`a.txt`), B (`b.txt`) e de um participante (`p.txt`).
- Evento publicado de A, `E3`, lotação 5, `50,00`.
- Status de ingresso: `docker compose exec -T db psql -U catraca -tAc "select code,status from tickets where event_id='$E3' order by created_at"` (ou `GET /api/partner/tickets/{id}` quando F04 estiver integrada).

## Itens verificáveis

| Item | Como verificar | Resultado esperado |
|---|---|---|
| F06-01 | Gestão de E3 como A | seção "Cancelar evento" com o aviso de irreversível e o botão |
| F06-02 | Participante compra E3 com `4000000000000003` (T5) e logo depois com `4000000000000001` (T6); esperar T6 `confirmed` (≤ 5 s) | T5 `pending`, T6 `confirmed` |
| F06-03 | Antes de 30 s da compra de T5: `curl -s -b a.txt -X POST -o /dev/null -w "%{http_code} %{time_total}" $WEB/organizador/eventos/$E3/cancelar` | `302`, em menos de 2 s |
| F06-04 | Status logo após (≤ 10 s) | T6 `refunded`, T5 `cancelled` |
| F06-05 | Esperar 45 s desde a compra de T5 e consultar de novo | T5 continua `cancelled`; T6 continua `refunded` |
| F06-06 | Deslogado: `curl -s $WEB/ \| grep -c "<nome de E3>"` | `0` |
| F06-07 | Participante: POST `/eventos/$E3/comprar` com `4000000000000001`; GET `/eventos/$E3` | `404` `Evento indisponível`; nenhum ingresso novo |
| F06-08 | Gestão de E3 como A | mostra `Evento cancelado`; sem formulário de edição (texto `Evento cancelado — edição bloqueada`); sem botão de cancelar nem de publicar |
| F06-09 | A posta `/editar` (dados válidos), `/publicar` e `/cancelar` de novo | `422` nos três; E3 continua cancelado |
| F06-10 | Rascunho de A: gestão não mostra "Cancelar evento"; POST `/cancelar` | sem a seção; `422` `Só eventos publicados podem ser cancelados` |
| F06-11 | B posta `/organizador/eventos/$E3/cancelar` num evento publicado de A (`E7`) | `404`; E7 continua publicado e na vitrine |
| F06-12 | Quando F04 estiver na `main`: `GET /api/partner/events` não lista E3 e `POST /api/partner/events/$E3/purchases` responde `404 {"error":"event_not_available"}` | conforme descrito (no branch isolado, verificado via `listOnSaleEvents` nos gates) |
| F06-13 | Gates: `test/f06-cancelamento.test.ts` | passa, inclusive "resposta tardia ignorada" e "cancelamento concorrente com compras" |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F06-C1 | F06-01, F06-03, F06-09 |
| F06-C2 | F06-04, F06-13 |
| F06-C3 | F06-06, F06-07, F06-12 |
| F06-C4 | F06-10 |
| X10 (F06 ← F02) | F06-06, F06-08, F06-09, F06-12 |
| X11 (F06 ← F03) | F06-02, F06-04, F06-05, F06-07, F06-13 |
