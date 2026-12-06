# PRD — Catraca MVP

Catraca vende ingressos para eventos pequenos (show em bar, workshop, meetup). Este PRD transforma o brief da fundadora em features com contrato entre si. A primeira tentativa do produto falhou justamente na costura: cada feature funcionava sozinha e quebrava ao encontrar as outras. Por isso cada dependência do grafo abaixo tem pelo menos um critério cross-feature (seção 6), e as regras de negócio (R01–R13 do brief) estão amarradas a critérios verificáveis.

## 1. Atores

| Ator | Como entra | O que faz |
|---|---|---|
| Visitante | sem login | vê a vitrine |
| Participante | cadastro próprio (nome, e-mail, senha) | entra, sai, compra, vê "Meus ingressos" |
| Organizador | conta da seed (sem cadastro pelo produto) | cria e opera os próprios eventos |
| Parceiro | chave `X-Api-Key` | lista eventos, compra e consulta ingressos pela API |

## 2. Glossário

- **Status do ingresso** (rótulo na interface / valor na API): pendente `pending`, confirmado `confirmed`, recusado `declined`, cancelado `cancelled`, estornado `refunded`. Check-in não é status: é o campo `checkedIn`.
- **Vagas ocupadas**: ingressos `pending` + `confirmed` do evento (R05).
- **Vagas disponíveis**: lotação − vagas ocupadas; zero em evento cancelado (R05).
- **Status do evento**: `draft` (rascunho), `published` (publicado), `cancelled` (cancelado).
- **Página de gestão**: `/organizador/eventos/{id}` — edição, publicação, cancelamento, check-in e painel (R04).

## 3. Features

| ID | Feature | Provê | Consome |
|---|---|---|---|
| F01 | Plataforma: harness, modelo de dados, autenticação e vagas | scripts `up`/`down`/`gates`; docker compose; migrações com o esquema completo (`users`, `sessions`, `events`, `tickets`, `payments`); seed idempotente; cadastro/login/logout; middlewares `requireParticipant`/`requireOrganizer`; layout HTML; módulo `seats` (vagas ocupadas/disponíveis, R05); `config` (porta, banco, chave de parceiro, escala do gateway) | — |
| F02 | Eventos do organizador e vitrine | área do organizador (lista dos próprios eventos); criar/editar/publicar evento; página de gestão com registro de seções (`registerManagementSection`); middleware `requireOwnedEvent`; consultas `findEventById` e `listOnSaleEvents`; vitrine `/` | F01 (auth, layout, esquema, `seats`) |
| F03 | Compra e ingressos | serviço `purchaseTicket` (único caminho de compra, com lock); gateway simulado + worker de respostas; `applyGatewayResponse` condicional; códigos únicos; página pública do evento com compra; "Meus ingressos"; `getTicketById`; rótulos de status | F01 (auth participante, esquema, `seats`), F02 (eventos publicados, link da vitrine) |
| F04 | API de parceiros | `GET /api/partner/events`, `POST /api/partner/events/{id}/purchases`, `GET /api/partner/tickets/{id}` com contrato fixo | F01 (chave de parceiro em `config`), F02 (`listOnSaleEvents`, `findEventById`), F03 (`purchaseTicket`, `getTicketById`) |
| F05 | Check-in | seção de check-in na página de gestão; regra de mensagens de R10 | F02 (página de gestão, `requireOwnedEvent`), F03 (ingressos e códigos) |
| F06 | Cancelamento de evento | ação de cancelar na página de gestão; transição em lote dos ingressos; garantia de que resposta tardia do gateway não muda status | F02 (página de gestão, status do evento), F03 (ingressos, `applyGatewayResponse` condicional) |
| F07 | Painel do evento | seção de painel na página de gestão com os seis números de R12 | F01 (`seats`), F02 (página de gestão), F03 (ingressos e preço pago) |

## 4. Grafo de dependências

```
F01 ──► F02 ──► F03
 │       │  └───┐ │
 │       │      ▼ ▼
 ├──────►│────► F04 ◄── (F01, F02, F03)
 │       ├────► F05 ◄── (F02, F03)
 │       ├────► F06 ◄── (F02, F03)
 └───────┴────► F07 ◄── (F01, F02, F03)
```

