# F07 — Painel: contrato

## Pré-requisitos

- Produto no ar com `./scripts/up.sh` (modo padrão); `WEB=http://localhost:3000`.
- Sessões curl de A (`a.txt`), B (`b.txt`) e participantes (`p.txt` e outros criados pelo cadastro, um por compra, se preferir).
- Ler um número do painel: `curl -s -b a.txt $WEB/organizador/eventos/$E | grep -o 'data-metric="revenue">[^<]*'` (idem `confirmed`, `pending`, `checkins`, `available`, `refunded`).
- Ingressos de outros status (check-in, estornado) podem ser produzidos por F05/F06 quando integradas; no branch isolado, via `update tickets` no banco.

## Itens verificáveis

| Item | Como verificar | Resultado esperado |
|---|---|---|
| F07-01 | Evento novo publicado de A (lotação 2, `100,00`), gestão | seção "Painel" com os rótulos Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados; valores 0, 0, 0, 2, `R$ 0,00`, 0 |
| F07-02 | Participante compra com `4000000000000004` (pendente) | Pendentes 1, Vagas disponíveis 1, Receita `R$ 0,00` |
| F07-03 | Outra compra com `4000000000000001`; após 5 s | Confirmados 1, Pendentes 1, Vagas disponíveis 0, Receita `R$ 100,00` |
| F07-04 | Após 41 s (o `...0004` recusa) | Pendentes 0, Vagas disponíveis 1, Confirmados 1 |
| F07-05 | Mais uma compra `...0001` (agora 2 confirmados a R$ 100); A muda preço para `150,00` e lotação para 3; nova compra `...0001`; após 5 s | Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita `R$ 350,00`, Estornados 0 |
| F07-06 | Check-in de um confirmado (F05, ou `update tickets set checked_in_at=now()` num confirmado) | Check-ins 1; Confirmados continua 3 |
| F07-07 | Cancelar o evento (F06, ou `update events set status='cancelled'` + `update tickets set status='refunded' where status='confirmed'`) | Confirmados 0, Pendentes 0, Vagas disponíveis 0, Receita `R$ 0,00`, Estornados 3 |
| F07-08 | B abre a gestão desse evento: `curl -s -b b.txt -w "\n%{http_code}" $WEB/organizador/eventos/$E` | `404`; nenhum `data-metric` no corpo |
| F07-09 | Gates: `test/f07-painel.test.ts` | passa |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F07-C1 | F07-01, F07-03, F07-05 |
| F07-C2 | F07-03, F07-05 |
| F07-C3 | F07-04, F07-06, F07-07 |
| X12 (F07 ← F01) | F07-02, F07-04, F07-07 |
| X13 (F07 ← F02) | F07-08 |
| X14 (F07 ← F03) | F07-05, F07-09 |
