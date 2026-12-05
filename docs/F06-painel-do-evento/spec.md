# Spec — F06. Painel do evento

## 1. Technical Overview

**What.** A seção "Painel" da página de gestão do evento (`/organizador/eventos/{id}`), montada por
`renderManagementPage` logo depois da seção "Check-in" (F05) e antes da seção de cancelamento (F07),
com os seis números da R12, sempre nesta ordem e com estes rótulos exatos: "Confirmados",
"Pendentes", "Check-ins", "Vagas disponíveis", "Receita" e "Estornados". Os números vêm de **uma só
consulta agregada** por evento, feita a cada montagem da página: nada fica em cache e nenhum contador
é guardado. Como toda resposta que mostra a gestão passa por `renderManagementPage`, o painel aparece
no `GET` da gestão, na resposta do check-in (já contando a entrada recém-liberada) e nas respostas de
recusa da edição e da publicação.

**Why.** O painel é o ponto onde todas as features se encontram: conta as vendas da vitrine (F03) e da
API (F04), os check-ins (F05), a lotação editada (F02) e, depois, os estornos do cancelamento (F07). A
primeira tentativa do produto somava estorno como receita. Por isso esta feature fixa cinco garantias:
- cada número tem uma definição só, numa função pura (`dashboardItems`), testada sem banco;
- "Vagas disponíveis" usa a mesma função `availableSeats` (F03) e a mesma definição de vagas ocupadas
  (pendentes + confirmados) da compra, da vitrine e da API: o painel e o `availableSeats` de
  `GET /api/partner/events` nunca divergem;
- "Receita" soma `tickets.price_cents` (o preço gravado no ingresso no momento da compra, R03) só dos
  ingressos `confirmed`; pendente, recusado, cancelado e estornado ficam fora;
- a leitura é uma instrução SQL só, com a lotação, o estado do evento e as contagens na mesma foto do
  banco, sem uma consulta por ingresso;
- o dono é conferido também na consulta do painel (`organizer_id` da sessão), além da conferência que
  os chamadores já fazem (defesa em profundidade, R13).

**Scope.**

*Included:*
- Regras puras (`src/dashboard/rules.ts`): título, rótulos e ordem das seis métricas, e o cálculo dos
  seis valores exibidos a partir das contagens (vagas pela R05, receita formatada por `formatBRL`).
- Consulta agregada (`src/dashboard/repository.ts`), filtrada pelo evento e pelo dono.
- HTML da seção (`src/dashboard/pages.ts`), com uma marcação estável que testes e avaliação leem.
- `src/events/management.ts`: `renderManagementPage` passa a ler o painel e a montá-lo depois da seção
  de check-in.
- `src/web/layout.ts`: uma regra de CSS para os números aparecerem ao lado dos rótulos.
- Testes unitários das regras e testes de integração por HTTP, inclusive as cadeias entre features
  (XF-11 a XF-14) e um helper de leitura do painel em `test/support/`.

*Excluded:*
- A ação de cancelar e a conversão dos ingressos em cancelados e estornados (F07). Aqui o evento
  `cancelled` e os ingressos `refunded`/`cancelled` são postos direto no banco pelos testes e pela
  avaliação; a F07 verifica a cadeia real no XF-19.
- Rota nova, endpoint JSON do painel ou campo novo na API de parceiros (o contrato da API é fixo).
- Atualização em tempo real (fora de escopo; recarregar a página basta).
- Painel consolidado de vários eventos em "Meus eventos".
- Migração ou índice novo.

**Input contracts (Consumes):**
- F02: a página de gestão com verificação de dono — `renderManagementPage(db, options)` só é chamada
  depois de `findOwnedEvent`/`lockOwnedEvent` acharem o evento do organizador da sessão; `user.id`
  (`SessionUser`), `events.capacity`, `events.status` (inclusive `cancelled`), `events.organizer_id`;
  a edição (`updateEvent`) com a recusa da lotação abaixo das ocupadas.
- F03: tabela `tickets` (`event_id`, `status`, `price_cents`, `checked_in`), `availableSeats` de
  `src/tickets/seats.ts` (R05), `formatBRL` de `src/lib/money.ts` (espaço comum depois de "R$"), índice
  `ix_tickets_event_status (event_id, status)`.
- F04: ingressos `channel = 'api'` na mesma tabela; a consulta do painel não filtra o canal.
- F05: `tickets.checked_in = true` gravado em "Entrada liberada"; a resposta do
  `POST /organizador/eventos/{id}/checkin` é montada por `renderManagementPage` depois do `COMMIT`.

