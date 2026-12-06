# F02 — Eventos e vitrine: contrato

## Pré-requisitos

- Produto no ar com `./scripts/up.sh` no commit avaliado; `WEB=http://localhost:3000`.
- Sessões salvas com curl: `curl -s -c a.txt -d "email=organizador.a@catraca.dev&password=catraca-a" $WEB/entrar` (idem `b.txt` para B e `p.txt` para o participante da seed).
- Datas: `FUT=$(date -d '+30 days' +%Y-%m-%dT20:00)` e `PAST=$(date -d '-1 day' +%Y-%m-%dT20:00)` (no macOS, `date -v+30d ...`).
- Para itens que precisam de ingressos antes de F03 existir, o avaliador pode inserir linhas em `tickets` via `docker compose exec -T db psql -U catraca` (quando F03 já existir, preferir compras reais).

## Itens verificáveis

| Item | Como verificar | Resultado esperado |
|---|---|---|
| F02-01 | A cria evento: `curl -s -b a.txt -o /dev/null -w "%{http_code} %{redirect_url}" -d "name=Jazz E1&startsAt=$FUT&venue=Porão&capacity=2&price=100,00" $WEB/organizador/eventos` | `302` para `/organizador/eventos/evt_...` (guardar o id como `E1`) |
| F02-02 | `curl -s -b a.txt $WEB/organizador/eventos/$E1` | página com "Jazz E1", status `Rascunho`, botão Publicar e formulário de edição |
| F02-03 | Deslogado: `curl -s $WEB/ \| grep -c "Jazz E1"` | `0` |
| F02-04 | Criar com `startsAt=$PAST` | `422` e `A data de início precisa estar no futuro`; nenhum evento novo na lista de A |
| F02-05 | Criar com `capacity=0`, depois `capacity=1.5`, depois `price=0` | `422` com a mensagem de lotação / preço |
| F02-06 | Publicar: `curl -s -b a.txt -X POST -o /dev/null -w "%{http_code}" $WEB/organizador/eventos/$E1/publicar`; depois `curl -s $WEB/ \| grep -c "Jazz E1"` | `302`; `1` (aparece na vitrine) |
| F02-07 | Publicar de novo | `422` `Só rascunhos podem ser publicados` |
| F02-08 | Editar com data passada: POST `/editar` com `startsAt=$PAST` e os demais campos válidos | `422` e `A data de início precisa estar no futuro` |
| F02-09 | Com 2 ingressos ocupando vaga em E1 (compras reais de F03 ou linhas `pending`/`confirmed`), editar `capacity=1` | `422` e `A lotação não pode ser menor que as vagas ocupadas (2)` |
| F02-10 | Na mesma situação, editar `capacity=3` e `price=150,00` | `302`; a gestão mostra lotação 3 e preço `R$ 150,00` |
| F02-11 | Lista de B: `curl -s -b b.txt $WEB/organizador \| grep -c "Jazz E1"` | `0` |
| F02-12 | B na URL direta: `curl -s -b b.txt -w "\n%{http_code}" $WEB/organizador/eventos/$E1` | `404`; corpo sem "Jazz E1", sem "Porão" e sem números do evento |
| F02-13 | B tenta `POST /organizador/eventos/$E1/editar` e `/publicar` | `404`; E1 continua igual na gestão de A |
| F02-14 | Participante da seed e visitante em `/organizador/eventos/$E1` | participante `403`, visitante `302` para `/entrar`; nenhum dos corpos contém "Jazz E1" |
| F02-15 | Evento cancelado (via F06, ou `update events set status='cancelled'` no banco): GET da gestão e POST `/editar` | a página mostra `Evento cancelado — edição bloqueada` e não tem formulário de edição; o POST responde `422` `Evento cancelado não pode ser editado`; POST `/publicar` → `422` |
| F02-16 | Gates: `./scripts/gates.sh` | casos de `test/f02-eventos.test.ts` passam, inclusive "seções registradas aparecem na página de gestão" |
| F02-17 | Organizador A da seed entra e abre `/organizador`; participante da seed abre `/organizador`; visitante abre `/organizador` | A: `200` com "Novo evento"; participante: `403`; visitante: `302` para `/entrar` |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F02-C1 | F02-01, F02-04, F02-05, F02-08 |
| F02-C2 | F02-02, F02-03, F02-06, F02-07 |
| F02-C3 | F02-09, F02-10 |
| F02-C4 | F02-01, F02-02, F02-16 |
| F02-C5 | F02-11, F02-12, F02-13, F02-14 |
| F02-C6 | F02-15 |
| X01 (F02 ← F01) | F02-17, F02-14 |
