# Spec — F02. Eventos e vitrine

## 1. Technical Overview

**What.** O ciclo de vida do evento do lado do organizador e a sua exposição ao público: a tabela
`events`, a criação (sempre em rascunho), a edição (inclusive depois de publicado), a publicação, a
lista "Meus eventos", a página de gestão de cada evento (`/organizador/eventos/{id}`), a vitrine
(`/`) e a página pública do evento (`/eventos/{id}`). A verificação de dono vale em toda rota de
leitura e de ação da área de organizador (R13), e a regra de visibilidade (R02) — só evento
publicado e não cancelado aparece ao público — fica num único ponto do repositório, que a F03 e a
F04 reutilizam.

**Why.** Todas as features seguintes consomem o evento: a compra (F03) trava a linha do evento e lê
lotação e preço; a API (F04) lista os eventos à venda pela mesma regra da vitrine; check-in (F05),
painel (F06) e cancelamento (F07) são seções da página de gestão desta feature e herdam a
verificação de dono dela. Por isso a F02 fixa, além das telas, três pontos de integração: a consulta
"à venda" (publicado e não cancelado), a transação de edição que trava a linha do evento (onde a F03
encaixa a validação de lotação × vagas ocupadas) e a página de gestão montada por seções.

**Scope.**

*Included:*
- Migração `002_events.sql` com a tabela `events` (estados `draft`, `published`, `cancelled`).
- Utilitários de data (fuso America/Sao_Paulo, formato "05/12/2026 21:00") e de dinheiro
  ("R$ 100,00"; entrada "150", "150,00", "150.00").
- Validação do formulário de evento com as mensagens do PRD (R01).
- Serviço de eventos: criar, editar e publicar, com dono verificado no backend e a linha do evento
  travada (`SELECT … FOR UPDATE`) na edição e na publicação.
- Área do organizador: "Meus eventos", "Novo evento", página de gestão com edição e publicação.
- Vitrine e página pública, com a regra da R02.
- Evento cancelado (estado posto pela F07): fora da vitrine e da página pública, listado em "Meus
  eventos" como "Cancelado", página de gestão sem formulário e sem "Publicar", e edição ou
  publicação por requisição direta recusadas com "Evento cancelado não pode ser editado"
  (decisão do usuário, seção 3).
- Ajuste de um teste da F01 que esperava "Página não encontrada" numa rota que esta feature cria.

*Excluded (outras features):* área de compra na página pública, "Ingressos esgotados" na vitrine e a
contagem real de vagas ocupadas (F03); listagem da API (F04); seções de check-in (F05), painel (F06)
e cancelamento, com a ação de cancelar (F07).

**Input contracts (Consumes, da F01):**
- `request.user = { id, name, email, role } | null`, resolvido em toda requisição.
- Hook `organizerAreaGuard` em todo o prefixo `/organizador`: visitante → `303` para
  `/entrar?next=…`; participante → `403` "Acesso restrito a organizadores". As rotas desta feature
  rodam só para organizador e acrescentam a verificação de **dono**.
- Contas da seed `organizador.a@catraca.local` e `organizador.b@catraca.local` (senha `catraca123`).
- `layout`, `sendPage`, `notFoundPage`, tag `html`, `newId`, `withTransaction`.

**Output contracts (Provides):**
- Tabela `events` e o tipo `EventRecord` (`id`, `organizerId`, `name`, `startsAt`, `venue`,
  `capacity`, `priceCents`, `status`) — F03, F04, F05, F06, F07.
- `findOnSaleEvent(db, id)` e `listOnSaleEvents(db)`: a regra única "à venda" (publicado e não
  cancelado) — vitrine e página pública aqui; compra (F03) e listagem da API (F04).
- `findOwnedEvent(db, id, organizerId)` e `lockOwnedEvent(client, id, organizerId)`: leitura e trava
  com verificação de dono — seções de gestão de F05, F06 e F07.
- `updateEvent` com o ponto de validação da lotação: `capacityEditError(client, eventId, capacity)`
  em `src/events/occupancy.ts`, chamado com a linha do evento travada. Na F02 não há ingressos e a
  função sempre aprova; a F03 substitui o corpo pela contagem de vagas ocupadas (R03, R05).
- Página de gestão montada por seções (`managementPage({ …, sections })`): F05, F06 e F07
  acrescentam as suas seções sem reescrever a página.
- `formatBRL(cents)` (F03, F06) e `formatDateTime(date)` (F03).

## 2. Architecture Impact

