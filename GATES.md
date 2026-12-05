# GATES.md — gates de qualidade da Catraca

Gates determinísticos (passa/falha) que protegem o projeto. Construídos pelo `gate-builder` na F01,
modo **greenfield**: regras estritas desde o início, sem baseline. Os contratos das features
declaram estes gates pelo `id`.

## Como rodar

| Comando | O que faz |
|---|---|
| `npm run gates` | Todos os gates, na ordem abaixo; para na primeira falha; sai com 0 só se todos passarem |
| `npm run gates -- <ids…>` | Só os gates pedidos, na ordem canônica (ex.: `npm run gates -- lint typecheck`) |
| `npm run gates -- <id> <arquivo.test.ts…>` | Restringe a suíte aos arquivos (ex.: `npm run gates -- test-integration test/integration/auth.test.ts`) |
| `npm run gate:<id>` | Atalho para um gate (`gate:lint`, `gate:typecheck`, `gate:test-unit`, `gate:test-integration`) |

Pré-requisitos no host: Docker com Compose v2+ e Node.js ≥ 20 (só para o script de entrada, que usa
módulos nativos). Nada é instalado no host.

**Onde roda.** `scripts/runGate.mjs` (host) sobe um projeto compose exclusivo da execução,
`<pasta>-gates-<pid>`, a partir de `docker-compose.gates.yml`:
- `db-test`: Postgres 16 em `tmpfs`, sem porta no host, descartado no fim;
- `gates`: a mesma imagem do app (tag `<pasta>-gates:local`), que roda `scripts/check.mjs`.

Ao terminar — com sucesso, falha ou Ctrl+C — o projeto é derrubado com `down -v`. Os gates **não
usam as portas do `npm run up`**, passam com a stack no ar ou parada e **não alteram arquivos
versionados** (o código é copiado para a imagem; `npm ci` roda dentro dela). Se uma execução for
morta à força, `npm run down` remove os projetos de gates que tenham sobrado.

## Gates

| Ordem | `id` | Comando (no container) | O que reprova |
|---|---|---|---|
| 1 | `lint` | `eslint . --max-warnings=0` | Qualquer erro ou warning do ESLint 10 + typescript-eslint `recommended` em `src/`, `test/` e `scripts/` (`docs/` e `.claude/` ficam fora) |
| 2 | `typecheck` | `tsc --noEmit` | Erro de tipo em `src/` e `test/` (`strict`, `erasableSyntaxOnly`, imports com extensão `.ts`) |
| 3 | `test-unit` | `node --test --test-reporter=spec <test/unit/**/*.test.ts>` | Teste unitário falhando, **ou suíte sem nenhum teste** |
| 4 | `test-integration` | `CATRACA_GATEWAY_DELAY_FACTOR=0.05 node --test --test-reporter=spec --test-concurrency=1 <test/integration/**/*.test.ts>` | Teste de integração falhando (o de concorrência da R07 incluído), ou suíte vazia |

**Variável de atraso do gateway (F03).** `CATRACA_GATEWAY_DELAY_FACTOR` multiplica os atrasos do
gateway de pagamento simulado e o intervalo de varredura do worker de pagamentos (mínimo de 20 ms).
- Sem ela (ou vazia), o fator é 1: os tempos do brief (`0001`/`0002`/outro final em 2 a 4 s;
  `0003`/`0004` em 30 a 40 s; varredura a cada 100 ms).
- **Só o comando do gate `test-integration` a define**, com `0.05` (rápido 100 a 200 ms, lento 1,5 a
  2 s, varredura 20 ms), em `scripts/check.mjs`; os outros gates rodam com ela removida do ambiente,
  e um valor do host não entra no container dos gates.
- O `npm run up`, o `docker-compose.yml` e nenhum arquivo versionado da stack a definem: a stack do
  `up` roda sempre com os tempos do brief.
- Valor fora de `(0, 1]` ou que não é decimal simples faz o app falhar ao subir, com uma mensagem que
  nomeia a variável.

Não há gate `build` (o Node 24 executa o TypeScript direto, sem etapa de build; a imagem é
construída a cada execução dos gates), nem `arch`, `deadcode`, `design-system`, `visual-contract`
ou `e2e` — decisões da spec da F01 e do `AGENTS.md`.

**Padrões que os gates aceitam** (leia antes de escrever código no escopo deles):
- só sintaxe TypeScript "apagável": nada de `enum`, `namespace` com valor, parameter properties
  (`constructor(private x)`), `import x = require()`; imports relativos com extensão `.ts`;
