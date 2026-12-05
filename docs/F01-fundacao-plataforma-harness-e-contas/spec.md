# Spec — F01. Fundação: plataforma, harness e contas

## 1. Technical Overview

**What.** A base de todo o produto: o projeto Node 24 + TypeScript, os containers (Postgres e o
app), os quatro comandos do harness (`npm run up`, `down`, `gates`, `seed`), o banco com migrações,
a seed idempotente (organizador A, organizador B, participante e chave de parceiro), as contas
(cadastro de participante, login único, logout, papéis), a guarda da área de organizador, a
verificação da chave de parceiro (usada pela F04) e os gates, criados pelo `gate-builder` dentro
desta feature.

**Why.** Todas as outras features dependem de um ambiente que sobe com um comando a partir de um
clone limpo, de sessões com papel e de gates que rodam iguais em qualquer máquina com Node LTS e
Docker. É também nesta feature que se fixam as convenções técnicas que as próximas specs vão
encontrar no código (estrutura de pastas, acesso ao banco, HTML no servidor, testes).

**Scope.**

*Included:*
- Harness: `package.json` com os scripts, `Dockerfile`, `docker-compose.yml` (db + app),
  `docker-compose.gates.yml` (projeto isolado dos gates), scripts de host em `scripts/`.
- Banco: pool, runner de migrações SQL, migração inicial (`users`, `sessions`, `partner_keys`).
- Seed idempotente: 3 contas fixas e a chave de parceiro, executada na subida do app e por
  `npm run seed`.