```mermaid
graph TD
    V["Visitante / participante"] -->|"GET / e /eventos/{id}"| SR["src/showcase/routes.ts"]
    O["Organizador"] -->|"/organizador/*"| G["organizerAreaGuard (F01)"]
    G --> ER["src/events/routes.ts"]
    ER --> ES["src/events/service.ts"]
    ER --> EV["src/events/validation.ts"]
    ER --> EP["src/events/pages.ts"]
    SR --> SP["src/showcase/pages.ts"]
    SR --> REPO["src/events/repository.ts"]
    ES --> REPO
    ES --> OCC["src/events/occupancy.ts (F03 completa)"]
    EV --> LIB["src/lib/datetime.ts + src/lib/money.ts"]
    EP --> LIB
    SP --> LIB
    REPO --> DB[("Postgres: events")]
    F03["F03 compra"] -.->|"findOnSaleEvent, trava do evento"| REPO
    F04["F04 API"] -.->|"listOnSaleEvents"| REPO
    F567["F05, F06, F07"] -.->|"seções + lockOwnedEvent"| EP
```

**Componentes afetados:** novos em `src/events/`, `src/showcase/`, `src/lib/datetime.ts`,
`src/lib/money.ts` e a migração `002_events.sql`; modificados `src/app.ts` (registro das rotas),
`src/web/routes.ts` (remove a vitrine e "Meus eventos" provisórias), `src/lib/ids.ts` (validação de
formato de id) e `test/integration/access.test.ts`. Caminhos completos na seção 4.

## 3. Technical Decisions

| Decision | Chosen Approach | Alternative Considered | Trade-off |
|---|---|---|---|
| Regra "à venda" (R02) | Uma só condição SQL, `status = 'published'`, em `findOnSaleEvent` e `listOnSaleEvents`; vitrine, página pública, compra (F03) e API (F04) usam essas funções | Cada tela com o seu filtro | Um ponto a mais de indireção; em troca, vitrine e API nunca divergem (rascunho e cancelado ficam fora das duas) |
| Evento com data passada | Continua à venda e na vitrine enquanto estiver publicado (decisão do usuário) | Esconder pela data | O PRD põe o encerramento automático fora de escopo; a listagem da API segue a mesma regra, então vitrine e API concordam |
| Verificação de dono | Toda leitura e ação da área filtra por `organizer_id = request.user.id` no SQL; evento alheio, inexistente ou com id mal formado respondem o mesmo `404` "Evento não encontrado" | Carregar o evento e comparar o dono na rota | Nenhuma rota consegue esquecer o filtro sem que o teste de isolamento quebre; a resposta não revela se o id existe |
| Concorrência na edição | Editar e publicar rodam em transação com `SELECT … FOR UPDATE` na linha do evento, filtrada pelo dono | `UPDATE` direto | Uma consulta a mais; em troca, a F03 encaixa a validação "lotação ≥ vagas ocupadas" sob a mesma trava da compra, sem corrida |
| Ponto de validação da lotação | `capacityEditError(client, eventId, capacity)` em `src/events/occupancy.ts`, chamado sob a trava; na F02 devolve sempre `null` | A F03 reescrever o serviço de edição | Uma função que não faz nada até a F03; em troca, a F03 muda um só arquivo e a ordem das validações fica fixa aqui |
| Evento cancelado na F02 | O serviço recusa editar e publicar evento `cancelled` (`409`, "Evento cancelado não pode ser editado") e a gestão de evento cancelado não mostra formulário nem "Publicar" (decisão do usuário) | Deixar a trava para a F07 | A F02 testa o estado pondo-o direto no banco; a F07 só acrescenta a ação de cancelar e verifica tudo de ponta a ponta |
| Data na edição | Toda edição valida que a data enviada está no futuro, mesmo sem mudá-la (decisão do usuário, leitura literal da R01) | Validar só quando a data muda | Evento cuja data já passou só é editável movendo a data para o futuro |
| Fuso horário | Deslocamento fixo UTC−03:00 (America/Sao_Paulo não tem horário de verão desde 2019) para interpretar a entrada e formatar a saída | `Intl` com `timeZone: 'America/Sao_Paulo'` | Se o horário de verão voltar, o módulo de datas muda; em troca, nenhuma dependência dos dados de fuso do ICU na imagem Alpine e saída sempre "05/12/2026 21:00" |
| Dinheiro | Centavos inteiros no banco (`price_cents`); entrada convertida com aritmética de inteiros (sem `float`); saída "R$ 1.500,00" montada à mão com espaço comum | `Intl.NumberFormat('pt-BR', { style: 'currency' })` | O `Intl` gera espaço não separável (`U+00A0`) e o PRD fixa espaço comum; montar à mão evita o `replace` frágil |
| Formulário depois de POST | Sucesso → `303` para a página de gestão com `?aviso=criado|salvo|publicado` (texto fixo por chave); erro de campo → `422` re-renderizando o formulário com os valores digitados e a mensagem junto do campo | Cookie de mensagem flash | A chave do aviso fica no endereço, mas só três valores conhecidos geram texto; recarregar não reenvia o formulário |
| Campos de número | Lotação e preço em `input type="text"` com `inputmode`; data em `type="datetime-local"`; formulários com `novalidate` | `type="number"` | O navegador não bloqueia "2.5" nem "150,00": a validação é sempre a do servidor, a mesma por formulário e por requisição direta |
| Ids na URL | Id fora do formato `evt_` + 16 caracteres base32 responde `404` sem consultar o banco | Consultar com qualquer valor | Evita erro `500` com byte NUL ou texto inválido no parâmetro (mesmo problema que a F01 corrigiu no cadastro) |

