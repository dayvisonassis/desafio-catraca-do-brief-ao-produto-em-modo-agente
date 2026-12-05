# Catraca

Venda de ingressos para eventos pequenos — shows em bar, workshops e meetups. Organizadores criam e
operam os próprios eventos; participantes compram na vitrine; parceiros vendem pela API.

Entrega do desafio "Catraca: do brief ao produto em modo agente" (brief e regras em
[REGRAS_DESAFIO.md](REGRAS_DESAFIO.md)), construída por agentes em modo SDD: PRD → spec, plano e
contrato por feature → implementação → avaliação independente, wave a wave.

## Como rodar

**Pré-requisitos:** Docker (com Docker Compose v2 ou superior), Git e Node.js LTS. Nada mais precisa
ser instalado no host: o produto e os gates rodam em containers, e os scripts de host usam só módulos
nativos do Node (nenhum `npm install` antes do `up`).

```bash
git clone https://github.com/dayvisonassis/desafio-catraca-do-brief-ao-produto-em-modo-agente.git
cd desafio-catraca-do-brief-ao-produto-em-modo-agente
npm run up
```

| Comando | O que faz |
|---|---|
| `npm run up` | Sobe tudo (Postgres, migrações, seed e app) a partir de um clone limpo, sem outro passo, e só termina com o produto respondendo |
| `npm run down` | Derruba tudo que o `up` iniciou: nenhuma porta do produto responde e nenhum container do projeto fica no `docker ps` (o volume do banco é mantido para a próxima subida) |
| `npm run gates` | Roda os gates — lint, typecheck, testes unitários e de integração, com os testes de concorrência da R07 — num projeto Docker isolado, que se desfaz ao terminar; não usa as portas do `up` e passa com a stack no ar ou parada |
| `npm run seed` | Roda a seed de novo (o `up` já a executa; é idempotente) |
| `npm run fluxo` | Com a stack no ar, executa os passos 2 a 16 do Fluxo do avaliador por HTTP e imprime PASS/FAIL por verificação (abaixo) |

`npm run gates -- <ids>` roda só alguns gates (ex.: `npm run gates -- lint typecheck`); os gates, o
perfil de testes e a política de dados estão no [GATES.md](GATES.md). Para usar outra porta no host:
`CATRACA_PORT=3100 npm run up`.

### Fluxo do avaliador automatizado (`npm run fluxo`)