- Contas: `/cadastro`, `/entrar`, `/sair`, sessão por cookie HTTP-only, senha com scrypt.
- Acesso: guarda de `/organizador*` (visitante → login; participante → "Acesso restrito a
  organizadores"), exigência de login em `/meus-ingressos`.
- Páginas-base com o cabeçalho por papel: vitrine (`/`), "Meus eventos" (`/organizador`) e "Meus
  ingressos" (`/meus-ingressos`) com conteúdo provisório que F02 e F03 substituem.
- `requirePartnerKey`: verificação do cabeçalho `X-Api-Key` contra a chave da seed, com resposta
  `401` `{"error":"unauthorized"}` (montada nas rotas pela F04).
- Gates (`lint`, `typecheck`, `test-unit`, `test-integration`), `GATES.md`, README inicial,
  `.gitattributes`, atualização do `AGENTS.md` (comandos implementados, credenciais).

*Excluded (outras features):* eventos e vitrine reais (F02), compra, gateway e "Meus ingressos" com
dados (F03), rotas da API de parceiros (F04), check-in (F05), painel (F06), cancelamento (F07).

**Input contracts (Consumes):** nenhum.

**Output contracts (Provides):**
- Sessão com identidade e papel: `request.user = { id, name, email, role } | null`, resolvida em
  toda requisição (F02, F03).
- Guardas `requireUser`, `requireOrganizer`, `requireParticipant` e o hook de prefixo de
  `/organizador` (F02).
- Contas da seed com credenciais fixas (F02).
- `requirePartnerKey` e `verifyPartnerKey` (F04).

## 2. Architecture Impact

Um único app Fastify serve a interface (HTML renderizado no servidor, formulários) e, a partir da
F04, a API de parceiros, na mesma origem: `$WEB` = `$API` = `http://localhost:3000` (a porta muda
com `CATRACA_PORT`). O Postgres não expõe porta no host. Os gates sobem um projeto compose próprio,
com outro Postgres, e o derrubam ao terminar.

```mermaid
graph TD
    U["Navegador"] -->|"HTML + formulários"| APP["app (Fastify, node:24)"]
    P["Parceiro (curl)"] -->|"X-Api-Key (F04)"| APP
    APP --> AUTH["src/auth (sessões, senhas, guardas)"]
    APP --> WEB["src/web (layout e páginas)"]
    APP --> PK["src/partner/apiKey.ts"]
    AUTH --> DB[("db: Postgres 16")]
    PK --> DB
    BOOT["src/server.ts"] -->|"migra e semeia na subida"| DB
    HOST["npm run up / down / seed"] -->|"docker compose"| APP
    GATES["npm run gates"] -->|"docker compose -p &lt;dir&gt;-gates"| GC["gates (node:24) + db-test"]
```

**Componentes afetados:** todos novos (projeto vazio). Caminhos completos na seção 4.

## 3. Technical Decisions

| Decision | Chosen Approach | Alternative Considered | Trade-off |
|---|---|---|---|
| Runtime e linguagem | Node 24 em container, TypeScript executado direto pelo type stripping nativo (sem etapa de build); `tsc --noEmit` só para typecheck | `tsx` ou build com `tsc` para `dist/` | Só sintaxe "apagável" (sem `enum`, sem parameter properties, imports com extensão `.ts`); em troca, nenhum passo de build e o mesmo código roda no app e nos testes |
| Framework HTTP | Fastify 5, um app para interface e API | Express; Next.js | Menos "baterias" que o Next; em troca, controle total de status e de corpo das respostas (contrato fixo da API) e servidor leve |
| Interface | HTML renderizado no servidor com um tag `html` que escapa interpolações; formulários sem JavaScript obrigatório | Motor de templates (EJS, Eta); SPA | Sem componentes reutilizáveis de framework; em troca, views tipadas pelo `tsc` e textos conferíveis por HTTP nos testes |
| Banco e acesso | PostgreSQL 16, driver `pg`, SQL escrito à mão em módulos de repositório; migrações `.sql` com runner próprio | ORM (Prisma, Drizzle) | Tipagem manual das linhas; em troca, travas (`FOR UPDATE`, `UPDATE` condicional) explícitas para R07 e R11 |
| Sessão | Token aleatório no cookie `catraca_session` (HttpOnly, SameSite=Lax), hash SHA-256 do token na tabela `sessions`, 7 dias | JWT; cookie assinado sem estado | Uma consulta por requisição; em troca, logout que invalida de verdade e sessões que sobrevivem a reinício |
| Senhas | `scrypt` do `node:crypto` (N=16384, r=8, p=1, 64 bytes, sal de 16 bytes) | bcrypt, argon2 | Sem dependência nativa nem compilação no Alpine |
| Gates | Rodam dentro do Docker num projeto compose isolado (`<pasta>-gates`), com Postgres próprio sem porta no host, e `down -v` no fim, mesmo em falha | Rodar no host | Mais lento na primeira execução (build da imagem); em troca, resultado igual em Windows, WSL, Linux e macOS, sem usar portas do `up` nem deixar containers |
| Testes de interface | Sem suíte e2e; integração por HTTP contra o app real e um Postgres real, conferindo status, redirecionamentos e textos do HTML | Playwright nos gates | Não exercita JavaScript de navegador (o produto não depende dele); o avaliador usa o `playwright-cli` para evidência visual |
| Seed | Executada pelo app na subida (depois das migrações) e por `npm run seed`; `INSERT … ON CONFLICT DO NOTHING` | Seed só manual | O `up` não precisa de passo extra; rodar de novo não duplica nem altera senhas ou chave |

### Assumptions

- `$WEB` e `$API` são a mesma origem, `http://localhost:3000`; `CATRACA_PORT` muda a porta do host.
- Credenciais do Postgres são valores de desenvolvimento versionados no compose (`catraca`/`catraca`),
  sem porta no host. Não são segredo.
- `npm run down` remove containers e rede, mas mantém o volume `pgdata`: os dados sobrevivem a
  `down`/`up`, e a seed garante as contas.
- Logout por `POST /sair` (formulário no cabeçalho), nunca por GET.
- Proteção contra CSRF pelo `SameSite=Lax` do cookie de sessão; sem token de formulário (escopo local).
- Sem rate limit em nenhuma rota (a rajada da R07 e a API não podem receber `429`).
- `/meus-ingressos` exige login de qualquer papel; para organizador, a lista fica vazia.
- O parâmetro `next` do login só aceita caminho relativo que começa com `/` e não com `//`.
- Nomes das contas da seed: "Organizador A", "Organizador B" e "Participante".
- O host precisa de Node ≥ 20 só para os scripts `.mjs` do harness, que usam apenas módulos nativos.

## 4. Component Overview

**Harness e configuração (raiz):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `package.json` | New | Manifesto e scripts | `"type": "module"`; scripts de host `up`, `down`, `gates`, `seed` (chamam `scripts/*.mjs`); scripts de container `start`, `check`, `lint`, `typecheck`, `test:unit`, `test:integration`; dependências |
| `package-lock.json` | New | Lockfile | `npm ci` reprodutível no container |
| `tsconfig.json` | New | Typecheck | `strict`, `module: nodenext`, `noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax` |
| `eslint.config.js` | New | Lint | ESLint 9 + typescript-eslint `recommended`; escopo `src/`, `test/`, `scripts/`; ignora `docs/`, `.claude/`, `node_modules/` |
| `Dockerfile` | New | Imagem única do app e dos gates | `node:24-alpine`, `npm ci` em camada própria, código copiado depois; `CMD ["node","src/server.ts"]` |
| `docker-compose.yml` | New | Stack do produto | Serviços `db` (postgres:16-alpine, volume `pgdata`, healthcheck `pg_isready`, sem porta no host) e `app` (porta `${CATRACA_PORT:-3000}:3000`, healthcheck em `/healthz`); sem `name:` nem `container_name` |
| `docker-compose.gates.yml` | New | Projeto isolado dos gates | Serviços `db-test` (postgres em `tmpfs`, sem porta) e `gates` (mesma imagem, roda `scripts/check.mjs`) |
| `.dockerignore` | New | Contexto de build enxuto | Exclui `node_modules`, `.git`, `docs`, `.claude` |
| `.gitignore` | New | Arquivos gerados | `node_modules/`, `.tmp/`, `*.log`, `.env` |
| `.gitattributes` | New | Fim de linha | `* text=auto eol=lf`, `*.png binary` |
| `scripts/lib/compose.mjs` | New | Utilitários de host | Nome do projeto a partir da pasta, execução de `docker compose` com saída herdada e código de saída propagado, checagem de Docker disponível |
| `scripts/up.mjs` | New | `npm run up` | `docker compose up -d --build --wait --wait-timeout 180`; em falha mostra os logs do app e a dica de `CATRACA_PORT` se a porta estiver ocupada; em sucesso imprime `$WEB`, `$API`, credenciais e chave |
| `scripts/down.mjs` | New | `npm run down` | `docker compose down --remove-orphans`; também derruba um projeto de gates que tenha sobrado |
| `scripts/seed.mjs` | New | `npm run seed` | `docker compose exec -T app node src/db/seed.ts`; mensagem clara se a stack estiver parada |
| `scripts/runGate.mjs` | New (gate-builder) | `npm run gates` | Sobe o projeto `<pasta>-gates`, roda `scripts/check.mjs` com os ids pedidos, propaga o código de saída e faz `down -v --remove-orphans` no `finally` |
| `scripts/check.mjs` | New (gate-builder) | Ordem dos gates no container | `lint → typecheck → test-unit → test-integration`, para na primeira falha, aceita um subconjunto de ids |
| `GATES.md` | New (gate-builder) | Documentação dos gates | Ids, comandos, ordem, perfil de testes (suítes, runner, comandos, política de dados) |
| `README.md` | New | Documentação de uso | Pré-requisitos, comandos, `$WEB`/`$API`, credenciais e chave |
| `AGENTS.md` | Modified | Porta de entrada | Remove "ainda não implementados", preenche endereços e credenciais (seção 11) |

**Backend (`src/`):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `src/server.ts` | New | Entrada do processo | Lê a configuração, roda migrações e seed, sobe o servidor em `0.0.0.0:3000`, encerra o pool no `SIGTERM` |
| `src/app.ts` | New | Montagem do app | `buildApp({ pool })`: plugins (`@fastify/cookie`, `@fastify/formbody`), hook que resolve `request.user`, rotas, handlers de erro e de 404 (HTML fora de `/api`, JSON em `/api`) |
| `src/config.ts` | New | Configuração | `DATABASE_URL`, `PORT` (padrão 3000), `NODE_ENV`; falha cedo se faltar `DATABASE_URL` |
| `src/db/pool.ts` | New | Conexão | Fábrica de `pg.Pool` (máx. 20 conexões), `withTransaction(pool, fn)` |
| `src/db/migrate.ts` | New | Migrações | Aplica `src/db/migrations/*.sql` em ordem, cada uma em transação, sob `pg_advisory_lock`, registrando em `schema_migrations`; idempotente |
| `src/db/migrations/001_accounts.sql` | New | Esquema inicial | `users`, `sessions`, `partner_keys` (seção 6) |
| `src/db/seed.ts` | New | Seed | `seed(pool)` idempotente; também executável como CLI |
| `src/lib/ids.ts` | New | IDs | `newId(prefix)`: prefixo + `_` + 16 caracteres base32 minúsculos aleatórios (`usr_`, `ses_`, `pk_`; F02/F03 usam `evt_`, `tkt_`) |
| `src/lib/html.ts` | New | Views | Tag `html` que escapa interpolações, `raw()` para HTML confiável, `renderPage()` |
| `src/lib/redirect.ts` | New | Redirecionamento seguro | `safeNext(value)`: caminho relativo válido ou `/` |
| `src/auth/passwords.ts` | New | Senhas | `hashPassword`, `verifyPassword` (scrypt, comparação em tempo constante) |
| `src/auth/sessions.ts` | New | Sessões | `createSession(userId)`, `resolveSession(token)`, `destroySession(token)`; cookie `catraca_session` |
| `src/auth/users.ts` | New | Repositório de contas | `createParticipant`, `findByEmail` (e-mail normalizado em minúsculas) |
| `src/auth/validation.ts` | New | Validação | Esquemas zod de cadastro e login, com as mensagens da seção 5 |
| `src/auth/guards.ts` | New | Acesso | `requireUser`, `requireOrganizer`, `requireParticipant` (preHandlers) e o registro do hook de prefixo `/organizador` |
| `src/auth/routes.ts` | New | Rotas de conta | `GET/POST /cadastro`, `GET/POST /entrar`, `POST /sair` |
| `src/partner/apiKey.ts` | New | Chave de parceiro | `hashPartnerKey`, `verifyPartnerKey(pool, header)`, preHandler `requirePartnerKey` (401 JSON) |
| `src/web/layout.ts` | New | Layout | Página com `<title>`, cabeçalho por papel (seção 5) e `<main>` |
| `src/web/routes.ts` | New | Rotas de páginas-base | `GET /` (vitrine provisória), `GET /organizador` (provisória), `GET /meus-ingressos` (provisória), `GET /healthz` |
| `src/web/pages/errors.ts` | New | Páginas de erro | 403 ("Acesso restrito a organizadores"), 404 ("Página não encontrada"), 500 |

**Testes (`test/`):** arquivos e funções na seção 7.

**Database:**

| Migration File | Tables Affected | Operation | Notes |
|---|---|---|---|
| `src/db/migrations/001_accounts.sql` | `users`, `sessions`, `partner_keys` | CREATE | `schema_migrations` é criada pelo runner antes da primeira migração |

## 5. API Contracts

Todas as rotas desta feature são HTML (formulários `application/x-www-form-urlencoded`), exceto
`/healthz`. Fora de `/api`, erros respondem página HTML; dentro de `/api`, JSON. Rota inexistente:
HTML 404 "Página não encontrada"; em `/api/*`, `404` `{"error":"not_found"}`.

**Cabeçalho comum (todas as páginas HTML):**

| Sessão | Links |
|---|---|
| Visitante | "Vitrine" (`/`), "Entrar" (`/entrar`), "Criar conta" (`/cadastro`) |
| Participante | "Vitrine", "Meus ingressos" (`/meus-ingressos`), botão "Sair" (form `POST /sair`) |
| Organizador | "Vitrine", "Meus eventos" (`/organizador`), botão "Sair" |

### Endpoint: Health check
- **Method:** GET · **Path:** `/healthz` · **Authentication:** nenhuma

**Response (200):** `{ "status": "ok" }` quando o `SELECT 1` no banco responde.
**Response (503):** `{ "status": "unavailable" }` quando o banco não responde.

### Endpoint: Cadastro de participante
- **Method:** GET e POST · **Path:** `/cadastro` · **Authentication:** nenhuma

**Request (POST, form):**

| Field | Type | Required | Validation | Description |
|---|---|---|---|---|
| `nome` | string | Yes | 1 a 100 caracteres depois do `trim`, sem caracteres de controle | Nome exibido |
| `email` | string | Yes | e-mail válido, até 254 caracteres, sem caracteres de controle; guardado em minúsculas | Login |
| `senha` | string | Yes | mínimo 6 caracteres | Senha |
| `next` | string | No | `safeNext` | Para onde voltar depois |

**Request Example:** `nome=Ana+Souza&email=ana%40example.com&senha=segredo1`

**Response (303):** `Location: /` (ou o `next` seguro) e
`Set-Cookie: catraca_session=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`. A conta
criada tem papel `participant`; qualquer outro campo enviado (ex.: `role=organizer`) é ignorado.

**Errors (re-renderiza o formulário com os valores digitados, exceto a senha):**

| Code | HTTP Status | Description |
|---|---|---|
| campo `nome` vazio ou com caractere de controle | 422 | "Informe seu nome" |
| campo `nome` com mais de 100 caracteres | 422 | "O nome pode ter até 100 caracteres" |
| campo `email` inválido ou com caractere de controle | 422 | "Informe um e-mail válido" |
| campo `senha` | 422 | "A senha precisa ter pelo menos 6 caracteres" |
| e-mail repetido | 409 | "Este e-mail já está cadastrado" (comparação sem diferenciar maiúsculas) |

> Decisão registrada depois da avaliação da F01 (2026-12-05): a mensagem própria para nome com
> mais de 100 caracteres e a recusa de caracteres de controle (o byte NUL derrubava o cadastro)
> foram adaptações da implementação; o usuário aprovou registrá-las aqui como parte da spec.

### Endpoint: Login
- **Method:** GET e POST · **Path:** `/entrar` · **Authentication:** nenhuma

**Request (POST, form):** `email` (obrigatório), `senha` (obrigatório), `next` (opcional, `safeNext`).

**Response (303) e cookie de sessão:**
- organizador → `Location: /organizador`;
- participante → `Location: <next seguro>` ou `/`.

**Errors:**

| Code | HTTP Status | Description |
|---|---|---|
| e-mail inexistente ou senha errada | 401 | "E-mail ou senha inválidos" (mesma mensagem e mesmo status nos dois casos) |
| campo vazio | 401 | "E-mail ou senha inválidos" |

### Endpoint: Logout
- **Method:** POST · **Path:** `/sair` · **Authentication:** sessão (opcional)

**Response (303):** `Location: /`, sessão removida do banco e cookie expirado
(`Max-Age=0`). Sem sessão, responde igual.

### Endpoint: Área de organizador (guarda de prefixo)
- **Method:** qualquer · **Path:** `/organizador` e `/organizador/*` · **Authentication:** sessão de organizador

| Sessão | Response |
|---|---|
| Visitante | `303`, `Location: /entrar?next=<caminho pedido, codificado>` |
| Participante | `403`, página com "Acesso restrito a organizadores" e nenhum dado de evento |
| Organizador | segue para a rota; `GET /organizador` responde `200` com o título "Meus eventos" (lista provisória: "Você ainda não tem eventos.", substituída pela F02) |

### Endpoint: Páginas-base provisórias
- `GET /` → `200`, título "Vitrine" e "Nenhum evento à venda no momento." (F02 substitui).
- `GET /meus-ingressos` → visitante `303` para `/entrar?next=%2Fmeus-ingressos`; logado `200`,
  título "Meus ingressos" e "Você ainda não tem ingressos." (F03 substitui).

### Módulo: chave de parceiro (Provides para a F04)
- `requirePartnerKey` (preHandler Fastify): lê `X-Api-Key`; ausente, vazio ou cujo SHA-256 não está
  em `partner_keys` → `401` com corpo exato `{"error":"unauthorized"}` e
  `Content-Type: application/json`; válido → segue.
- `verifyPartnerKey(pool, header)`: compara o hash em tempo constante; não depende de sessão,
  cookie nem CSRF.

## 6. Data Model

**Table: `users`**

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | `text` | No | - | `usr_` + 16 caracteres |
| `name` | `varchar(100)` | No | - | Nome |
| `email` | `varchar(254)` | No | - | Sempre em minúsculas |
| `password_hash` | `text` | No | - | `scrypt$16384$8$1$<sal b64>$<hash b64>` |
| `role` | `varchar(20)` | No | - | `organizer` ou `participant` |
| `created_at` | `timestamptz` | No | `now()` | Criação |

**Table: `sessions`**

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | `text` | No | - | `ses_` + 16 caracteres |
| `token_hash` | `char(64)` | No | - | SHA-256 hex do token do cookie |
| `user_id` | `text` | No | - | Dono da sessão |
| `created_at` | `timestamptz` | No | `now()` | Criação |
| `expires_at` | `timestamptz` | No | - | Criação + 7 dias |

**Table: `partner_keys`**

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | `text` | No | - | `pk_` + 16 caracteres |
| `name` | `varchar(100)` | No | - | "Parceiro local" |
| `key_hash` | `char(64)` | No | - | SHA-256 hex da chave |
| `created_at` | `timestamptz` | No | `now()` | Criação |

**Indexes:**

| Index Name | Columns | Type | Purpose |
|---|---|---|---|
| `ux_users_email` | `email` | unique btree | Login e e-mail único |
| `ux_sessions_token_hash` | `token_hash` | unique btree | Resolver a sessão do cookie |
| `ix_sessions_user_id` | `user_id` | btree | Remoção por usuário |
| `ux_partner_keys_key_hash` | `key_hash` | unique btree | Verificação da chave e idempotência da seed |

**Constraints:**

| Constraint | Type | Definition | Purpose |
|---|---|---|---|
| `pk_users` | PRIMARY KEY | `id` | Identificador |
| `ck_users_role` | CHECK | `role IN ('organizer','participant')` | Papéis válidos |
| `ck_users_email_lower` | CHECK | `email = lower(email)` | Unicidade sem diferenciar maiúsculas |
| `pk_sessions` | PRIMARY KEY | `id` | Identificador |
| `fk_sessions_user` | FOREIGN KEY | `user_id REFERENCES users(id) ON DELETE CASCADE` | Integridade |
| `pk_partner_keys` | PRIMARY KEY | `id` | Identificador |

**Migration Example (`001_accounts.sql`):**

```sql
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(254) NOT NULL CHECK (email = lower(email)),
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('organizer', 'participant')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_users_email ON users (email);

CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    token_hash CHAR(64) NOT NULL,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX ux_sessions_token_hash ON sessions (token_hash);
CREATE INDEX ix_sessions_user_id ON sessions (user_id);

CREATE TABLE partner_keys (
    id TEXT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    key_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_partner_keys_key_hash ON partner_keys (key_hash);
```

**Seed (idempotente, `ON CONFLICT DO NOTHING` nos índices únicos):**

| Conta / registro | Valor |
|---|---|
| Organizador A | `organizador.a@catraca.local`, senha `catraca123`, papel `organizer` |
| Organizador B | `organizador.b@catraca.local`, senha `catraca123`, papel `organizer` |
| Participante | `participante@catraca.local`, senha `catraca123`, papel `participant` |
| Chave de parceiro | `catraca-parceiro-local` (guardada como SHA-256), nome "Parceiro local" |

## 7. Testing Strategy

Suítes (registradas no perfil de testes do `GATES.md`): **unit** em `test/unit/` (sem banco) e
**integration** em `test/integration/` (app real numa porta aleatória, Postgres real do projeto de
gates). Runner `node:test`, arquivos `*.test.ts`. Integração roda com `--test-concurrency=1`; cada
teste cria os próprios dados (e-mails únicos) e não depende de estado mutável da seed.

| Test File | Test Type | Target | Coverage Goal |
|---|---|---|---|
| `test/unit/passwords.test.ts` | Unit | `src/auth/passwords.ts` | todos os caminhos |
| `test/unit/ids.test.ts` | Unit | `src/lib/ids.ts` | formato e unicidade |
| `test/unit/html.test.ts` | Unit | `src/lib/html.ts` | escape e `raw` |
| `test/unit/redirect.test.ts` | Unit | `src/lib/redirect.ts` | cada forma de `next` |
| `test/unit/authValidation.test.ts` | Unit | `src/auth/validation.ts` | cada mensagem |
| `test/unit/apiKey.test.ts` | Unit | `src/partner/apiKey.ts` (hash) | hash e comparação |
| `test/integration/health.test.ts` | Integration | `GET /healthz` | 200 com banco |
| `test/integration/migrate.test.ts` | Integration | `src/db/migrate.ts` | idempotência |
| `test/integration/seed.test.ts` | Integration | `src/db/seed.ts` | contas, chave, idempotência |
| `test/integration/auth.test.ts` | Integration | `/cadastro`, `/entrar`, `/sair` | cada critério de AUTH-01 |
| `test/integration/access.test.ts` | Integration | guardas | cada critério de ACCESS-01 |
| `test/integration/partnerKey.test.ts` | Integration | `requirePartnerKey` numa rota de teste | 401 e passagem |
| `test/support/app.ts` | Suporte | — | sobe `buildApp` na porta 0 com o banco de teste |
| `test/support/db.ts` | Suporte | — | pool de teste, migração uma vez por processo |
| `test/support/http.ts` | Suporte | — | `fetch` com cookie, envio de formulário, sem seguir redirecionamento |

| Test Function | Description | Assertions |
|---|---|---|
| `hashPassword produz formato scrypt verificável` | hash e verificação | `verifyPassword(senha, hash)` true; formato `scrypt$…` |
| `verifyPassword recusa senha errada` | senha diferente | false |
| `newId usa o prefixo e 16 caracteres` | formato | regex `^usr_[a-z2-7]{16}$` |
| `newId não repete em 10 000 chamadas` | unicidade | conjunto com 10 000 itens |
| `html escapa interpolações` | `<script>` | sai como `&lt;script&gt;` |
| `safeNext aceita só caminho relativo` | `/eventos/x`, `//x`, `http://x`, vazio | `/eventos/x`, `/`, `/`, `/` |
| `cadastro recusa nome vazio, e-mail inválido e senha curta` | três casos | as três mensagens exatas |
| `hashPartnerKey é o SHA-256 hex` | chave da seed | igual ao hash conhecido |
| `healthz responde ok` | banco no ar | 200 `{"status":"ok"}` |
| `migrações rodam duas vezes sem erro` | idempotência | segunda execução não aplica nada |
| `seed cria as três contas e a chave` | banco limpo | 3 contas `@catraca.local` com papéis certos; 1 chave |
| `seed rodada duas vezes não duplica` | idempotência | mesmas contagens; hashes de senha inalterados |
| `contas da seed entram com catraca123` | login das três | 303; A e B → `/organizador`; participante → `/` |
| `cadastro cria participante e inicia sessão` | form válido | 303 `/`, cookie; papel `participant` no banco |
| `cadastro ignora role=organizer` | campo extra | conta criada com papel `participant` |
| `cadastro recusa e-mail repetido` | mesmo e-mail em outra caixa | 409 e "Este e-mail já está cadastrado" |
| `cadastro mostra as mensagens de validação` | nome vazio, e-mail inválido, senha de 5 | 422 e as três mensagens |
| `login inválido usa a mesma mensagem` | senha errada; e-mail inexistente | 401 e "E-mail ou senha inválidos" nos dois |
| `login de organizador vai para Meus eventos` | organizador | 303 `/organizador`; GET mostra "Meus eventos" |
| `login de participante respeita next` | `next=/meus-ingressos` | 303 `/meus-ingressos` |
| `sair encerra a sessão` | POST /sair | 303 `/`; o cookie antigo não acessa `/meus-ingressos` |
| `visitante em /organizador vai ao login` | sem sessão | 303 `/entrar?next=%2Forganizador` |
| `visitante em rota profunda vai ao login` | `/organizador/eventos/evt_x` | 303 com `next` codificado |
| `participante recebe acesso restrito` | `/organizador` e `/organizador/eventos/evt_x` | 403 e "Acesso restrito a organizadores" |
| `meus ingressos exige login` | visitante | 303 `/entrar?next=%2Fmeus-ingressos` |
| `rota /api inexistente responde JSON` | `GET /api/nada` | 404 `{"error":"not_found"}` |
| `requirePartnerKey recusa sem cabeçalho e com chave errada` | rota de teste | 401 `{"error":"unauthorized"}` |
| `requirePartnerKey aceita a chave da seed` | `X-Api-Key: catraca-parceiro-local` | 200 da rota de teste |

**Cross-feature (integration tests nas features consumidoras):** XF-01 é coberto na F02, XF-02 na
F03 e XF-05 na F04; esta feature fornece as guardas, as contas e `requirePartnerKey` que eles
exercitam.

**Harness (runtime-only, verificado pelo avaliador por comandos):** clone limpo + `npm run up`,
`npm run down` sem sobras, nova subida, `npm run seed` duas vezes, `npm run gates` com a stack no
ar e parada.