- sem variável ou import sem uso (`_` no início libera argumento não usado);
- sem `any` explícito (`@typescript-eslint/no-explicit-any`); sem atribuição que nunca é lida
  (`no-useless-assignment`).

## Exceções aprovadas

Toda exceção a um gate (allowlist, baseline, desativação inline) é decisão humana. As aprovadas:

| Gate | Onde | Exceção | Por quê | Aprovação |
|---|---|---|---|---|
| `lint` | `src/auth/validation.ts` (`CONTROL_CHARS`) | `eslint-disable-next-line no-control-regex` | A regra pega caracteres de controle postos por engano numa regex; aqui a regex existe justamente para detectá-los e recusar o byte NUL e outros controles no nome e no e-mail (sem ela, o Postgres respondia 500) | Usuário, 2026-12-05, depois da avaliação da F01 |
| `lint` | `src/lib/redirect.ts` (`CONTROL_CHARS`) | `eslint-disable-next-line no-control-regex` | Mesma razão: recusar `next` com caracteres de controle, que o navegador descarta (`/\t/evil.com` viraria `//evil.com`, um redirecionamento aberto) | Usuário, 2026-12-05, depois da avaliação da F01 |

Uma exceção nova entra nesta tabela só depois de aprovada; até lá, a feature que a introduziu não
fica CLEAN.

## Perfil de testes

### Suítes

| Suíte | Tipo | Fontes que cobre | Onde ficam e como se chamam | Gate |
|---|---|---|---|---|
| `unit` | unit | Módulos puros de `src/` que não precisam de banco nem de rede: `src/lib/**`, `src/auth/passwords.ts`, `src/auth/validation.ts`, `src/events/validation.ts`, funções puras de `src/partner/**`, as regras da F03 (`src/tickets/codes.ts`, `src/tickets/card.ts`, `src/tickets/gateway.ts`, `availableSeats` de `src/tickets/seats.ts`, `readGatewayDelayFactor` e `loadConfig` de `src/config.ts`) e, nas features seguintes, as regras de domínio sem I/O | `test/unit/**/<nome>.test.ts` | `test-unit` |
| `integration` | integration | Rotas HTTP (`src/**/routes.ts`), repositórios e serviços que usam o banco (inclusive o serviço de compra `src/tickets/purchase.ts` e o worker de pagamentos `src/tickets/worker.ts`, que sobe com o app), migrações e seed (`src/db/**`) | `test/integration/**/<nome>.test.ts` | `test-integration` |

Um mesmo arquivo pode ter teste nas duas suítes (ex.: `src/auth/sessions.ts` tem lógica pura e
acesso a banco); o tipo de teste necessário decide.

### Runner, linguagem e comandos

- Runner: `node:test` do Node 24, com o reporter `spec`. Asserções com `node:assert/strict`.
- Linguagem: TypeScript, executado direto (type stripping). Forma de import:
  `import { test, before, after } from 'node:test'; import assert from 'node:assert/strict';` e
  imports relativos com `.ts` (`import { newId } from '../../src/lib/ids.ts';`).
- Um arquivo: `npm run gates -- test-unit test/unit/ids.test.ts` (ou `test-integration` e um arquivo
  de `test/integration/`). Suíte inteira: `npm run gates -- test-unit` / `npm run gates -- test-integration`.
- Ambiente da suíte `unit`: nenhum (sem `DATABASE_URL`, sem rede, sem relógio real quando o
  comportamento depende de tempo — receba o relógio como argumento).
- Ambiente da suíte `integration`: `DATABASE_URL` apontando para o `db-test` do projeto de gates
  (definida pelo compose dos gates) e `CATRACA_GATEWAY_DELAY_FACTOR=0.05` (definida pelo comando do
  gate, em `scripts/check.mjs`). Os arquivos rodam um por vez (`--test-concurrency=1`); cada
  arquivo é um processo. O app de `startTestApp()` sobe com o worker de pagamentos ligado (opção
  `paymentWorker` do `buildApp`, padrão `true`), que lê o fator da variável.

### Regras de teste do próprio projeto

O projeto ainda não tem um documento de regras de teste próprio. As convenções abaixo são do
harness e estão marcadas **provisórias** para o time confirmar.

### Harness da suíte de integração (`test/support/`)