### Assumptions

- Decisões do usuário nesta spec (2026-12-05): (1) a F02 já recusa editar e publicar evento cancelado e
  mostra a gestão dele sem formulário; (2) toda edição exige data no futuro; (3) evento publicado com
  data passada continua na vitrine e na página pública.
- Mensagens que o PRD não fixa, escolhidas aqui: "Informe o nome do evento", "O nome pode ter até 120
  caracteres", "Informe a data e hora de início", "Informe o local", "O local pode ter até 200
  caracteres", "A lotação pode ser de no máximo 100.000", "O preço pode ser de no máximo
  R$ 100.000,00".
- Preço mal formado — letras, sinal negativo, mais de duas casas decimais, separador de milhar —
  responde "O preço precisa ser maior que zero", como manda o PRD para "mal formado".
- Entrada de data aceita `AAAA-MM-DDTHH:MM` (valor do `datetime-local`), `AAAA-MM-DDTHH:MM:SS` e
  `DD/MM/AAAA HH:MM`, sempre no horário de São Paulo; data inexistente (31/02) é inválida. "No futuro"
  é estritamente depois do instante da requisição.
- Publicar não revalida a data (publicar não é editar). Publicar evento já publicado não muda nada e
  volta à gestão com o estado "Publicado".
- Vitrine ordenada pela data de início (mais próxima primeiro; empate pela criação). "Meus eventos"
  na mesma ordem, com todos os estados.
- O dono vê a página pública do próprio rascunho como qualquer um: "Evento não encontrado".
- Avisos depois do redirecionamento: `criado` → "Evento criado como rascunho.", `salvo` → "Alterações
  salvas.", `publicado` → "Evento publicado."; qualquer outro valor é ignorado.
- Nome e local passam por `trim` e recusam caracteres de controle (mesma regra da F01).
- Sem coluna de data de cancelamento nesta feature: a F07 acrescenta o que precisar em migração própria.

> Decisão registrada depois da avaliação da F02 (2026-12-05): um corpo de formulário com
> percent-encoding que não é UTF-8 válido (cliente em Latin-1, como o `curl` do Windows com "é" →
> `%E9`) é aceito e gravado como veio (`Bar do Z%E9`). Navegadores e o `curl` do Linux enviam UTF-8,
> e nenhum critério define essa entrada; o usuário decidiu manter o comportamento.

## 4. Component Overview

**Backend (`src/`):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `src/db/migrations/002_events.sql` | New | Esquema de eventos | Tabela `events`, índices e restrições (seção 6) |
| `src/lib/datetime.ts` | New | Datas | `parseStartsAt(text)` → `Date` ou `null` (formatos da seção 3, UTC−03:00, calendário válido); `formatDateTime(date)` → "05/12/2026 21:00"; `toDateTimeLocalValue(date)` → "2026-12-05T21:00" (valor do campo de edição). A F04 acrescenta aqui a forma ISO com fuso |
| `src/lib/money.ts` | New | Dinheiro | `parsePriceToCents(text)` → centavos ou `null` (aceita "150", "150,00", "150.00", "R$ 150,00"; até duas casas); `formatBRL(cents)` → "R$ 1.500,00" com espaço comum; `formatPriceInput(cents)` → "1500,00" (valor do campo de edição) |
| `src/lib/ids.ts` | Modified | Ids | `isId(prefix, value)`: confere o formato `prefixo_` + 16 caracteres `[a-z2-7]` |
| `src/events/types.ts` | New | Tipos | `EventStatus = 'draft' \| 'published' \| 'cancelled'`, `EventRecord`, `EventInput`, rótulos de estado ("Rascunho", "Publicado", "Cancelado") |
| `src/events/validation.ts` | New | Validação (R01) | `parseEventForm(body, now)`: campos `nome`, `inicio`, `local`, `lotacao`, `preco` → `EventInput` ou erros por campo (primeira mensagem de cada); constante `EVENT_MESSAGES` com os textos da seção 5. Zod, como `src/auth/validation.ts` |
| `src/events/repository.ts` | New | SQL de eventos | `insertEvent`, `findOwnedEvent`, `lockOwnedEvent` (`FOR UPDATE`), `updateEventFields`, `markPublished`, `listEventsByOrganizer`, `findOnSaleEvent`, `listOnSaleEvents`; mapeia linhas para `EventRecord` |
| `src/events/occupancy.ts` | New | Ponto de validação da lotação | `capacityEditError(client, eventId, capacity)` → mensagem ou `null`; na F02 sempre `null` (sem ingressos); a F03 implementa a contagem de vagas ocupadas |
| `src/events/service.ts` | New | Regras de ação | `createEvent(pool, organizerId, input)`; `updateEvent(pool, organizerId, eventId, input)` e `publishEvent(pool, organizerId, eventId)` em transação com a trava do evento; resultado `ok`, `not_found`, `cancelled` ou `capacity` (com a mensagem) |
| `src/events/pages.ts` | New | HTML da área | `myEventsPage`, `newEventPage`, `managementPage({ event, values, errors, notice, error, sections })`, formulário de evento reutilizado na criação e na edição |
| `src/events/routes.ts` | New | Rotas da área de organizador | `GET /organizador`, `GET /organizador/eventos/novo`, `POST /organizador/eventos`, `GET /organizador/eventos/:id`, `POST /organizador/eventos/:id/editar`, `POST /organizador/eventos/:id/publicar` |
| `src/showcase/pages.ts` | New | HTML público | `showcasePage(events)`, `publicEventPage(event)`; cada item da vitrine e a página pública deixam um ponto para a F03 acrescentar a compra ou "Ingressos esgotados" |
| `src/showcase/routes.ts` | New | Rotas públicas | `GET /` e `GET /eventos/:id` |
| `src/web/routes.ts` | Modified | Páginas-base | Remove a vitrine e "Meus eventos" provisórias; mantém `/healthz` e `/meus-ingressos` |
| `src/app.ts` | Modified | Montagem do app | Registra `eventRoutes` e `showcaseRoutes` |
| `src/web/layout.ts` | Modified | Layout | Estilo mínimo para lista de eventos e seções (sem critério visual) |