Arestas (consumidor ← provedor):

| Aresta | O que atravessa | Critério cross-feature |
|---|---|---|
| F02 ← F01 | sessão de organizador, guard de papel, esquema, `seats` | X01 |
| F03 ← F01 | sessão de participante criada pelo cadastro, `seats` | X02 |
| F03 ← F02 | evento publicado/rascunho, vitrine | X03, X04 |
| F04 ← F01 | chave de parceiro da config | X05 |
| F04 ← F02 | `listOnSaleEvents` e edição de evento | X06 |
| F04 ← F03 | `purchaseTicket`, `getTicketById` | X07 |
| F05 ← F02 | página de gestão e `requireOwnedEvent` | X08 |
| F05 ← F03 | códigos e status dos ingressos | X09 |
| F06 ← F02 | status do evento, vitrine, edição | X10 |
| F06 ← F03 | ingressos e resposta condicional do gateway | X11 |
| F07 ← F01 | regra de vagas disponíveis | X12 |
| F07 ← F02 | página de gestão e `requireOwnedEvent` | X13 |
| F07 ← F03 | ingressos e preço pago | X14 |

## 5. Waves

| Wave | Features | Execução |
|---|---|---|
| W1 | F01 | sequencial |
| W2 | F02 | sequencial |
| W3 | F03 | sequencial |
| W4 | F04, F05, F06, F07 | **paralela**: uma branch e um worktree por feature, ao mesmo tempo, integradas à `main` por PR |

W4 é paralela porque as quatro features só dependem de F01–F03 e não dependem umas das outras. O ponto de contato entre elas é a página de gestão: F02 entrega um registro de seções para que cada uma adicione a sua em arquivo próprio, deixando o conflito restrito ao arquivo de registro de rotas.

## 6. Critérios de aceite

Cada critério tem ID. "Rxx" indica a regra do brief que ele cobre.

### F01 — Plataforma

- **F01-C1**: em um clone limpo, `./scripts/up.sh` sobe o produto em `http://localhost:3000` com a seed carregada, sem outro passo.
- **F01-C2**: `./scripts/down.sh` encerra tudo que a subida iniciou: a porta 3000 para de responder e nenhum container do projeto fica rodando; subir de novo funciona, inclusive a seed (idempotente).
- **F01-C3**: `./scripts/gates.sh` roda checagem de tipos e testes automatizados em ambiente isolado e termina com código 0.
- **F01-C4**: a seed cria organizador A, organizador B e um participante, com as credenciais do README; rodar a seed duas vezes não dá erro nem duplica usuários.
- **F01-C5**: um visitante cria conta de participante (nome, e-mail, senha), entra e sai; e-mail duplicado ou senha vazia são rejeitados.
- **F01-C6** (R13): visitante que acessa `/organizador` é mandado para o login; participante recebe 403 sem dados da área de organizador.
- **F01-C7** (R05): o módulo `seats` conta como ocupadas só as vagas `pending` + `confirmed`, e devolve disponíveis = lotação − ocupadas, ou zero se o evento está cancelado.
- **F01-C8**: o modo padrão sobe sem nenhuma chave de pagamento real (gateway simulado, escala de atraso 1).

### F02 — Eventos e vitrine

- **F02-C1** (R01): criar evento exige nome, data/hora futura, local, lotação inteira ≥ 1 e preço > 0; data no passado é rejeitada na criação e na edição.
- **F02-C2** (R02): todo evento nasce rascunho; rascunho não aparece na vitrine; ao publicar, aparece.
- **F02-C3** (R03): reduzir a lotação abaixo das vagas ocupadas é rejeitado; aumentar é aceito.
- **F02-C4** (R04): cada evento tem página de gestão em `/organizador/eventos/{id}`, com edição e publicação, e o registro de seções renderiza as seções registradas por outras features.
- **F02-C5** (R13): a lista da área de organizador mostra só os eventos do organizador logado; abrir a página de gestão (ou qualquer rota sob ela) de evento de outro organizador responde 404 sem nome, números ou ingressos do evento.
- **F02-C6** (R11, lado da edição): evento com status `cancelled` não pode ser editado nem republicado; a página de gestão não exibe o formulário de edição.

### F03 — Compra e ingressos