| Helper | Para quê |
|---|---|
| `db.ts` — `getTestPool()`, `closeTestPool()` | Pool do banco de teste, migrado uma vez por processo |
| `app.ts` — `startTestApp()` | Sobe o app real (`buildApp`) em `127.0.0.1` numa porta aleatória e devolve `{ baseUrl, pool, app, close }`; chame `close()` no `after()` do arquivo |
| `http.ts` — `request(baseUrl, path, options)`, `sessionCookieFrom(response)` | Requisições HTTP reais com formulário, JSON ou corpo cru, cookie, e **sem seguir redirecionamentos** (`status` e `location` ficam visíveis) |
| `auth.ts` — `createUser(db, { role })`, `loginCookie(baseUrl, email, senha)`, `uniqueEmail()` | Contas próprias do teste (organizador só se cria assim, direto no banco) e login pelo formulário `/entrar`, devolvendo o cabeçalho `Cookie` |
| `partner.ts` — `partnerRequest(baseUrl, path, { key, json, body, headers, cookie })`, `createPublishedEvent(baseUrl, organizerCookie, { capacity, price, startsAt, publish })`, `PARTNER_KEY` (F04) | Requisições à API de parceiros com `X-Api-Key` (a chave da seed por padrão; `key: null` não envia o cabeçalho; o arquivo roda `seed(pool)` antes) e eventos criados (e publicados, por padrão) pelos formulários do organizador |
| `dashboard.ts` — `readDashboard(html)` (F06) | Lê a seção "Painel" (`id="painel"`) de uma página de gestão: os pares `{ label, metric, value }` dos `<dt>`/`<dd data-metric>`, na ordem da página; `[]` quando a página não tem o painel (ex.: a 404 de evento alheio). As asserções comparam com os rótulos e valores literais do brief |

Teste-semente do harness: `test/integration/harness.test.ts` (infraestrutura, não feature).

### Política de dados (provisória)

- O banco dos gates é **descartável**: nasce vazio a cada `npm run gates` (`tmpfs`) e é apagado no
  fim. Não há limpeza manual por teste.
- Cada teste cria os **próprios dados** com os helpers (contas com `uniqueEmail()`, no domínio
  `@test.local`) e pelas rotas do produto. Os arquivos de uma execução compartilham o banco:
  nunca conte linhas de uma tabela inteira — filtre pelos ids ou e-mails que o próprio teste criou.
- As contas da seed (`@catraca.local`) e a chave de parceiro só aparecem quando o próprio teste
  roda `seed(pool)`; nenhum teste as altera nem depende de estado mutável delas.
- Testes que dependem de tempo (gateway, F03) contam com os atrasos encurtados por
  `CATRACA_GATEWAY_DELAY_FACTOR=0.05` (ver "Gates") e esperam o worker por consulta repetida com
  limite de tempo, nunca por pausa fixa; o modo padrão (sem a variável) continua com os tempos do
  brief.
- A suíte `integration` inclui, a partir da F03, o **teste de concorrência da R07**
  (`test/integration/purchaseConcurrency.test.ts`): 30 compras simultâneas por HTTP num evento de
  lotação 5 → exatamente 5 aceitas e 25 recusadas por falta de vaga, repetido em vários eventos
  novos, contra o mesmo motor de banco (Postgres 16) e a mesma configuração de transação do `up`.
  Ele roda em todo `npm run gates` (gate `test-integration`). A partir da F04, a mesma prova também
  passa pela API de parceiros (`test/integration/partnerConcurrency.test.ts`): 30
  `POST /api/partner/events/{id}/purchases` simultâneos com `X-Api-Key` num evento novo de lotação 5 →
  exatamente 5 `202` e 25 `409` `sold_out`, sem `5xx` nem `429`, em 5 eventos novos.

### Contador de consultas

O projeto não tem verificação de crescimento de consultas (N+1).

## O que estes gates NÃO checam

- **O harness em si**: `npm run up` num clone limpo, `npm run down` sem portas nem containers,
  nova subida, seed idempotente na stack real. Quem verifica é o avaliador, por comando.
- **Comportamento num navegador real**: não há suíte e2e. Os testes de integração conferem status,
  redirecionamentos e os textos do HTML por HTTP, mas nada aqui clica, preenche formulário num
  navegador nem executa JavaScript de página. Cada controle de cada tela precisa ser exercitado à
  mão (`playwright-cli`) pelo implementador e pelo avaliador.
- **Os tempos do gateway no modo padrão**: o gate `test-integration` encurta os atrasos (fator
  0,05); as faixas de atraso têm teste unitário (`test/unit/gateway.test.ts`), mas os prazos reais
  (5 s, 30–40 s, 45 s), contando a varredura do worker, só se confirmam na stack do `up`.
- **Concorrência na stack do `up`**: o teste da R07 roda no banco dos gates, com o mesmo motor e a
  mesma configuração; a rajada do Fluxo do avaliador (passo 15) ainda precisa rodar na stack real.
- **Qualidade visual**: fora do escopo do produto.