[scripts/fluxo-avaliador.mjs](scripts/fluxo-avaliador.mjs) executa, contra a stack no ar, os passos 2
a 16 do [Fluxo do avaliador](REGRAS_DESAFIO.md#fluxo-do-avaliador) com os mesmos valores e prazos
(5 s, 10 s, 30 s e 45 s, os números do painel e as mensagens exatas). Usa as contas da seed e cria os
próprios dados: eventos com nome único e uma conta de participante nova. A interface é conferida pelo
HTML das páginas (vitrine, "Meus ingressos", página de gestão, painel e check-in) e a API, pelo JSON.
Leva cerca de 2 minutos — os passos 8 e 14 esperam 45 s pelos cartões lentos — e sai com código
diferente de zero se alguma verificação falhar.

- `npm run fluxo -- --rajadas 5` repete a rajada do passo 15 em 5 eventos novos (padrão: 2). O mesmo
  sem o npm: `node scripts/fluxo-avaliador.mjs --rajadas 5` (útil no PowerShell, que consome o `--`).
- As variáveis `WEB`, `API` e `KEY` mudam os endereços e a chave (padrões abaixo), por exemplo
  `WEB=http://localhost:3100 API=http://localhost:3100 npm run fluxo`.

## Endereços

| Variável | Valor | O que é |
|---|---|---|
| `$WEB` | `http://localhost:3000` | O produto: vitrine, contas, "Meus ingressos" e a área do organizador |
| `$API` | `http://localhost:3000` | A API de parceiros (rotas em `/api/partner/...`) |

Os dois são a mesma origem — só esquema, host e porta, sem `/api` e sem barra final:
`curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"`. A porta muda com `CATRACA_PORT`.

## Credenciais

Criadas pela seed; continuam valendo depois de `npm run down` e `npm run up` e de `npm run seed`.

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.local` | `catraca123` |
| Organizador B | `organizador.b@catraca.local` | `catraca123` |
| Participante | `participante@catraca.local` | `catraca123` |

**Chave de parceiro** (`$KEY`, cabeçalho `X-Api-Key`): `catraca-parceiro-local` — fixa e versionada
(chave de desenvolvimento).

Participantes novos se cadastram em `$WEB/cadastro`; organizadores não se cadastram pelo produto. O
modo padrão usa o gateway de pagamento simulado, sem nenhuma chave de pagamento: final do cartão
`0001` aprovado e `0002` recusado em 2 a 4 s, `0003` aprovado e `0004` recusado em 30 a 40 s, qualquer
outro final recusado em 2 a 4 s (dentro das faixas do brief).

## Mapa dos artefatos

| Artefato | Onde está |
|---|---|
| Brief e regras do desafio (fonte da verdade) | [REGRAS_DESAFIO.md](REGRAS_DESAFIO.md) |
| Porta de entrada dos agentes: comandos, regras, mapa e fluxo de trabalho | [AGENTS.md](AGENTS.md) (o [CLAUDE.md](CLAUDE.md) aponta para ele) |
| PRD: 7 features com Provides/Consumes, grafo de dependências, waves, critérios por feature e cross-feature, fora de escopo | [docs/PRD.md](docs/PRD.md) |
| Arquivo de estado: estado e relatório mais recente de cada feature | [docs/progress.json](docs/progress.json) |
| Roteiro de acompanhamento, fase a fase | [docs/ROTEIRO.md](docs/ROTEIRO.md) |
| Gates: comandos, perfil de testes e política de dados | [GATES.md](GATES.md) e [scripts/runGate.mjs](scripts/runGate.mjs) |
| Script do Fluxo do avaliador | [scripts/fluxo-avaliador.mjs](scripts/fluxo-avaliador.mjs) |
| Skills do fluxo SDD (cópias locais adaptadas) | [.claude/skills/](.claude/skills/) |

### Features

Cada pasta de feature tem `spec.md` (decisões técnicas), `plan.md` (etapas), `contract.md` (itens
verificáveis e a tabela PRD Traceability), os checklists das test-writers (`unit-test.md` e
`integration-test.md`) e, em `avaliacoes/`, os relatórios de avaliação: `<stamp>.md`, as evidências na
pasta `<stamp>/` e, quando a avaliação reprovou, o `<stamp>.json` para a correção.

| Feature | Wave | Pasta | Relatórios de avaliação (o último é o vigente) |
|---|---|---|---|
| F01 Fundação: plataforma, harness e contas | 1 | [docs/F01-fundacao-plataforma-harness-e-contas/](docs/F01-fundacao-plataforma-harness-e-contas/) | [2026-12-05T0144Z-5bc7dbc](docs/F01-fundacao-plataforma-harness-e-contas/avaliacoes/2026-12-05T0144Z-5bc7dbc.md) — CLEAN, 64 de 64 |
| F02 Eventos e vitrine | 2 | [docs/F02-eventos-e-vitrine/](docs/F02-eventos-e-vitrine/) | [2026-12-05T1754Z-ffa4dde](docs/F02-eventos-e-vitrine/avaliacoes/2026-12-05T1754Z-ffa4dde.md) — CLEAN, 47 de 47 |
| F03 Compra de ingressos e gateway simulado | 3 | [docs/F03-compra-de-ingressos-e-gateway-simulado/](docs/F03-compra-de-ingressos-e-gateway-simulado/) | [2026-12-05T1907Z-9f7a27b](docs/F03-compra-de-ingressos-e-gateway-simulado/avaliacoes/2026-12-05T1907Z-9f7a27b.md) — CLEAN, 51 de 51; [2026-12-05T1933Z-8100e05](docs/F03-compra-de-ingressos-e-gateway-simulado/avaliacoes/2026-12-05T1933Z-8100e05.md) — CLEAN, 51 de 51 (depois do ajuste de folga do gateway) |
| F04 API de parceiros | 4 (paralela) | [docs/F04-api-de-parceiros/](docs/F04-api-de-parceiros/) | [2026-12-05T2059Z-caa337d](docs/F04-api-de-parceiros/avaliacoes/2026-12-05T2059Z-caa337d.md) — FAIL, 48 de 49; [2026-12-05T2120Z-68c5323](docs/F04-api-de-parceiros/avaliacoes/2026-12-05T2120Z-68c5323.md) — CLEAN, 40 de 40 |
| F05 Check-in | 4 (paralela) | [docs/F05-check-in/](docs/F05-check-in/) | [2026-12-05T2056Z-e7e3c65](docs/F05-check-in/avaliacoes/2026-12-05T2056Z-e7e3c65.md) — CLEAN, 35 de 35 |
| F06 Painel do evento | 5 | [docs/F06-painel-do-evento/](docs/F06-painel-do-evento/) | [2026-12-05T2217Z-d21d46b](docs/F06-painel-do-evento/avaliacoes/2026-12-05T2217Z-d21d46b.md) — CLEAN, 34 de 34 |
| F07 Cancelamento de evento | 6 | [docs/F07-cancelamento-de-evento/](docs/F07-cancelamento-de-evento/) | [2026-12-05T2317Z-ceb82e9](docs/F07-cancelamento-de-evento/avaliacoes/2026-12-05T2317Z-ceb82e9.md) — CLEAN, 44 de 44 |

### Wave paralela (wave 4: F04 e F05)

F04 e F05 foram implementadas ao mesmo tempo, cada uma na sua worktree e na sua branch
(`feat/F04-api-de-parceiros` e `feat/F05-check-in`, criadas da mesma `main`), avaliadas na própria
branch e integradas por PR com merge commit:

- [PR #2 — F04 API de parceiros](https://github.com/dayvisonassis/desafio-catraca-do-brief-ao-produto-em-modo-agente/pull/2)
- [PR #1 — F05 Check-in](https://github.com/dayvisonassis/desafio-catraca-do-brief-ao-produto-em-modo-agente/pull/1)

O primeiro commit de cada PR é anterior ao último commit do outro (2026-12-05, UTC): o #1 começa em
`4011ecd` (20:40:02) e o #2 termina em `3146336` (21:31:16); o #2 começa em `21d561b` (20:41:28) e o #1
termina em `33af803` (21:32:13).

## Decisões

### A stack e por quê

- **Node.js 24 + TypeScript, sem build.** O Node 24 executa TypeScript direto (type stripping) e o
  `tsc --noEmit` só confere os tipos. Um único runtime — o mesmo que a máquina do avaliador já tem —
  para o app, os testes e os scripts de harness; estes últimos, em JavaScript com módulos nativos,
  rodam num clone limpo sem `npm install`. Sem etapa de build, o código dos testes é o mesmo que roda
  no container.
- **Fastify 5.** Um app serve a interface e a API, com controle total de status e corpo das respostas
  (o contrato da API é fixo) e hooks por escopo: a chave de parceiro é conferida no `onRequest`,
  antes de o corpo ser lido, o que garante a ordem 401 → 422 → 404 → 409.
- **PostgreSQL 16.** Travas de linha (`SELECT … FOR UPDATE`) e `UPDATE` condicional dão as garantias
  da R07 e da R11 no próprio banco. SQL escrito à mão (driver `pg`), sem ORM, para as travas ficarem
  explícitas.
- **HTML renderizado no servidor**, com formulários comuns e sem JavaScript no navegador. Nenhum
  critério avalia design; assim não há build de front-end, e cada tela é verificável por HTTP — os
  testes de integração e o `npm run fluxo` leem o próprio HTML.
- **Tudo em containers:** o `up` sobe Postgres e app com `docker compose`; os gates rodam num projeto
  compose isolado, com Postgres próprio sem porta no host, e o derrubam ao terminar.

### Como a R07 foi garantida sob concorrência

Vitrine e API usam o mesmo serviço de compra (`purchaseTicket`, em
[src/tickets/purchase.ts](src/tickets/purchase.ts)). Numa transação, ele trava a linha do evento com
`SELECT … FOR UPDATE`, confere que o evento está publicado, conta as vagas ocupadas (pendentes +
confirmados) e só então grava o ingresso `pending` e o pagamento: contagem e insert na mesma
transação, sob a trava. Compras simultâneas do mesmo evento passam pela trava uma de cada vez, e cada
uma conta o que as anteriores gravaram, então as vagas ocupadas nunca passam da lotação. A mesma trava
é tomada pela edição de lotação, pelo cancelamento e pela resposta do gateway. As compras excedentes
esperam a vez no pool de conexões (20) em vez de falhar: toda resposta da rajada é `202` ou `409`.

### Como a R07 foi provada

- **Nos gates** (`npm run gates`, gate `test-integration`), por HTTP contra o app real e o mesmo
  Postgres 16 do `up`, repetido em eventos novos:
  - [test/integration/purchaseConcurrency.test.ts](test/integration/purchaseConcurrency.test.ts), pela
    vitrine: 5 rodadas, cada uma num evento novo de lotação 5, com 30 compras simultâneas → exatamente
    5 aceitas e 25 respondidas com "Ingressos esgotados", e 5 ingressos no banco;
  - [test/integration/partnerConcurrency.test.ts](test/integration/partnerConcurrency.test.ts), pela
    API de parceiros: 5 rodadas → exatamente 5 × `202` `pending` e 25 × `409` `sold_out`.
- **Os testes reprovam sem a trava:** com o `FOR UPDATE` removido temporariamente, todas as rodadas
  ficaram vermelhas (19 ou 20 compras aceitas pela vitrine; de 8 a 20 pela API), como registram os
  checklists de integração da
  [F03](docs/F03-compra-de-ingressos-e-gateway-simulado/integration-test.md) e da
  [F04](docs/F04-api-de-parceiros/integration-test.md).
- **Na stack do `up`:** as avaliações da F03 e da F04 rodaram a rajada do passo 15
  (`seq 30 | xargs -P 30 curl …`) em três eventos novos cada, pela vitrine e pela API, com 5 aceitas e
  25 recusadas em todas; e o `npm run fluxo` repete a rajada em quantos eventos novos se quiser
  (`--rajadas N`), conferindo 5 × `202`, 25 × `409` e o painel com Confirmados 5 e Vagas disponíveis 0
  em até 10 s.

### Como a resposta assíncrona do gateway foi implementada

- A compra responde na hora (`202` / pendente) e grava, com o ingresso, um **pagamento persistido**
  (tabela `payments`) com o resultado e o prazo (`due_at`) decididos pelo final do cartão: 2 a 4 s
  para os finais rápidos (dentro dos 2 a 5 s do brief, com folga para o "confirmado em até 5 s") e
  30 a 40 s para `0003` e `0004`.
- Um **worker no processo do app** ([src/tickets/worker.ts](src/tickets/worker.ts)) varre a cada
  100 ms os pagamentos vencidos (`due_at <= now()` e ainda não processados) e aplica cada um na sua
  transação. Cada pagamento segue o seu prazo, em paralelo com os outros: um cartão lento nunca
  atrasa outro.
- A transição acontece **só a partir de `pending`**, sob a trava do evento (`FOR UPDATE` na linha do
  evento e `UPDATE tickets … WHERE status = 'pending'`); se o evento foi cancelado, o pagamento é
  marcado como processado sem mudar o ingresso. Uma resposta tardia nunca ressuscita ingresso
  cancelado ou estornado (R11).
- **Sobrevive a `down`/`up`:** o estado está no banco, cujo volume o `down` mantém, e a primeira
  varredura depois da subida resolve o que venceu enquanto o app estava parado. Nenhum ingresso fica
  pendente para sempre ocupando vaga.
- **Atrasos encurtados só nos testes:** `CATRACA_GATEWAY_DELAY_FACTOR` (multiplicador maior que 0 e
  até 1) é definida apenas no comando do gate `test-integration` (`0.05`, em
  [scripts/check.mjs](scripts/check.mjs)). O `up` nunca a define — nem no compose, nem em arquivo
  versionado —, então o modo padrão segue os tempos do brief.

### Como a avaliação foi isolada do implementador

- **Quem implementou não avalia.** Cada avaliação rodou num subagente novo, de contexto vazio, com a
  skill `evaluator` e um pedido neutro e curto — só a feature, o caminho e a branch (modelo na seção
  7.5 do [AGENTS.md](AGENTS.md)). O avaliador sobe a stack, cria os próprios dados, roda os gates e
  verifica cada item do contrato, sem alterar código, testes, specs nem contratos.
- **Um relatório novo e imutável por avaliação**, em `docs/<pasta da feature>/avaliacoes/<stamp>.md`,
  com data, commit avaliado, ferramenta, modelo, o contexto em que rodou e o veredito de cada item com
  evidência. Cada relatório entra num único commit e nunca é alterado:
  `git log --format="%h %ad" --date=iso -- <relatório>` mostra um commit só.
- **Correção em outro contexto.** Uma reprovação gera o `<stamp>.json`; a correção roda num contexto
  que não avaliou a feature, pela skill indicada para o tipo de falha, e é seguida de uma nova
  avaliação por outro subagente novo. Foi o caso da F04: FAIL em `2026-12-05T2059Z-caa337d` (um teste
  que não conferia o `Content-Type` dos `404`), correção pela `integration-test-writer` com o
  validador (`90b6774`) e CLEAN em `2026-12-05T2120Z-68c5323`.
- O estado de cada feature e o caminho do relatório mais recente ficam no
  [docs/progress.json](docs/progress.json): as sete features estão `CLEAN` / "concluída".

## Regras de entrega

- Um projeto por repositório: este repositório público contém só a Catraca, com tudo na branch `main`.
- Os PRs da wave paralela ([#1](https://github.com/dayvisonassis/desafio-catraca-do-brief-ao-produto-em-modo-agente/pull/1)
  e [#2](https://github.com/dayvisonassis/desafio-catraca-do-brief-ao-produto-em-modo-agente/pull/2))
  continuam visíveis no GitHub, com a lista de commits de cada um; as branches podem ser apagadas
  depois do merge.
