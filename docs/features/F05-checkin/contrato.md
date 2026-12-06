# F05 — Check-in: contrato

## Pré-requisitos

- Produto no ar com `./scripts/up.sh`; `WEB=http://localhost:3000`.
- Sessões curl de A (`a.txt`), B (`b.txt`) e de um participante (`p.txt`).
- Evento publicado de A, `E1`, com lotação 3; ingressos comprados pela vitrine (F03) com o participante:
  - `C1`: cartão `4000000000000001` (confirmado após 5 s)
  - `C2`: cartão `4000000000000004` (fica pendente por 30–40 s; usar logo após a compra)
  - `CD`: cartão `4000000000000002` (recusado após 5 s)
  - Códigos lidos em `/meus-ingressos` ou no banco.
- Evento publicado de B, `E2`, com um ingresso confirmado `C3`.
- Check-in: `curl -s -b a.txt -d "code=$CODE" $WEB/organizador/eventos/$E1/checkin`.

## Itens verificáveis

| Item | Como verificar | Resultado esperado |
|---|---|---|
| F05-01 | `GET /organizador/eventos/$E1` como A | seção "Check-in" com campo `code` |
| F05-02 | Check-in de `C1` | `200`, corpo com `Entrada liberada` |
| F05-03 | Check-in de `C1` de novo | `Ingresso já utilizado` |
| F05-04 | Check-in de `C2` (pendente) | `Ingresso não confirmado` |
| F05-05 | Check-in de `CD` (recusado) | `Ingresso não confirmado` |
| F05-06 | Check-in de `ZZZZZZZZ` | `Ingresso inválido para este evento` |
| F05-07 | Check-in de `C3` (de E2, de B) na página de E1 | `Ingresso inválido para este evento` |
| F05-08 | Check-in de `c1` em minúsculas com espaços (`code=%20<c1 minúsculo>%20`) num ingresso confirmado ainda não usado | `Entrada liberada` |
| F05-09 | B posta `code=C1` em `/organizador/eventos/$E1/checkin` | `404`, corpo sem dados de E1; o estado de check-in dos ingressos de E1 não muda |
| F05-10 | Participante e visitante postam no check-in de E1 | `403` e `302` para `/entrar` |
| F05-11 | Evento cancelado (via F06 quando existir, ou `update events set status='cancelled'`) com ingresso confirmado sem check-in: check-in desse código | `Evento cancelado` |
| F05-12 | No mesmo evento cancelado, check-in de `ZZZZZZZZ` | `Ingresso inválido para este evento` (a regra 1 vem antes) |
| F05-13 | `select checked_in_at is not null from tickets where code='$C1'` | `t` |
| F05-14 | Gates: `test/f05-checkin.test.ts`, incluindo "check-in simultâneo" | passa (um `Entrada liberada`, um `Ingresso já utilizado`) |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F05-C1 | F05-01 a F05-07, F05-11, F05-12 |
| F05-C2 | F05-14 |
| F05-C3 | F05-08 |
| X08 (F05 ← F02) | F05-09, F05-10, F05-01 |
| X09 (F05 ← F03) | F05-02, F05-03, F05-04, F05-05, F05-07, F05-13 |
