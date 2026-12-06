# F03 — Compra e ingressos: contrato

## Pré-requisitos

- Produto no ar com `./scripts/up.sh` (modo padrão, `GATEWAY_DELAY_SCALE=1`); `WEB=http://localhost:3000`.
- Sessões curl de A (`a.txt`) e do participante da seed (`p.txt`), como no contrato de F02.
- Um evento publicado de A com lotação 2 e preço R$ 100,00 (`E1`), criado pela interface de F02.
- Ver status no banco quando preciso: `docker compose exec -T db psql -U catraca -tAc "select code,status,price_cents from tickets where event_id='$E1'"`.

## Itens verificáveis

| Item | Como verificar | Resultado esperado |
|---|---|---|
| F03-01 | Criar conta nova: `curl -s -c n.txt -d "name=Nova&email=nova$RANDOM@example.com&password=segredo1" $WEB/cadastro`; abrir `$WEB/eventos/$E1` com `n.txt` | `200`, página com o formulário de cartão |
| F03-02 | Comprar: `curl -s -b n.txt -o /dev/null -w "%{http_code} %{redirect_url}" -d "cardNumber=4000000000000001" $WEB/eventos/$E1/comprar` e medir o tempo (`-w "%{time_total}"`) | `302` para `/meus-ingressos`, resposta em menos de 1 s |
| F03-03 | Imediatamente: `curl -s -b n.txt $WEB/meus-ingressos` | linha com o nome de E1, `Pendente` e um código de 8 caracteres |
| F03-04 | Repetir o GET após 5 s | mesma linha com `Confirmado` |
| F03-05 | Conta do participante da seed abre `/meus-ingressos` | não mostra o ingresso da conta nova |
| F03-06 | Comprar com `cardNumber=4000000000000002` (pela vitrine) e conferir no banco o número de vagas ocupadas logo após e 6 s depois | logo após: `pending` (ocupa vaga); depois: `declined` e a vaga volta |
| F03-07 | Comprar com `cardNumber=123` | `422`, `Número do cartão deve ter 16 dígitos`; nenhuma linha nova em `tickets` |
| F03-08 | Com E1 sem vagas (2 ocupadas): `curl -s -b n.txt $WEB/eventos/$E1` | contém `Ingressos esgotados` e não contém o campo `cardNumber` |
| F03-09 | Com E1 sem vagas, POST de compra | `409` e corpo com `Ingressos esgotados` |
| F03-10 | Evento rascunho de A (`E0`): `GET /eventos/$E0` e POST de compra | `404` `Evento indisponível`; nenhum ingresso criado |
| F03-11 | Cartão `4000000000000004` pela vitrine: status após 10 s e após 41 s | `pending` em 10 s; `declined` em até 41 s |
| F03-12 | Gates: casos "concorrência" de `test/f03-compra.test.ts` (30 compras paralelas, lotação 5, 5 rodadas) | exatamente 5 sucessos e 25 `sold_out` em cada rodada |
| F03-13 | Gates: caso "resposta tardia ignorada" | `applyGatewayResponse` em ingresso `cancelled` ou `refunded` não altera o status |
| F03-14 | Comprar E1 a R$ 100, A muda o preço para R$ 150 (F02), comprar de novo; `select price_cents from tickets where event_id='$E1' order by created_at` | `10000` para a primeira compra e `15000` para a segunda |
| F03-15 | Códigos: `select count(*), count(distinct code) from tickets` | os dois números iguais; códigos com 8 caracteres |
| F03-16 | Com 2 ingressos `pending` (cartão `4000000000000004`) em evento de lotação 2, A tenta reduzir a lotação para 1 na gestão (F02) | `422` com `vagas ocupadas (2)`; após um deles virar `declined` (41 s), reduzir para 1 é aceito |
| F03-17 | Deslogado, `GET /` lista E1 publicado e o link leva a `/eventos/$E1`; a compra com a sessão nova (F03-02) funciona | E1 está na vitrine; compra `302` |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F03-C1 | F03-02, F03-03, F03-06 |
| F03-C2 | F03-04, F03-06, F03-11 |
| F03-C3 | F03-08, F03-09, F03-12 |
| F03-C4 | F03-03, F03-05, F03-15 |
| F03-C5 | F03-07 |
| F03-C6 | F03-13 |
| F03-C7 | F03-14 |
| X02 (F03 ← F01) | F03-01, F03-02, F03-03, F03-05 |
| X03 (F03 ← F02) | F03-17, F03-10 |
| X04 (F03 ← F02) | F03-16 |