**Testes (`test/`):** arquivos e funções na seção 7. `test/support/events.ts` (novo helper) entra na
tabela de helpers do `GATES.md`.

**Database:**

| Migration File | Tables Affected | Operation | Notes |
|---|---|---|---|
| `src/db/migrations/002_events.sql` | `events` | CREATE | Aplicada pelo runner da F01 na subida (`npm run up`) e nos gates |

## 5. API Contracts

Rotas HTML com formulários `application/x-www-form-urlencoded`, no padrão da F01: sucesso de ação →
`303`; erro de campo → `422` com o formulário re-renderizado (valores digitados e mensagem junto do
campo, `<span class="field-error">`); não encontrado → `404` com a página de erro da F01 e o texto
"Evento não encontrado" (sem nome, números nem dados do evento, nem no `<title>`). Toda rota de
`/organizador` passa antes pela guarda da F01 (visitante `303` login, participante `403`).

**Textos fixos da interface:**

| Onde | Texto |
|---|---|
| Estados | "Rascunho", "Publicado", "Cancelado" |
| Botões | "Novo evento" (link), "Criar evento", "Salvar alterações", "Publicar" |
| Rótulos do formulário | "Nome", "Data e hora de início", "Local", "Lotação", "Preço (R$)" |
| Erros (PRD) | "A data de início precisa estar no futuro"; "A lotação precisa ser um número inteiro maior ou igual a 1"; "O preço precisa ser maior que zero"; "Evento não encontrado"; "Evento cancelado não pode ser editado" |
| Erros (seção 3) | "Informe o nome do evento"; "O nome pode ter até 120 caracteres"; "Informe a data e hora de início"; "Informe o local"; "O local pode ter até 200 caracteres"; "A lotação pode ser de no máximo 100.000"; "O preço pode ser de no máximo R$ 100.000,00" |
| Avisos | "Evento criado como rascunho.", "Alterações salvas.", "Evento publicado." |
| Vitrine vazia | "Nenhum evento à venda no momento." |
| "Meus eventos" vazio | "Você ainda não tem eventos." |

**Formulário de evento (criação e edição):**

| Field | Type | Required | Validation | Description |
|---|---|---|---|---|
| `nome` | string | Yes | 1 a 120 caracteres depois do `trim`, sem caracteres de controle | Nome do evento |
| `inicio` | string | Yes | formatos da seção 3; instante estritamente no futuro (R01) | Data e hora de início, horário de São Paulo |
| `local` | string | Yes | 1 a 200 caracteres depois do `trim`, sem caracteres de controle | Local |
| `lotacao` | string | Yes | só dígitos depois do `trim`; inteiro de 1 a 100.000 (R01) | Lotação |
| `preco` | string | Yes | "150", "150,00", "150.00" (prefixo "R$" opcional); até duas casas; maior que zero e até R$ 100.000,00 (R01) | Preço em reais, gravado em centavos |

**Request Example:** `nome=Jazz+no+Por%C3%A3o&inicio=2027-01-05T21%3A00&local=Bar+do+Z%C3%A9&lotacao=2&preco=100%2C00`