- **F03-C1** (R06): a compra pela vitrine cria um ingresso `pending`, já ocupa vaga e responde sem esperar o gateway.
- **F03-C2** (R08): com cartão final `0001` o ingresso fica `confirmed` em até 5 s; com `0002` (ou final desconhecido) fica `declined` e a vaga é liberada; `0003`/`0004` respondem entre 30 e 40 s.
- **F03-C3** (R07): sem vaga, a página do evento mostra `Ingressos esgotados` no lugar da compra e uma tentativa de compra responde com `Ingressos esgotados`; compras simultâneas nunca passam da lotação.
- **F03-C4** (R09): cada ingresso tem código único de 8 caracteres; "Meus ingressos" mostra evento, status (rótulo) e código de cada ingresso do participante, e só os dele.
- **F03-C5**: cartão sem 16 dígitos é rejeitado antes de criar ingresso.
- **F03-C6** (R08, R11): `applyGatewayResponse` só altera ingresso que ainda está `pending`; resposta para ingresso em outro status é ignorada.
- **F03-C7** (R03): o ingresso guarda o preço vigente no momento da compra.

### F04 — API de parceiros

- **F04-C1**: sem `X-Api-Key` ou com chave inválida, as três rotas respondem `401 {"error":"unauthorized"}`.
- **F04-C2** (R02, R05): `GET /api/partner/events` lista só eventos publicados e não cancelados, com `id`, `name`, `startsAt`, `priceCents` e `availableSeats`.
- **F04-C3** (R06): `POST /api/partner/events/{id}/purchases` válido responde `202 {"ticketId","code","status":"pending"}`.
- **F04-C4**: erros da compra na ordem: `422 invalid_request` (campo faltando, e-mail mal formado, cartão sem 16 dígitos, JSON inválido) → `404 event_not_available` (inexistente, rascunho, cancelado) → `409 sold_out`.
- **F04-C5** (R07): 30 compras simultâneas em evento novo de lotação 5 resultam em exatamente 5 × `202` e 25 × `409`, repetidamente.
- **F04-C6**: `GET /api/partner/tickets/{id}` devolve `ticketId`, `code`, `eventId`, `status`, `checkedIn` para ingresso de qualquer canal; inexistente → `404 ticket_not_found`.

### F05 — Check-in

- **F05-C1** (R10): na página de gestão, o organizador informa um código e vê a mensagem definida pela primeira condição verdadeira: `Ingresso inválido para este evento` → `Evento cancelado` → `Ingresso não confirmado` → `Ingresso já utilizado` → `Entrada liberada`.
- **F05-C2** (R10): o check-in é atômico: dois check-ins simultâneos do mesmo código resultam em um `Entrada liberada` e um `Ingresso já utilizado`.
- **F05-C3**: o código é aceito sem diferenciar maiúsculas/minúsculas e com espaços nas pontas.

### F06 — Cancelamento

- **F06-C1** (R11): o organizador cancela um evento publicado pela página de gestão; o cancelamento é irreversível (não há ação de desfazer e publicar de novo é rejeitado).
- **F06-C2** (R11): ao cancelar, ingressos `confirmed` viram `refunded` e `pending` viram `cancelled` em até 10 s (na prática, na mesma transação).
- **F06-C3** (R11): evento cancelado não vende mais (compra rejeitada) e sai da vitrine.
- **F06-C4**: evento em rascunho não oferece a ação de cancelar.

### F07 — Painel

- **F07-C1** (R12): a página de gestão mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados, com as definições de R12.
- **F07-C2** (R12, R03): Receita soma o preço pago de cada ingresso `confirmed` (preço vigente na compra), em formato `R$ 350,00`.
- **F07-C3** (R12): refunded, declined e cancelled não entram na receita; Check-ins conta só confirmados com check-in.

### Critérios cross-feature

