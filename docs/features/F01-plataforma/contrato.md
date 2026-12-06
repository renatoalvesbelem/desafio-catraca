# F01 — Plataforma: contrato

## Pré-requisitos

- Linux ou macOS com Docker (compose v2), Git, Bash e curl.
- Porta 3000 livre.
- Variáveis usadas nos itens: `WEB=http://localhost:3000`.

## Itens verificáveis

| Item | Como verificar | Resultado esperado |
|---|---|---|
| F01-01 | Em pasta vazia: `git clone <repo> . && ./scripts/up.sh` | termina com código 0; `curl -s $WEB/health` → `{"status":"ok"}` |
| F01-02 | `curl -s -o /dev/null -w "%{http_code}" $WEB/` | `200` |
| F01-03 | Login da seed: `curl -s -c a.txt -o /dev/null -w "%{http_code} %{redirect_url}" -d "email=organizador.a@catraca.dev&password=catraca-a" $WEB/entrar` (repetir para B e participante) | `302` para `/organizador` (A e B) e para `/` (participante) |
| F01-04 | `./scripts/down.sh`; depois `curl -s -m 3 $WEB/health`; `docker ps --filter name=catraca` | curl falha (sem resposta); nenhum container `catraca-*` listado |
| F01-05 | `./scripts/up.sh` de novo e repetir F01-03 | sobe sem erro; as três contas continuam entrando |
| F01-06 | `docker compose exec -T app node dist/seed.js` duas vezes; `docker compose exec -T db psql -U catraca -tAc "select count(*) from users where email like '%@catraca.dev'"` | as duas execuções terminam com 0; contagem `3` |
| F01-07 | `./scripts/gates.sh; echo $?` | saída mostra typecheck e testes passando; último valor `0` |
| F01-08 | Cadastro: `curl -s -c p.txt -o /dev/null -w "%{http_code}" -d "name=Teste&email=novo1@example.com&password=segredo1" $WEB/cadastro`; depois `curl -s -b p.txt $WEB/` | `302`; a página mostra "Teste" e o botão "Sair" |
| F01-09 | Repetir o cadastro com o mesmo e-mail | `422` e mensagem `E-mail já cadastrado` |
| F01-10 | Logout: `curl -s -b p.txt -c p.txt -X POST -o /dev/null -w "%{http_code}" $WEB/sair`; depois `curl -s -b p.txt $WEB/` | `302`; a página mostra "Entrar" e não mostra "Teste" |
| F01-11 | Visitante: `curl -s -o /dev/null -w "%{http_code} %{redirect_url}" $WEB/organizador` | `302` para `/entrar?next=...` |
| F01-12 | Participante da seed logado: `curl -s -b part.txt -o /dev/null -w "%{http_code}" $WEB/organizador` | `403` |
| F01-13 | Testes de `seats` nos gates (`test/f01-plataforma.test.ts`, casos "seats") | passam: pending+confirmed ocupam; declined/cancelled/refunded não; cancelado → 0 disponíveis |
| F01-14 | `grep -RIn "GATEWAY\|PARTNER" docker-compose.yml src/config.ts` e subir sem nenhuma variável extra | nenhuma chave real exigida; `GATEWAY_DELAY_SCALE` padrão `1`; produto sobe só com `up.sh` |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F01-C1 | F01-01, F01-02, F01-03 |
| F01-C2 | F01-04, F01-05 |
| F01-C3 | F01-07 |
| F01-C4 | F01-03, F01-06 |
| F01-C5 | F01-08, F01-09, F01-10 |
| F01-C6 | F01-11, F01-12 |
| F01-C7 | F01-13 |
| F01-C8 | F01-14 |

Critérios cross-feature em que F01 é provedora são cobertos nos contratos das consumidoras (X01 em F02, X02 em F03, X05 em F04, X12 em F07).