**Erros de campo (todas com `422`, primeira mensagem de cada campo):**

| Caso | Mensagem |
|---|---|
| `nome` vazio, só espaços ou com caractere de controle | "Informe o nome do evento" |
| `nome` com mais de 120 caracteres | "O nome pode ter até 120 caracteres" |
| `inicio` vazio ou em formato/calendário inválido | "Informe a data e hora de início" |
| `inicio` igual ou anterior ao instante atual | "A data de início precisa estar no futuro" |
| `local` vazio, só espaços ou com caractere de controle | "Informe o local" |
| `local` com mais de 200 caracteres | "O local pode ter até 200 caracteres" |
| `lotacao` vazia, não inteira ("2.5", "2,5", "abc", "-1") ou `0` | "A lotação precisa ser um número inteiro maior ou igual a 1" |
| `lotacao` acima de 100.000 | "A lotação pode ser de no máximo 100.000" |
| `preco` vazio, zero, negativo ou mal formado ("abc", "10,555", "1.500,00") | "O preço precisa ser maior que zero" |
| `preco` acima de R$ 100.000,00 | "O preço pode ser de no máximo R$ 100.000,00" |

### Endpoint: Meus eventos
- **Method:** GET · **Path:** `/organizador` · **Authentication:** organizador (guarda da F01)

**Response (200):** título "Meus eventos"; link "Novo evento" (`/organizador/eventos/novo`); lista
só dos eventos de `request.user.id`, cada um com o nome (link para `/organizador/eventos/{id}`), a data
"05/12/2026 21:00" e o estado ("Rascunho", "Publicado" ou "Cancelado"). Sem eventos: "Você ainda não
tem eventos.".

### Endpoint: Novo evento
- **Method:** GET · **Path:** `/organizador/eventos/novo` · **Authentication:** organizador

**Response (200):** título "Novo evento", formulário vazio com os cinco campos e o botão "Criar evento"
(`POST /organizador/eventos`).

### Endpoint: Criar evento
- **Method:** POST · **Path:** `/organizador/eventos` · **Authentication:** organizador

**Response (303):** `Location: /organizador/eventos/{id}?aviso=criado`. O evento nasce com
`status = 'draft'` e `organizer_id` = organizador da sessão (qualquer campo de estado ou de dono no
corpo é ignorado).

**Errors:** `422` com o formulário "Novo evento" re-renderizado (tabela de erros de campo); nada é
gravado.

### Endpoint: Página de gestão
- **Method:** GET · **Path:** `/organizador/eventos/{id}` · **Authentication:** organizador dono

**Response (200), por estado:**

| Estado | Conteúdo |
|---|---|
| `draft` | título = nome do evento; "Estado: Rascunho"; aviso, se houver; formulário de edição preenchido (`POST …/editar`, botão "Salvar alterações"); formulário com o botão "Publicar" (`POST …/publicar`) |
| `published` | idem, sem "Publicar"; "Estado: Publicado"; link "Ver na vitrine" (`/eventos/{id}`) |
| `cancelled` | "Estado: Cancelado"; dados do evento só para leitura (data, local, lotação, preço); nenhum formulário de edição, nenhum "Publicar" |

Depois dessas partes vêm as seções das features seguintes (`sections`), nesta ordem: check-in (F05),
painel (F06), cancelamento (F07).

**Errors:**

| Caso | HTTP Status | Response |
|---|---|---|
| id mal formado, inexistente ou de outro organizador | 404 | "Evento não encontrado" (página de erro, sem dados do evento) |

### Endpoint: Editar evento
- **Method:** POST · **Path:** `/organizador/eventos/{id}/editar` · **Authentication:** organizador dono

**Request:** os cinco campos do formulário de evento (todos enviados juntos).

**Response (303):** `Location: /organizador/eventos/{id}?aviso=salvo`. Rascunho continua rascunho;
publicado continua publicado. O novo preço vale para as compras seguintes (o preço pago fica no
ingresso, F03).

**Ordem de verificação (transação com a linha do evento travada):**

| Ordem | Caso | HTTP Status | Response |
|---|---|---|---|
| 1 | id mal formado, inexistente ou de outro organizador | 404 | "Evento não encontrado"; nada muda |
| 2 | evento cancelado | 409 | gestão do evento cancelado com "Evento cancelado não pode ser editado"; nada muda |
| 3 | erro de campo | 422 | gestão com o formulário re-renderizado e as mensagens; nada muda |
| 4 | `capacityEditError` devolve mensagem (a partir da F03) | 422 | mensagem junto do campo Lotação; nada muda |

### Endpoint: Publicar evento
- **Method:** POST · **Path:** `/organizador/eventos/{id}/publicar` · **Authentication:** organizador dono

**Response (303):** `Location: /organizador/eventos/{id}?aviso=publicado` quando o evento era
rascunho (passa a `published`); `Location: /organizador/eventos/{id}` sem mudar nada quando já estava
publicado.