- **X01** (F02 ← F01, R13): o organizador A da seed entra pelo login de F01 e acessa a área de organizador de F02; o participante da seed recebe 403 e o visitante é mandado para o login.
- **X02** (F03 ← F01, R06, R09): uma conta criada pelo cadastro de F01 compra na vitrine e o ingresso aparece em "Meus ingressos" dessa conta, e não na de outro participante.
- **X03** (F03 ← F02, R02): evento publicado em F02 aparece na vitrine e aceita compra em F03; rascunho não aparece e a compra direta por POST é rejeitada.
- **X04** (F03 ← F02, R03, R05): ingressos pendentes criados por F03 contam como ocupados na edição de F02: com 2 pendentes, reduzir a lotação para 1 é rejeitado; depois que um é recusado pelo gateway, reduzir para 1 é aceito.
- **X05** (F04 ← F01): a chave de parceiro padrão da config (documentada no README) autentica as três rotas sem configuração extra.
- **X06** (F04 ← F02, R02, R03): rascunho criado em F02 não aparece na API; ao publicar aparece com `availableSeats` = lotação; ao mudar preço e lotação em F02, `priceCents` e `availableSeats` da API refletem a mudança.
- **X07** (F04 ← F03, R07, R08): compras pela API passam por `purchaseTicket`: contam na mesma lotação da vitrine (a vitrine mostra `Ingressos esgotados` quando a API esgota), viram `confirmed`/`declined` pelo mesmo gateway, e a consulta da API mostra ingresso comprado na vitrine.
- **X08** (F05 ← F02, R13, R10): o check-in só funciona na página de gestão do dono; o organizador B ao postar um código no check-in de evento de A recebe 404 e o ingresso não é marcado.
- **X09** (F05 ← F03, R09, R10): código de ingresso confirmado comprado em F03 (vitrine ou API) libera a entrada uma vez; pendente ou recusado dá `Ingresso não confirmado`; código de outro evento dá `Ingresso inválido para este evento`.
- **X10** (F06 ← F02, R02, R11): depois do cancelamento, o evento sai da vitrine e de `listOnSaleEvents`, a página de gestão não exibe edição, e editar/publicar por POST é rejeitado.
- **X11** (F06 ← F03, R08, R11): após o cancelamento, confirmados ficam `refunded` e pendentes `cancelled`, e continuam assim depois que o gateway responde (resposta tardia ignorada); nova compra é rejeitada.
- **X12** (F07 ← F01, R05): Vagas disponíveis do painel segue `seats`: pendentes ocupam vaga e evento cancelado mostra 0.
- **X13** (F07 ← F02, R12, R13): o painel aparece só na página de gestão do dono; o organizador B não vê nenhum número do painel de A.
- **X14** (F07 ← F03, R03, R12): os números do painel batem com o estado dos ingressos de qualquer canal, e após mudar o preço a receita soma cada ingresso pelo preço da sua compra (2 × R$ 100 + 1 × R$ 150 = R$ 350,00).

### Cobertura das regras

| Regra | Critérios |
|---|---|
| R01 | F02-C1 |
| R02 | F02-C2, F04-C2, X03, X06, X10 |
| R03 | F02-C3, F03-C7, F07-C2, X04, X06, X14 |
| R04 | F02-C4 |
| R05 | F01-C7, F04-C2, X04, X12 |
| R06 | F03-C1, F04-C3, X02 |
| R07 | F03-C3, F04-C5, X07 |
| R08 | F03-C2, F03-C6, X07, X11 |
| R09 | F03-C4, X02, X09 |
| R10 | F05-C1, F05-C2, X08, X09 |
| R11 | F02-C6, F03-C6, F06-C1, F06-C2, F06-C3, X10, X11 |
| R12 | F07-C1, F07-C2, F07-C3, X13, X14 |
| R13 | F01-C6, F02-C5, X01, X08, X13 |

## 7. Requisitos não funcionais

- Sobe com um comando a partir de um clone limpo; só depende de Docker (e Bash).
- O modo padrão usa o gateway simulado; nenhuma chave real.
- O atraso do gateway pode ser reduzido por variável de ambiente (`GATEWAY_DELAY_SCALE`) só em testes; o padrão segue a tabela do brief.

## 8. Fora de escopo

- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, e-mail e notificações.
- App mobile e acabamento visual.
- Cadastro de organizador pelo produto.
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real (recarregar a página basta).
- Fuso horário configurável: o produto trabalha em `America/Sao_Paulo` (−03:00).
- Recuperação de senha, edição de perfil, proteção CSRF e rate limit.
- Exclusão de evento (só cancelamento).