**Output contracts (Provides):**
- Painel do evento com os seis números (F07): `dashboardSection`, montada por `renderManagementPage` em
  todo estado do evento, inclusive cancelado. Depois do cancelamento real, a mesma consulta dá
  Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita "R$ 0,00" e Estornados igual
  aos ingressos estornados (XF-19, verificado no contrato da F07). A F07 acrescenta a sua seção depois
  do painel, em `renderManagementPage`.
- `loadDashboardCounts`, `dashboardItems`, `DASHBOARD_LABELS` e `DASHBOARD_METRICS`, reutilizáveis.

## 2. Architecture Impact

```mermaid
graph TD
    O["Organizador dono"] -->|"GET /organizador/eventos/{id}"| G["organizerAreaGuard (F01)"]
    O -->|"POST .../checkin, .../editar, .../publicar"| G
    G --> ER["src/events/routes.ts (F02)"]
    G --> CR["src/checkin/routes.ts (F05)"]
    ER -->|"dono conferido"| MG["src/events/management.ts (renderManagementPage)"]
    CR -->|"depois do COMMIT"| MG
    MG --> CS["src/checkin/pages.ts (seção Check-in)"]
    MG --> DR["src/dashboard/repository.ts (loadDashboardCounts)"]
    DR -->|"uma consulta agregada"| DB[("Postgres: events, tickets")]
    MG --> RU["src/dashboard/rules.ts (dashboardItems)"]
    RU --> SE["src/tickets/seats.ts (availableSeats, R05)"]
    RU --> MO["src/lib/money.ts (formatBRL)"]
    MG --> DP["src/dashboard/pages.ts (seção Painel)"]
    MG --> EP["src/events/pages.ts (managementPage com sections)"]
    NEXT["F07 cancelamento"] -.->|"seção seguinte"| MG
```

**Componentes afetados:** novos em `src/dashboard/`; modificados `src/events/management.ts` (lê o painel
e monta a seção) e `src/web/layout.ts` (uma regra de CSS). Nenhuma rota nova: `src/app.ts`,
`src/events/routes.ts` e `src/checkin/routes.ts` não mudam. Caminhos completos na seção 4.

## 3. Technical Decisions

| Decision | Chosen Approach | Alternative Considered | Trade-off |
|---|---|---|---|
| Fonte dos números | Uma instrução SQL por montagem da gestão: `events` (pelo id e pelo dono) `LEFT JOIN tickets`, com `count(*) FILTER (…)` por métrica e `sum(price_cents) FILTER (WHERE status = 'confirmed')` | Contadores desnormalizados em `events`, atualizados pela compra, pelo worker, pelo check-in e pelo cancelamento; ou carregar os ingressos e contar em TypeScript | Uma varredura do índice `ix_tickets_event_status` a cada carregamento (até 100.000 ingressos por evento); em troca, nenhuma escrita a mais nos caminhos quentes (compra, worker, check-in), nenhum contador que se desencontre do estado real e uma resposta sempre igual aos ingressos |
| Cálculo dos valores | Função pura `dashboardItems(counts)`: "Vagas disponíveis" por `availableSeats({ capacity, status }, confirmed + pending)` (F03); "Receita" por `formatBRL(revenueCents)`; os outros como inteiros | Calcular tudo no SQL (`GREATEST(capacity − …, 0)`, `to_char`) | Um passo em TypeScript; em troca, a R05 tem uma implementação só (a mesma da compra e da API), o formato de dinheiro é o mesmo da vitrine, e as regras se testam sem banco |
| Lotação e estado do evento | Lidos na mesma instrução das contagens | Usar o `event` que o chamador já tem | Uma coluna a mais na consulta; em troca, vagas e contagens vêm da mesma foto do banco (READ COMMITTED, uma instrução) |
| Dono no painel | `WHERE e.id = $1 AND e.organizer_id = $2`, com o `user.id` da sessão; id mal formado → `null` sem consultar; `null` em `renderManagementPage` → erro (página `500` genérica, sem dados) | Confiar só na conferência dos chamadores | Uma condição a mais; em troca, um chamador futuro que esqueça a conferência nunca mostra números de evento alheio |
| Receita | Soma de `tickets.price_cents` dos `confirmed`, como `bigint` (o driver devolve texto) convertido com `Number()` — no máximo 100.000 × 10.000.000 = 10¹² centavos, bem abaixo de 2⁵³ | Contagem de confirmados × preço atual do evento | O preço atual erraria a R03 (receita com o preço vigente em cada compra); a soma por ingresso acerta por construção |
| Marcação | `<section class="dashboard" id="painel">`, `<h2>Painel</h2>` e `<dl class="dashboard-numbers">` com um par `<dt>rótulo</dt><dd data-metric="…">valor</dd>` por linha | Tabela; lista com o texto "Confirmados: 3" | O atributo `data-metric` e o par na mesma linha deixam a leitura por `grep` inequívoca (a página de evento cancelado tem outro `<dl>` com `<dt>`/`<dd>`, o dos dados do evento) |
| Estados do evento | O painel aparece em rascunho (zeros; vagas = lotação), publicado e cancelado (vagas 0) | Só em evento publicado | O organizador vê o mesmo painel antes e depois de publicar e depois de cancelar (F07 depende disso no XF-19) |
| Atualização | Recalculado a cada montagem, sem cache; a resposta do check-in já traz o painel com a entrada contada | Cache curto; atualização por JavaScript | Uma consulta por página; em troca, recarregar sempre mostra o estado atual, como o PRD pede |
| Layout | `dl.dashboard-numbers` entra na mesma regra de CSS de `dl.details` (grade de duas colunas) | Nenhum CSS (o `dd` cairia abaixo do `dt`) | Uma linha em `src/web/layout.ts`; em troca, o número fica "ao lado" do rótulo, como o PRD descreve |
| Migração | Nenhuma: as colunas e o índice da F03 bastam | Índice parcial para confirmados | Nenhum arquivo de migração novo |