**Errors:** `404` "Evento não encontrado" (id mal formado, inexistente ou alheio); `409` "Evento
cancelado não pode ser editado" (cancelado). Nada muda em nenhum dos dois.

### Endpoint: Vitrine
- **Method:** GET · **Path:** `/` · **Authentication:** nenhuma

**Response (200):** título "Vitrine"; um item por evento com `status = 'published'` (qualquer data),
ordenados por `starts_at` e depois `created_at`; cada item com o nome (link para `/eventos/{id}`), a
data "05/12/2026 21:00", o local e o preço "R$ 100,00". Sem eventos: "Nenhum evento à venda no
momento.". Rascunho e cancelado nunca aparecem.

### Endpoint: Página pública do evento
- **Method:** GET · **Path:** `/eventos/{id}` · **Authentication:** nenhuma

**Response (200):** título = nome do evento; data, local e preço nos mesmos formatos. A área de compra
é da F03.

**Errors:** `404` "Evento não encontrado" para id mal formado, inexistente, rascunho ou cancelado
(mesma resposta para todos, inclusive para o dono).

## 6. Data Model

**Table: `events`**

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | `text` | No | - | `evt_` + 16 caracteres base32 (`newId('evt')`) |
| `organizer_id` | `text` | No | - | Dono (conta com papel `organizer`) |
| `name` | `varchar(120)` | No | - | Nome, sem espaços nas pontas |
| `starts_at` | `timestamptz` | No | - | Data e hora de início |
| `venue` | `varchar(200)` | No | - | Local |
| `capacity` | `integer` | No | - | Lotação, 1 a 100.000 |
| `price_cents` | `integer` | No | - | Preço atual em centavos, 1 a 10.000.000 |
| `status` | `varchar(20)` | No | `'draft'` | `draft`, `published` ou `cancelled` |
| `created_at` | `timestamptz` | No | `now()` | Criação |
| `updated_at` | `timestamptz` | No | `now()` | Última edição ou publicação |

**Indexes:**

| Index Name | Columns | Type | Purpose |
|---|---|---|---|
| `ix_events_organizer_starts_at` | `organizer_id, starts_at` | btree | "Meus eventos" e verificação de dono |
| `ix_events_on_sale_starts_at` | `starts_at` `WHERE status = 'published'` | btree parcial | Vitrine e listagem da API (F04) |

**Constraints:**

| Constraint | Type | Definition | Purpose |
|---|---|---|---|
| `events_pkey` | PRIMARY KEY | `id` | Identificador |
| `fk_events_organizer` | FOREIGN KEY | `organizer_id REFERENCES users(id)` | Dono existe (sem cascata: contas não são apagadas) |
| `ck_events_capacity` | CHECK | `capacity BETWEEN 1 AND 100000` | R01 no banco |
| `ck_events_price_cents` | CHECK | `price_cents BETWEEN 1 AND 10000000` | R01 no banco |
| `ck_events_status` | CHECK | `status IN ('draft','published','cancelled')` | Estados válidos |
| `ck_events_name_not_blank` | CHECK | `length(btrim(name)) > 0` | Nome não vazio |
| `ck_events_venue_not_blank` | CHECK | `length(btrim(venue)) > 0` | Local não vazio |

A regra "data no futuro" fica só na aplicação: um `CHECK` com `now()` não é permitido no Postgres e
impediria que o evento ficasse no passado com o tempo.

**Migration Example (`002_events.sql`):**

```sql
-- F02: eventos.
CREATE TABLE events (
    id TEXT PRIMARY KEY,
    organizer_id TEXT NOT NULL CONSTRAINT fk_events_organizer REFERENCES users (id),
    name VARCHAR(120) NOT NULL CONSTRAINT ck_events_name_not_blank CHECK (length(btrim(name)) > 0),
    starts_at TIMESTAMPTZ NOT NULL,
    venue VARCHAR(200) NOT NULL CONSTRAINT ck_events_venue_not_blank CHECK (length(btrim(venue)) > 0),
    capacity INTEGER NOT NULL CONSTRAINT ck_events_capacity CHECK (capacity BETWEEN 1 AND 100000),
    price_cents INTEGER NOT NULL CONSTRAINT ck_events_price_cents CHECK (price_cents BETWEEN 1 AND 10000000),
    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CONSTRAINT ck_events_status CHECK (status IN ('draft', 'published', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_events_organizer_starts_at ON events (organizer_id, starts_at);
CREATE INDEX ix_events_on_sale_starts_at ON events (starts_at) WHERE status = 'published';
```

**Consultas-chave (descritas, sem código):**
- à venda: `… FROM events WHERE id = $1 AND status = 'published'`; lista com `ORDER BY starts_at, created_at`;
- do dono: `… WHERE id = $1 AND organizer_id = $2`; trava: a mesma com `FOR UPDATE`;
- edição: `UPDATE events SET name, starts_at, venue, capacity, price_cents, updated_at = now() WHERE id = $1`
  (dentro da transação que já travou e conferiu o dono);
