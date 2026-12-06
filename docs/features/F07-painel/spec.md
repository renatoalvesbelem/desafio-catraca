# F07 — Painel do evento: spec

Wave 4 (paralela). Consome F01 (`availableSeats`/`seats`, `formatBRL`), F02 (`registerManagementSection`, página de gestão protegida por `requireOwnedEvent`) e F03 (ingressos e `price_cents` gravado na compra).

## Cálculo (R12) — `getDashboard(eventId)` em `src/features/dashboard/service.ts`

Uma consulta agregada (todos os canais, vitrine e API):

```sql
SELECT
  count(*) FILTER (WHERE status = 'confirmed')                              AS confirmed,
  count(*) FILTER (WHERE status = 'pending')                                AS pending,
  count(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL) AS checkins,
  coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0)          AS revenue_cents,
  count(*) FILTER (WHERE status = 'refunded')                               AS refunded
FROM tickets WHERE event_id = $1
```

`availableSeats = seats.availableSeats(event, confirmed + pending)` — a mesma regra de F01 (cancelado → 0).

Retorna `{ confirmed, pending, checkins, availableSeats, revenueCents, refunded }`.

Receita usa o `price_cents` de cada ingresso, que guarda o preço vigente no momento da compra (F03/R03); mudar o preço do evento não altera ingressos antigos. Estornados, recusados e cancelados não somam.

## Seção na página de gestão

`src/features/dashboard/section.ts` registra `{ id: 'dashboard', order: 10 }` (primeira seção depois dos dados do evento). Título **Painel** e uma lista de definições com rótulos exatos e `data-metric` para facilitar a verificação:

```html
<dl class="dashboard">
  <dt>Confirmados</dt><dd data-metric="confirmed">3</dd>
  <dt>Pendentes</dt><dd data-metric="pending">0</dd>
  <dt>Check-ins</dt><dd data-metric="checkins">0</dd>
  <dt>Vagas disponíveis</dt><dd data-metric="available">0</dd>
  <dt>Receita</dt><dd data-metric="revenue">R$ 350,00</dd>
  <dt>Estornados</dt><dd data-metric="refunded">0</dd>
</dl>
```

Como só existe dentro da página de gestão, herda o isolamento de `requireOwnedEvent` (R13). Não há rota nova.

## Testes (`test/f07-painel.test.ts`)

Cenário do brief: lotação 2 a R$ 100, 2 confirmados, troca para R$ 150 e lotação 3, mais 1 confirmado → Confirmados 3, Pendentes 0, Check-ins 0, Vagas 0, Receita `R$ 350,00`, Estornados 0. Pendente conta em Pendentes e ocupa vaga; recusado não conta em nada e libera vaga; check-in de confirmado conta em Check-ins e continua em Confirmados; evento cancelado com estornados → Confirmados 0, Pendentes 0, Vagas 0, Receita `R$ 0,00`, Estornados N; organizador B não vê o painel (404).