### Assumptions

Decisões tomadas pela **Auto-Accept Policy** (sem usuário disponível; o usuário autorizou o trabalho
autônomo). Cada uma cita a linha da política que a produziu; todas ficam para revisão do usuário.

- **A1 — Painel em todos os estados** ("Partial PRD specifications"): rascunho mostra zeros, "Vagas
  disponíveis" igual à lotação (R05: só o cancelado zera) e "R$ 0,00"; cancelado mostra "Vagas
  disponíveis" 0 e as contagens que existirem.
- **A2 — Formato dos números** ("Partial PRD specifications"): contagens como inteiros sem separador de
  milhar (`1000`), como a lotação já aparece na gestão; "Receita" por `formatBRL` ("R$ 350,00",
  "R$ 0,00", "R$ 1.500,00"), com espaço comum depois de "R$".
- **A3 — Uma consulta agregada, sem cache nem contador** ("Technical decisions with a clear
  recommendation"): seção 3, linha "Fonte dos números".
- **A4 — Dono também no SQL do painel** (mesma linha): sem a linha do evento do dono,
  `renderManagementPage` lança um erro e o handler global responde a página `500` genérica; isso só
  aconteceria com um chamador que pulasse a conferência do dono.
- **A5 — Marcação estável** ("Contract environment/criteria not derivable"): seção `id="painel"`,
  título `<h2>Painel</h2>` e as chaves `data-metric` `confirmed`, `pending`, `check_ins`,
  `available_seats`, `revenue` e `refunded`, uma por linha (seção 5). O contrato lê o painel por elas.
- **A6 — Números ao lado dos rótulos** ("Technical decisions with a clear recommendation"): a regra de
  CSS de `dl.details` passa a valer também para `dl.dashboard-numbers`.
- **A7 — Estados que a F06 não alcança** ("Contract environment/criteria not derivable"): evento
  `cancelled` e ingressos `refunded`/`cancelled` são postos direto no banco nos testes e na avaliação;
  a cadeia real fica no XF-19 (F07).
- **A8 — Pendente que precisa durar no teste** ("Technical decisions with a clear recommendation"): no
  gate `test-integration` o fator 0,05 deixa o final `0003` pendente só por 1,5 a 2 s. Quando um teste
  precisa ler o painel com um ingresso pendente (AC-F06-02 e AC-F06-03), ele compra pelo serviço
  `purchaseTicket` com o fator padrão (1), que deixa o `0003` pendente por 30 a 40 s; a cadeia pela rota
  da vitrine e pela API continua nos testes de XF-12 e XF-13. Testes que leem o pendente comprado pela
  rota (XF-12, final `0004`) leem o painel logo depois da compra e conferem no banco que ele ainda está
  `pending`.
- **A9 — Helper de leitura do painel nos testes** ("Technical decisions with a clear recommendation"):
  `test/support/dashboard.ts` (seção 7) e uma linha nova na tabela do harness do `GATES.md`. A wave 5 só
  tem a F06, então mexer no `GATES.md` não gera conflito.
- **A10 — Sem rota, sem JSON e sem campo novo na API** ("Partial PRD specifications"): o PRD pede a seção
  na página de gestão; o contrato da API de parceiros é fixo.
- **A11 — Receita como `bigint` convertido com `Number()`** ("Partial PRD specifications"): o maior valor
  possível (10¹² centavos) cabe com folga num número do JavaScript.

## 4. Component Overview

**Backend (`src/`):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `src/dashboard/rules.ts` | New | Regras puras do painel (R05, R12) | `DashboardMetric` (`'confirmed' \| 'pending' \| 'check_ins' \| 'available_seats' \| 'revenue' \| 'refunded'`); `DASHBOARD_METRICS` (a ordem fixa); `DASHBOARD_LABELS` (rótulos exatos da seção 5); `DASHBOARD_TITLE` ("Painel"); `DashboardCounts` (`capacity`, `eventStatus`, `confirmed`, `pending`, `checkIns`, `refunded`, `revenueCents`); `DashboardItem` (`metric`, `label`, `value` em texto); `dashboardItems(counts)` → os seis itens, na ordem |
| `src/dashboard/repository.ts` | New | Leitura agregada | `loadDashboardCounts(db: Queryable, eventId, organizerId)` → `DashboardCounts \| null`: id mal formado → `null` sem consultar; uma instrução SQL (seção 6); `null` se o evento não existe ou é de outro dono |
| `src/dashboard/pages.ts` | New | HTML da seção | `dashboardSection(items: DashboardItem[])` → `SafeHtml` com a marcação da seção 5 (valores escapados pelo `html`) |
| `src/events/management.ts` | Modified | Montagem única da gestão | `renderManagementPage(db, options)` passa a usar `db`: chama `loadDashboardCounts(db, event.id, user.id)` (sem linha → erro, A4), monta `sections = [checkinSection(…), dashboardSection(dashboardItems(counts))]`; a F07 acrescenta a sua seção depois. Nenhum chamador muda |
| `src/web/layout.ts` | Modified | CSS comum | as regras de `dl.details` e `dl.details dd` passam a valer também para `dl.dashboard-numbers` (A6) |

**Documentação de gates:**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `GATES.md` | Modified | Harness da suíte de integração | uma linha na tabela "Harness da suíte de integração" para `test/support/dashboard.ts` (A9) |

**Database:**

| Migration File | Tables Affected | Operation | Notes |
|---|---|---|---|
| — | `events`, `tickets` (só leitura) | Nenhuma | Sem migração nem índice novo |

## 5. API Contracts

Nenhum endpoint novo. A F06 muda o HTML das respostas que mostram a página de gestão, todas montadas
por `renderManagementPage`.

**Textos fixos da interface (R12, exatos):**

| Onde | Texto |
|---|---|
| Título da seção | "Painel" |
| Rótulos, nesta ordem | "Confirmados", "Pendentes", "Check-ins", "Vagas disponíveis", "Receita", "Estornados" |
| Receita | `formatBRL`: "R$ 350,00", "R$ 0,00", "R$ 1.500,00" — espaço comum (U+0020) depois de "R$", nunca U+00A0 |

**Definição de cada número (só ingressos do evento, de qualquer canal):**

| `data-metric` | Rótulo | Valor |
|---|---|---|
| `confirmed` | Confirmados | ingressos `confirmed`, com ou sem check-in |
| `pending` | Pendentes | ingressos `pending` |
| `check_ins` | Check-ins | ingressos `confirmed` com `checked_in = true` (estornado com check-in não conta) |
| `available_seats` | Vagas disponíveis | `availableSeats({ capacity, status }, confirmed + pending)`: lotação − ocupadas; 0 em evento `cancelled`; nunca negativo (R05) |
| `revenue` | Receita | `formatBRL(soma de price_cents dos confirmed)`; "R$ 0,00" sem confirmados |
| `refunded` | Estornados | ingressos `refunded` |

`declined` e `cancelled` não aparecem em nenhum número, nem ocupam vaga.

**Seção na página (entre a seção "Check-in" e a de cancelamento da F07):**

```html
<section class="dashboard" id="painel">
<h2>Painel</h2>
<dl class="dashboard-numbers">
<dt>Confirmados</dt><dd data-metric="confirmed">3</dd>
<dt>Pendentes</dt><dd data-metric="pending">0</dd>
<dt>Check-ins</dt><dd data-metric="check_ins">0</dd>
<dt>Vagas disponíveis</dt><dd data-metric="available_seats">0</dd>
<dt>Receita</dt><dd data-metric="revenue">R$ 350,00</dd>
<dt>Estornados</dt><dd data-metric="refunded">0</dd>
</dl>
</section>
```

Cada par `<dt>…</dt><dd data-metric="…">…</dd>` fica numa linha só, sem espaço entre as tags (o
contrato o lê com `grep -o`).

**Respostas afetadas:**

| Requisição | Quem | HTTP | Painel |
|---|---|---|---|
| `GET /organizador/eventos/{id}` | dono | 200 | sim, com o estado atual |
| `POST /organizador/eventos/{id}/checkin` (F05) | dono | 200 (as cinco mensagens da R10) ou 422 (código vazio) | sim, montado depois do `COMMIT`: a entrada liberada já conta em "Check-ins" |
| `POST /organizador/eventos/{id}/editar` recusado | dono | 422 (campo inválido ou lotação abaixo das ocupadas) ou 409 (evento cancelado) | sim, com os números de antes (nada foi gravado) |
| `POST /organizador/eventos/{id}/publicar` recusado | dono | 409 (evento cancelado) | sim |
| Edição e publicação aceitas | dono | 303 para a gestão | sim, no `GET` seguinte |
| Qualquer uma acima | outro organizador; id inexistente ou mal formado | 404 "Evento não encontrado" | **não** — nenhum número, rótulo do painel nem nome do evento (F02, R13) |
| Qualquer uma acima | participante | 403 "Acesso restrito a organizadores" (guarda da F01) | não |
| Qualquer uma acima | visitante | 303 para `/entrar?next=…` (guarda da F01) | não |
| Falha inesperada do banco, ou evento sem dono conferido (A4) | — | 500 página genérica | não |

### Módulo: `loadDashboardCounts(db, eventId, organizerId)` (Provides para F07)

| Entrada | Tipo | Observação |
|---|---|---|
| `db` | `Queryable` | pool ou cliente de transação |
| `eventId` | string | `isId('evt', …)` falso → `null`, sem consulta |
| `organizerId` | string | `user.id` da sessão |

**Resultado:** `DashboardCounts` ou `null`. Exemplo para o E1 do Fluxo do avaliador no passo 9:

```json
{
  "capacity": 3,
  "eventStatus": "published",
  "confirmed": 3,
  "pending": 0,
  "checkIns": 0,
  "refunded": 0,
  "revenueCents": 35000
}
```

`dashboardItems` desse resultado:

```json
[
  { "metric": "confirmed", "label": "Confirmados", "value": "3" },
  { "metric": "pending", "label": "Pendentes", "value": "0" },
  { "metric": "check_ins", "label": "Check-ins", "value": "0" },
  { "metric": "available_seats", "label": "Vagas disponíveis", "value": "0" },
  { "metric": "revenue", "label": "Receita", "value": "R$ 350,00" },
  { "metric": "refunded", "label": "Estornados", "value": "0" }
]
```

### Montagem: `renderManagementPage(db, options)`

`options` não muda (`{ user, event, values?, errors?, notice?, error?, checkin? }`). A montagem lê o
painel por `db` com `event.id` e `user.id` e devolve a gestão com `sections = [check-in, painel]`. A F07
acrescenta a seção de cancelamento depois do painel, sem mudar os chamadores.

## 6. Data Model

**Sem mudança de esquema.** Colunas e índice usados, todos da F02 e da F03:

**Table: `events` (F02)**

| Column | Type | Uso na F06 |
|---|---|---|
| `id` | `text` | filtro |
| `organizer_id` | `text` | filtro do dono (A4) |
| `capacity` | `integer` | "Vagas disponíveis" |
| `status` | `varchar(20)` | `cancelled` zera "Vagas disponíveis" (R05) |

**Table: `tickets` (F03)**

| Column | Type | Uso na F06 |
|---|---|---|
| `event_id` | `text` | junção com o evento |
| `status` | `varchar(20)` | `confirmed`, `pending`, `refunded` contados; `declined`, `cancelled` ignorados |
| `checked_in` | `boolean` | "Check-ins" (só com `status = 'confirmed'`) |
| `price_cents` | `integer` | "Receita" (só `confirmed`) |

**Indexes:**

| Index Name | Columns | Type | Purpose |
|---|---|---|---|
| `events_pkey` (F02) | `id` | btree | acha o evento |
| `ix_tickets_event_status` (F03) | `event_id, status` | btree | ingressos do evento numa varredura do índice |

**Consulta do painel (uma instrução, descrita):**

```sql
SELECT e.capacity,
       e.status,
       count(t.id) FILTER (WHERE t.status = 'confirmed')::int                    AS confirmed,
       count(t.id) FILTER (WHERE t.status = 'pending')::int                      AS pending,
       count(t.id) FILTER (WHERE t.status = 'confirmed' AND t.checked_in)::int   AS check_ins,
       count(t.id) FILTER (WHERE t.status = 'refunded')::int                     AS refunded,
       coalesce(sum(t.price_cents) FILTER (WHERE t.status = 'confirmed'), 0)::bigint AS revenue_cents
  FROM events e
  LEFT JOIN tickets t ON t.event_id = e.id
 WHERE e.id = $1 AND e.organizer_id = $2
 GROUP BY e.id;
```

Sem ingressos, o `LEFT JOIN` dá contagens 0 e a soma nula vira 0 (`coalesce`). Sem linha (evento
inexistente ou de outro dono) → `null`. Nenhuma trava: é só leitura, fora de transação, depois do
`COMMIT` da ação (check-in, edição) que veio antes na mesma requisição.

## 7. Testing Strategy

Suítes do `GATES.md`: **unit** (regras puras de `src/dashboard/rules.ts`) e **integration** (app real por
HTTP, Postgres dos gates, worker de pagamentos ligado, `CATRACA_GATEWAY_DELAY_FACTOR=0.05` definido
pelo comando do gate). Sem suíte e2e: o navegador é verificação em tempo de execução (contrato).

Política de dados: cada teste cria as próprias contas (`createUser`), os próprios eventos pelos
formulários da F02 (`createPublishedEvent`, ou o formulário com `publish: false`), as compras pela rota
da vitrine, pela API (`partnerRequest`, com `seed(pool)` no `before`) ou pelo serviço `purchaseTicket`
(A8), e lê só os próprios ingressos. Estados que a F06 não alcança (`events.status = 'cancelled'`,
`tickets.status = 'refunded'`/`'cancelled'`) são postos no banco (A7). Esperas pelo worker por consulta
repetida com limite de tempo, nunca pausa fixa. As asserções do painel leem a seção pelo helper e
comparam com os rótulos e valores **literais** do brief (não importam `DASHBOARD_LABELS`).

Notação abaixo: ⟨C; P; K; V; R; E⟩ = Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita,
Estornados, nesta ordem.

| Test File | Test Type | Target | Coverage Goal |
|---|---|---|---|
| `test/unit/dashboardRules.test.ts` | Unit | `src/dashboard/rules.ts` | rótulos e ordem, R05, formato da receita |
| `test/integration/dashboard.test.ts` | Integration | gestão (`src/events/management.ts`, `src/dashboard/*`) | `DASHBOARD-01` inteiro |
| `test/integration/dashboardIsolation.test.ts` | Integration | gestão e ações com outra sessão | `DASHBOARD-ISOLATION-01` (XF-11, R13) |
| `test/integration/dashboardCrossFeature.test.ts` | Integration | cadeias vitrine/API → check-in → painel; edição → painel | `DASHBOARD-XF-01` (XF-11 a XF-14) |
| `test/support/dashboard.ts` | Helper | — | `readDashboard(html)` → os pares `{ label, metric, value }` na ordem da página (lidos dos `<dt>`/`<dd data-metric>` da seção `id="painel"`); `[]` se não houver painel |

**`test/unit/dashboardRules.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `DASHBOARD_LABELS e DASHBOARD_METRICS trazem os seis rótulos exatos da R12, nesta ordem` | título e rótulos | "Painel"; "Confirmados", "Pendentes", "Check-ins", "Vagas disponíveis", "Receita", "Estornados", nesta ordem |
| `evento sem vendas dá zeros, a lotação em Vagas disponíveis e R$ 0,00` | lotação 7, publicado e rascunho, contagens 0 | valores `0`, `0`, `0`, `7`, `R$ 0,00`, `0` |
| `Vagas disponíveis é lotação menos pendentes e confirmados (R05)` | lotação 10, 3 confirmados, 1 pendente | `6`; recusados/estornados fora (só entram as contagens de confirmados e pendentes) |
| `Vagas disponíveis é 0 em evento cancelado e nunca negativo` | cancelado com 2 confirmados e lotação 5; publicado com ocupadas acima da lotação | `0` e `0` |
| `Receita vem de formatBRL com espaço comum` | 35000, 0, 150000 | `R$ 350,00`, `R$ 0,00`, `R$ 1.500,00`; nenhum U+00A0 |
| `Check-ins, Pendentes e Estornados passam como vieram, sem separador de milhar` | 1000 confirmados, 2 check-ins, 4 estornados | `1000`, `2`, `4` |

**`test/integration/dashboard.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `a gestão do dono mostra a seção Painel depois do Check-in, com os seis rótulos na ordem, em rascunho, publicado e cancelado (AC-F06-01)` | eventos de lotação 10, R$ 80,00: um rascunho e um publicado, que depois é cancelado (banco) | `200`; `<h2>Painel</h2>`; índice de `id="check-in"` < índice de `id="painel"`; `readDashboard` com os seis rótulos literais, nesta ordem; vagas `10`, `10`, `0` |
| `o painel aparece na resposta do check-in e nas recusas da edição (AC-F06-01)` | publicado de lotação 10, R$ 80,00: `POST …/checkin` com `ZZZZZZZZ`; `POST …/editar` com lotação `abc` | `200` e `422`; nos dois, os seis rótulos na ordem e ⟨0; 0; 0; 10; R$ 0,00; 0⟩ |
| `evento sem vendas mostra zeros, Vagas disponíveis igual à lotação e Receita R$ 0,00 (AC-F06-05)` | rascunho de lotação 7, R$ 25,00; depois publicado | ⟨0; 0; 0; 7; R$ 0,00; 0⟩ nos dois estados |
| `Confirmados inclui os que têm check-in, Check-ins só confirmados com check-in, Pendentes os pendentes e Vagas disponíveis segue a R05 (AC-F06-02)` | lotação 10, R$ 80,00: K1–K3 `0001` e K4 `0002` pela vitrine; espera; check-in de K1; K5 `0003` por `purchaseTicket` (fator 1, A8); depois K1 → `refunded` (banco) | ⟨3; 1; 1; 6; R$ 240,00; 0⟩; depois ⟨2; 1; 0; 7; R$ 160,00; 1⟩ |
| `Receita soma só os confirmados pelo preço pago, com espaço comum; pendente, recusado, cancelado e estornado não entram (AC-F06-03)` | lotação 10, R$ 100,00: R3, R4 `0001` e R2 `0002` pela vitrine; espera; R1 `0003` por `purchaseTicket` (A8); depois R3 → `refunded`, R1 → `cancelled`, R4 → `refunded` (banco) | ⟨2; 1; 0; 7; R$ 200,00; 0⟩ → ⟨1; 1; 0; 8; R$ 100,00; 1⟩ → ⟨1; 0; 0; 9; R$ 100,00; 1⟩ → ⟨0; 0; 0; 10; R$ 0,00; 2⟩; o valor da receita contém U+0020 depois de "R$" e nenhum U+00A0 |
| `com dois confirmados a R$ 100,00 e um depois da mudança para R$ 150,00, a Receita é R$ 350,00 (AC-F06-04)` | lotação 3, R$ 100,00: P1, P2 `0001`; espera; edição preço `150,00`; P3 `0001`; espera | ⟨2; 0; 0; 1; R$ 200,00; 0⟩ antes e depois da edição; ⟨3; 0; 0; 0; R$ 350,00; 0⟩ no fim; banco `price_cents` 10000, 10000, 15000 |
| `em evento cancelado Vagas disponíveis é 0 e, com a conversão dos ingressos, a Receita volta a R$ 0,00 (AC-F06-02, AC-F06-03)` | lotação 5, R$ 40,00: X1, X2 `0001`; espera; X3 `0003` por `purchaseTicket` (A8); evento → `cancelled`; depois pendentes → `cancelled` e confirmados → `refunded` (banco) | "Estado: Cancelado" com a seção; ⟨2; 1; 0; 0; R$ 80,00; 0⟩; depois ⟨0; 0; 0; 0; R$ 0,00; 2⟩ |
| `o painel vem de uma só consulta agregada, qualquer que seja o número de ingressos` | `Queryable` que conta as chamadas sobre o pool; evento sem ingressos e evento com 12 ingressos (pendentes, confirmados com e sem check-in, recusados, cancelados, estornados) | `loadDashboardCounts` faz exatamente 1 consulta nos dois; `renderManagementPage` faz o mesmo número de consultas nos dois; os números batem com os ingressos criados |

**`test/integration/dashboardIsolation.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `outro organizador não vê o painel nem números do evento alheio pelo endereço direto (XF-11)` | evento de A (lotação 4, R$ 30,00) com um confirmado; B abre a gestão | `404`; "Evento não encontrado"; sem `id="painel"`, `data-metric`, "Confirmados", "Vagas disponíveis", "Receita", "Estornados" nem o nome; `readDashboard` → `[]` |
| `as ações de outro organizador sobre o evento alheio respondem 404 sem painel (XF-11)` | B: `POST …/checkin` (`ZZZZZZZZ`), `POST …/editar` (formulário válido), `POST …/publicar` | `404` nos três, sem `data-metric` nem o nome; o painel de A continua ⟨1; 0; 0; 3; R$ 30,00; 0⟩ |
| `a lista e a gestão do outro organizador mostram só os eventos e os números dele (XF-11)` | B lista os eventos; B cria e publica o próprio evento de lotação 2 | a lista de B sem o nome do evento de A; o painel do evento de B ⟨0; 0; 0; 2; R$ 0,00; 0⟩ |
| `participante recebe 403 e visitante vai ao login, sem painel (XF-11)` | `GET` da gestão com participante e sem cookie | `403` "Acesso restrito a organizadores", sem `data-metric` nem o nome; `303` para `/entrar?next=%2Forganizador%2Feventos%2F<id>` |

**`test/integration/dashboardCrossFeature.test.ts`:**

Um helper do arquivo, `runE1ThroughStep9()`, faz os passos 4 a 9 do Fluxo do avaliador com a rota da
vitrine (conta nova de participante, C1 `0001`) e a API (T2 `0004`, T3 `0001`, T4 `0001`), a edição
recusada (lotação 1) e a aceita (preço `150,00`, lotação 3), e devolve o evento, os códigos e os
painéis lidos em cada passo.

| Test Function | Description | Assertions |
|---|---|---|
| `XF-11 (F02 → F06): Vagas disponíveis acompanha a lotação editada e a recusa não muda o painel` | lotação 3, R$ 60,00, Q1 e Q2 `0001` pela vitrine; edições lotação 6, 1 (recusada), 2 | ⟨2; 0; 0; 1; R$ 120,00; 0⟩ → ⟨2; 0; 0; 4; R$ 120,00; 0⟩ → `422` com "A lotação não pode ficar menor que as vagas ocupadas (2)" e ⟨2; 0; 0; 4; R$ 120,00; 0⟩ na resposta, lotação 6 no banco → ⟨2; 0; 0; 0; R$ 120,00; 0⟩; `availableSeats` da API `1`, `4`, `4`, `0` |
| `XF-12 (F03 → F06): Fluxo do avaliador, passos 4 a 9 — Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 350,00, Estornados 0` | `runE1ThroughStep9()` | publicado ⟨0; 0; 0; 2; R$ 0,00; 0⟩; C1 confirmado ⟨1; 0; 0; 1; R$ 100,00; 0⟩; T2 pendente (conferido no banco) ⟨1; 1; 0; 0; R$ 100,00; 0⟩ e API `0`; T2 recusado ⟨1; 0; 0; 1; R$ 100,00; 0⟩ e API `1`; T3 confirmado ⟨2; 0; 0; 0; R$ 200,00; 0⟩; recusa da lotação 1 com ⟨2; 0; 0; 0; R$ 200,00; 0⟩; edição aceita ⟨2; 0; 0; 1; R$ 200,00; 0⟩; T4 confirmado ⟨3; 0; 0; 0; R$ 350,00; 0⟩; banco `web/confirmed/10000`, `api/declined/10000`, `api/confirmed/10000`, `api/confirmed/15000` |
| `XF-14 (F05 → F06): Fluxo do avaliador, passo 10 — o check-in de C1 leva Check-ins a 1 e Confirmados continua 3` | `runE1ThroughStep9()`; check-in de C1, C1 de novo, C2, `ZZZZZZZZ` | "Entrada liberada" e ⟨3; 0; 1; 0; R$ 350,00; 0⟩ na própria resposta e no `GET` seguinte; "Ingresso já utilizado", "Ingresso não confirmado", "Ingresso inválido para este evento", cada um com ⟨3; 0; 1; 0; R$ 350,00; 0⟩; banco: um só `checked_in` no evento |
| `XF-13 (F04 → F06): 30 compras simultâneas pela API num evento de lotação 5 → em até 10 s, Confirmados 5 e Vagas disponíveis 0` | 3 rodadas, cada uma num evento novo (lotação 5, R$ 10,00), 30 `POST` simultâneos com `0001` | 5 `202` e 25 `409` `sold_out`; painel lido até ⟨5; 0; 0; 0; R$ 50,00; 0⟩ com limite de 10 s |
| `XF-13 (F04 → F06): ingresso da API confirmado → Entrada liberada e conta em Check-ins; recusado → Ingresso não confirmado e fora do painel` | evento da rajada; outro evento (lotação 2, R$ 20,00) com uma compra `0002` pela API | check-in de um código da rajada → "Entrada liberada" e ⟨5; 0; 1; 0; R$ 50,00; 0⟩; `GET /api/partner/tickets/{id}` com `"checkedIn":true`; o recusado → "Ingresso não confirmado" e ⟨0; 0; 0; 2; R$ 0,00; 0⟩ |

**Cross-feature:** `XF-11` (F02 → F06), `XF-12` (F03 → F06), `XF-13` (F04 → F06) e `XF-14` (F05 → F06)
são cobertos aqui. O que parte da F06 fica no contrato consumidor: `XF-19` (F07, painel depois do
cancelamento real).