- publicação: `UPDATE events SET status = 'published', updated_at = now() WHERE id = $1 AND status = 'draft'`.

## 7. Testing Strategy

Suítes do `GATES.md`: **unit** (`test/unit/`, sem banco, relógio recebido como argumento) e
**integration** (`test/integration/`, app real por HTTP contra o Postgres dos gates). Sem suíte e2e:
os controles das telas são exercitados à mão (`playwright-cli`) pelo implementador e pelo avaliador.

Política de dados: o banco dos gates é compartilhado pelos arquivos de uma execução. Cada teste cria
as próprias contas (`createUser`) e eventos com nomes únicos, e procura **o próprio** evento na
vitrine — nunca afirma que a vitrine está vazia nem conta a tabela inteira. Estados que só a F07
alcança (`cancelled`) e datas no passado são postos direto no banco pelo helper.

| Test File | Test Type | Target | Coverage Goal |
|---|---|---|---|
| `test/unit/datetime.test.ts` | Unit | `src/lib/datetime.ts` | cada formato aceito, calendário inválido, formatação |
| `test/unit/money.test.ts` | Unit | `src/lib/money.ts` | cada formato de entrada, limites, formatação com milhar e zero |
| `test/unit/eventValidation.test.ts` | Unit | `src/events/validation.ts` | cada mensagem da seção 5, com relógio fixo |
| `test/unit/ids.test.ts` | Unit (Modified) | `src/lib/ids.ts` | `isId` |
| `test/integration/events.test.ts` | Integration | `src/events/routes.ts`, `service.ts` | criar, validar, editar, publicar, gestão por estado, cancelado travado |
| `test/integration/showcase.test.ts` | Integration | `src/showcase/routes.ts` | R02 na vitrine e na página pública, formatos, ordem, evento passado |
| `test/integration/eventsIsolation.test.ts` | Integration | `src/events/routes.ts` | R13 entre organizadores, participante e visitante; XF-01 com as contas da seed |
| `test/integration/access.test.ts` | Integration (Modified) | guarda da F01 | o teste "organizador passa pela guarda: rota inexistente da área responde 404" passa a usar `/organizador/rota-inexistente`, porque `/organizador/eventos/evt_x` agora é a página de gestão (resposta "Evento não encontrado", coberta em `eventsIsolation.test.ts`) |
| `test/support/events.ts` | Suporte (New) | — | `futureDateTime(dias)` e `pastDateTime(dias)` no formato do campo; `createEventViaForm(baseUrl, cookie, campos)` → id; `publishViaForm`; `setEventStatus(db, id, status)` e `setEventStartsAt(db, id, data)` para estados e datas que a interface não alcança |

| Test Function | Description | Assertions |
|---|---|---|
| `parseStartsAt aceita datetime-local, segundos e dd/mm/aaaa` | três formatos | o mesmo instante, em UTC−03:00 |
| `parseStartsAt recusa formato e calendário inválidos` | "", "amanhã", "2026-02-31T10:00", "2026-13-01T10:00" | `null` |
| `formatDateTime usa dd/mm/aaaa hh:mm no horário de São Paulo` | `2026-12-06T00:00:00Z` | "05/12/2026 21:00" |
| `parsePriceToCents aceita 150, 150,00, 150.00 e R$ 150,00` | quatro entradas | `15000` |
| `parsePriceToCents recusa formatos inválidos` | "abc", "10,555", "1.500,00", "-10", "" | `null` |
| `formatBRL usa vírgula, milhar e espaço comum` | 10000, 35000, 150000, 0 | "R$ 100,00", "R$ 350,00", "R$ 1.500,00", "R$ 0,00"; nenhum `U+00A0` |
| `parseEventForm aceita um evento válido` | campos válidos, relógio fixo | `EventInput` com `priceCents` e `startsAt` corretos |
| `parseEventForm recusa data igual ou anterior ao relógio` | ontem; o próprio instante | "A data de início precisa estar no futuro" |
| `parseEventForm recusa lotação inválida` | "0", "2.5", "2,5", "abc", "-1", "" | "A lotação precisa ser um número inteiro maior ou igual a 1" |
| `parseEventForm recusa lotação acima do limite` | "100001" | "A lotação pode ser de no máximo 100.000" |
| `parseEventForm recusa preço inválido` | "0", "0,00", "-10", "abc", "10,555" | "O preço precisa ser maior que zero" |
| `parseEventForm recusa preço acima do limite` | "100000,01" | "O preço pode ser de no máximo R$ 100.000,00" |
| `parseEventForm recusa nome e local vazios ou longos` | "", "   ", 121 e 201 caracteres, byte NUL | as quatro mensagens de nome e local |
| `isId confere prefixo e formato` | `evt_` válido, `evt_x`, com NUL | true, false, false |
| `organizador cria evento em rascunho e vai para a gestão` | form válido | 303 `/organizador/eventos/evt_…?aviso=criado`; GET mostra "Evento criado como rascunho.", "Estado: Rascunho", "Salvar alterações", "Publicar" e os campos preenchidos (nome, data, local, `2`, `100,00`); banco com `draft`, 10000, 2 |
| `criar ignora status e dono enviados no corpo` | `status=published&organizer_id=<outro>` | evento `draft` do organizador da sessão |
| `criar com data de ontem é recusado sem gravar` | `inicio` de ontem | 422 e "A data de início precisa estar no futuro"; nenhum evento com o nome |
| `criar com lotação inválida é recusado sem gravar` | "0", "2.5", "abc" | 422 e a mensagem de lotação; nenhum evento |
| `criar com preço inválido é recusado sem gravar` | "0", "-10", "abc" | 422 e a mensagem de preço; nenhum evento |
| `criar mostra as mensagens dos demais campos` | nome, local e data vazios | 422 e as três mensagens; valores digitados mantidos |
| `preço aceita 150, 150,00 e 150.00` | três eventos | `price_cents` 15000 nos três; a gestão mostra "150,00" no campo |
| `meus eventos lista o evento com estado e link` | depois de criar | nome com link para a gestão, data formatada e "Rascunho" |
| `editar rascunho salva os novos valores` | todos os campos novos | 303 `?aviso=salvo`; "Alterações salvas."; banco atualizado; continua `draft` |
| `editar para data no passado é recusado sem mudar nada` | `inicio` de ontem | 422 e a mensagem; banco igual |
| `publicar muda o estado para Publicado` | POST publicar | 303 `?aviso=publicado`; "Estado: Publicado"; sem "Publicar"; link "Ver na vitrine" |
| `publicar de novo não muda nada` | segundo POST | 303 para a gestão; continua `published`; `updated_at` igual |
| `evento publicado continua editável` | preço "150,00" e lotação 3 | 303; banco com 15000 e 3; continua `published` |
| `gestão de evento cancelado não tem formulário` | `setEventStatus(cancelled)` | "Estado: Cancelado"; sem "Salvar alterações" e sem "Publicar"; "Meus eventos" mostra "Cancelado" |
| `editar e publicar evento cancelado são recusados` | POST editar e publicar | 409 e "Evento cancelado não pode ser editado"; banco igual |
| `rascunho não aparece na vitrine nem tem página pública` | visitante | `/` sem o nome; `/eventos/{id}` 404 "Evento não encontrado" |
| `evento publicado aparece na vitrine com os dados formatados` | depois de publicar | nome com link `/eventos/{id}`, data "dd/mm/aaaa hh:mm", local e "R$ 100,00" |
| `página pública mostra nome, data, local e preço` | evento publicado | 200 com os quatro dados |
| `vitrine ordena pela data de início` | dois eventos publicados | o de data mais próxima vem antes |
| `evento cancelado sai da vitrine e da página pública` | `setEventStatus(cancelled)` | `/` sem o nome; `/eventos/{id}` 404 |
| `evento publicado com data passada continua na vitrine` | `setEventStartsAt(ontem)` | aparece em `/` e `/eventos/{id}` responde 200 |
| `id inexistente ou mal formado na página pública responde 404` | `evt_aaaaaaaaaaaaaaaa`, `qualquer`, `%00` | 404 "Evento não encontrado" (nunca 500) |
| `outro organizador não vê o evento na lista` | B em `/organizador` | sem o nome do evento de A |
| `outro organizador recebe Evento não encontrado na gestão` | B em `/organizador/eventos/{idA}` | 404, "Evento não encontrado"; o corpo não contém nome, local, lotação nem preço de A |
| `outro organizador não edita nem publica evento alheio` | B POST editar e publicar | 404 "Evento não encontrado"; banco de A igual |
| `participante e visitante não veem a gestão de evento de A` | participante e visitante, em `GET` da gestão e `POST` de editar e publicar | participante: 403 "Acesso restrito a organizadores" sem o nome; visitante: 303 para `/entrar?next=…`; banco de A igual |
| `organizador A da seed chega a Meus eventos com os próprios eventos (XF-01)` | `seed(pool)`, login de `organizador.a@catraca.local`, evento criado pelo teste | 303 `/organizador`; a lista mostra o evento; o participante da seed recebe 403 na lista e na gestão; o visitante, 303 |

**Cross-feature:** `XF-01` (F01 → F02) é coberto aqui (último teste da tabela). Os critérios que
partem da F02 ficam nos contratos consumidores: `XF-03` e `XF-04` (F03), `XF-06` (F04), `XF-09` (F05),
`XF-11` (F06), `XF-15` (F07).
