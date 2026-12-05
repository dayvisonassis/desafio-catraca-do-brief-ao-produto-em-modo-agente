# Checklist de testes de integração — F01 Fundação: plataforma, harness e contas

Escrito pela skill `integration-test-writer` em modo autônomo (despachada pelo `implement-feature`),
contra `spec.md` e `contract.md` desta pasta. Superfícies cobertas, critério a critério, valor a
valor (Test-suite hint do contrato): `SEED-01`, `AUTH-01` e `ACCESS-01`, mais `GET /healthz`,
`src/db/migrate.ts` e `requirePartnerKey`.

Arquivos: `test/integration/health.test.ts`, `migrate.test.ts`, `seed.test.ts`, `partnerKey.test.ts`,
`auth.test.ts`, `access.test.ts`. O `test/integration/harness.test.ts` (teste-semente do harness) não
foi alterado.

## 1. Tests

### `health.test.ts` — `GET /healthz`

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| responde 503 {"status":"unavailable"} quando o banco não responde | spec 5, health check com banco fora do ar | app real (`buildApp`) com pool apontado para `127.0.0.1:1` | `503`, `application/json`, `{"status":"unavailable"}` |

### `migrate.test.ts` — `src/db/migrate.ts` e esquema da 001

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| num banco vazio aplica as migrações em ordem e, rodado de novo, não aplica nada | idempotência a partir do zero | `migrate()` duas vezes num schema novo (`search_path=migrate_test_<hex>`) | 1ª: `['001_accounts.sql', …]` (= arquivos `.sql` da pasta, em ordem); 2ª: `[]`; `schema_migrations` com a mesma lista |
| num banco já migrado não aplica nada e não duplica o registro da 001 | idempotência no banco de teste | `migrate(pool)` | `[]`; `001_accounts.sql` registrada 1 vez |
| duas execuções simultâneas terminam sem erro e sem aplicar nada | trava consultiva | `Promise.all([migrate, migrate])` | `[[], []]` |
| users recusa e-mail com maiúsculas (ck_users_email_lower) | integridade (spec 6) | `INSERT` com e-mail em maiúsculas | erro `23514`, `ck_users_email_lower` |
| users recusa papel fora de organizer e participant (ck_users_role) | integridade | `INSERT` com `role = 'admin'` | erro `23514`, `ck_users_role` |
| sessions recusa usuário inexistente (fk_sessions_user) | integridade | `INSERT` com `user_id` inexistente | erro `23503`, `fk_sessions_user` |
| apagar a conta apaga as sessões dela (ON DELETE CASCADE) | integridade | conta + sessão, depois `DELETE` da conta | 0 sessões da conta |

### `seed.test.ts` — `SEED-01`

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| cria os dois organizadores e o participante com nomes, e-mails e papéis fixos | `seed-accounts-login` / AC-F01-06 | `seed(pool)` | contas `@catraca.local`: A e B `organizer`, Participante `participant`; hash `scrypt$16384$8$1$…` |
| guarda a chave catraca-parceiro-local só como SHA-256 hex | `partner-key-seeded` | `seed(pool)` | 1 linha "Parceiro local" com `key_hash` = `2cf111c6…12c8` (SHA-256 calculado fora do produto) |
| rodada mais duas vezes continua com 3 contas @catraca.local e 1 chave de parceiro | `seed-idempotent` | `seed(pool)` ×2 | `count` de `@catraca.local` = `3`; chaves "Parceiro local" = `1` |
| rodada de novo não altera ids, hashes de senha nem a chave | `seed-idempotent` (senhas inalteradas) | instantâneo, `seed(pool)`, instantâneo | contas e chave idênticas (id, hash) |
| organizador.a@catraca.local entra com catraca123 e vai para /organizador | `seed-accounts-login` | `POST /entrar` | `303`, `Location: /organizador`, cookie de sessão |
| organizador.b@catraca.local entra com catraca123 e vai para /organizador | `seed-accounts-login` | `POST /entrar` | `303`, `Location: /organizador`, cookie de sessão |
| participante@catraca.local entra com catraca123 e vai para / | `seed-accounts-login` | `POST /entrar` | `303`, `Location: /`, cookie de sessão |

### `partnerKey.test.ts` — `requirePartnerKey` (rota só do teste, `/api/teste/rota-com-chave-de-parceiro`)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| sem o cabeçalho X-Api-Key responde 401 {"error":"unauthorized"} | credencial ausente | sem cabeçalho | `401`, `application/json`, corpo exato `{"error":"unauthorized"}` |
| com X-Api-Key vazio responde 401 {"error":"unauthorized"} | credencial vazia (spec 5) | `X-Api-Key: ` | idem |
| com chave errada responde 401 {"error":"unauthorized"} | credencial inválida | `chave-errada` | idem |
| com a chave da seed em outra caixa responde 401 (comparação exata) | limite: comparação exata | `CATRACA-PARCEIRO-LOCAL` | idem |
| com SQL na chave (' OR '1'='1) responde 401 | entrada hostil | `' OR '1'='1` | idem |
| com sessão de organizador e sem chave responde 401 (a sessão não substitui a chave) | só a chave autentica (spec 5) | cookie de organizador, sem chave | idem |
| com a chave catraca-parceiro-local deixa a requisição seguir até a rota | sucesso | `X-Api-Key: catraca-parceiro-local` (após `seed`) | `200`, `{"ok":true}` da rota |

### `auth.test.ts` — `AUTH-01`

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| GET /cadastro: mostra o formulário com nome, e-mail e senha e sem campo de papel | `no-organizer-signup` | `GET /cadastro` | `200`; campos `nome`, `email`, `senha`, botão "Criar conta"; nenhum `role`/`papel`/`<select>` |
| com nome, e-mail e senha válidos cria participante e responde 303 / com o cookie de sessão | `signup-participant` | "Ana Teste", e-mail único, "segredo1" | `303 /`; `catraca_session` com `Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=604800`; banco: "Ana Teste", `participant`, hash `scrypt$…` |
| deixa o participante logado: o cabeçalho mostra "Meus ingressos" e "Sair" | `signup-participant` | cadastro + `GET /` com o cookie | `200`; cabeçalho com "Meus ingressos", "Sair" e o nome; sem "Entrar" |
| guarda o e-mail sem espaços e em minúsculas | e-mail normalizado (spec 5/6) | e-mail em maiúsculas com espaços | `303`; 1 conta com o e-mail em minúsculas |
| ignora role=organizer e cria participante | `no-organizer-signup` | campo extra `role=organizer` | `303`; papel `participant` |
| com o mesmo e-mail em maiúsculas responde 409 "Este e-mail já está cadastrado" e não cria outra conta | `signup-duplicate` | 2º cadastro com o e-mail em maiúsculas | `409`, a mensagem, sem cookie; 1 conta, nome da primeira |
| com nome vazio responde 422 "Informe seu nome" e não cria a conta | `signup-validation` | `nome=""` | `422`, só "Informe seu nome", sem cookie; nenhuma conta |
| com e-mail "ana@" responde 422 "Informe um e-mail válido" e não cria a conta | `signup-validation` | `email=ana@` | `422`, só "Informe um e-mail válido"; nenhuma conta com o nome-marcador |
| com senha "12345" responde 422 "A senha precisa ter pelo menos 6 caracteres" e não cria a conta | `signup-validation` | `senha=12345` | `422`, só a mensagem da senha; nenhuma conta |
| aceita senha de exatamente 6 caracteres | limite da senha | `senha=123456` | `303`; conta criada |
| com nome só de espaços responde 422 "Informe seu nome" e não cria a conta | campo vazio depois do `trim` | `nome="   "` | `422`, "Informe seu nome"; nenhuma conta |
| sem os campos nome, e-mail e senha responde 422 com as três mensagens | campos ausentes | só `next=/` | `422` com as três mensagens; sem cookie |
| com o campo email repetido (tipo errado) responde 422 "Informe um e-mail válido" e não cria a conta | tipo errado (lista) | `email=…&email=…` | `422`, "Informe um e-mail válido"; nenhuma conta |
| aceita nome de 100 caracteres | limite do nome | nome de 100 caracteres | `303`; nome gravado inteiro |
| recusa nome de 101 caracteres com 422 "O nome pode ter até 100 caracteres" (diverge da spec) | limite do nome — **escrito como o código responde** (divergência mantida de propósito pelo implementador, registrada em Deviations) | nome de 101 caracteres | spec: `422` "Informe seu nome"; código: `422` "O nome pode ter até 100 caracteres"; nenhuma conta |
| aceita e-mail de 254 caracteres | limite do e-mail | e-mail de 254 caracteres | `303`; conta criada |
| recusa e-mail de 255 caracteres com 422 "Informe um e-mail válido" | limite do e-mail | e-mail de 255 caracteres | `422`, a mensagem; nenhuma conta |
| ao recusar mantém o nome e o e-mail digitados e não devolve a senha | re-renderização (spec 5) | senha de 5 caracteres `xyz12` | `422`; `value` de nome e e-mail; `xyz12` ausente da página |
| guarda HTML do nome como texto e o exibe escapado | entrada hostil | nome `<script>alert("x")</script> …` | `303`; banco com o texto cru; `GET /` mostra `&lt;script&gt;…` e nenhum `<script>` do nome |
| com next=/meus-ingressos redireciona para /meus-ingressos | `next` seguro | `next=/meus-ingressos` | `303 /meus-ingressos` |
| com next externo (//evil.example e https://evil.example) redireciona para / | `next` inseguro | os dois valores | `303 /` nos dois |
| com next contendo caractere de controle (tabulação, CR/LF) cria a conta e redireciona para / | `next` inseguro (controle) | `/\t/evil.example`, `/a\r\nX-Injetado: 1` | `303 /` nos dois; as duas contas criadas |
| com JSON malformado responde 400 com a página HTML "Requisição inválida" | erro fora de `/api` é página HTML (spec 5) | JSON truncado com `application/json` | `400`, `text/html`, `<h1>Requisição inválida</h1>`, "Não foi possível entender o envio. Volte e tente de novo."; nenhuma conta |
| com byte NUL no nome responde 422 "Informe seu nome" e não cria a conta | caractere de controle no nome | `nome="Ana\u0000Teste"` | `422`, "Informe seu nome", sem cookie; nenhuma conta |
| com byte NUL no e-mail responde 422 "Informe um e-mail válido" e não cria a conta | caractere de controle no e-mail | e-mail com U+0000 antes do `@` | `422`, "Informe um e-mail válido", sem cookie; nenhuma conta (pelo nome-marcador e pelo e-mail limpo) |
| POST /entrar: com senha errada para participante@catraca.local responde 401 "E-mail ou senha inválidos" sem sessão | `login-invalid` | senha errada | `401`, a mensagem, sem cookie |
| com e-mail inexistente (ninguem@catraca.local) responde 401 "E-mail ou senha inválidos" sem sessão | `login-invalid` | e-mail inexistente | `401`, a mesma mensagem, sem cookie |
| com e-mail vazio responde 401 "E-mail ou senha inválidos" | campo vazio (spec 5) | `email=""` | `401`, a mensagem |
| com senha vazia responde 401 "E-mail ou senha inválidos" | campo vazio | `senha=""` | `401`, a mensagem, sem cookie |
| com o campo email repetido (tipo errado) responde 401 "E-mail ou senha inválidos" | tipo errado | `email=…&email=…` | `401`, a mensagem, sem cookie |
| com SQL no e-mail e na senha responde 401 "E-mail ou senha inválidos" | entrada hostil | `…' OR '1'='1' --` | `401`, a mensagem, sem cookie |
| com byte NUL no e-mail responde 401 "E-mail ou senha inválidos" sem criar sessão | caractere de controle no login | e-mail de conta própria com U+0000 antes do `@`, senha certa | `401`, a mensagem, sem cookie; 0 sessões da conta |
| aceita o e-mail com maiúsculas e espaços | e-mail normalizado | e-mail em maiúsculas com espaços | `303 /`, cookie |
| organizador.a@catraca.local vai para /organizador, que mostra o título "Meus eventos" | `organizer-login-redirect` | login + `GET` do `Location` | `303 /organizador`; `200` com `<h1>Meus eventos</h1>` |
| organizador com next=/meus-ingressos vai para /organizador | destino por papel (spec 5) | organizador próprio + `next` | `303 /organizador` |
| participante com next=/meus-ingressos vai para /meus-ingressos | `next` no login | `next=/meus-ingressos` | `303 /meus-ingressos` |
| participante com next externo (//evil.example e https://evil.example) vai para / | `next` inseguro | os dois valores | `303 /` nos dois |
| participante com next contendo caractere de controle (tabulação, CR/LF, NUL) vai para / | `next` inseguro (controle) | `/\t/evil.example`, `/a\r\nX-Injetado: 1`, `/a\u0000b` | `303 /` nos três |
| cria sessão de 7 dias ligada à conta, com cookie HttpOnly, SameSite=Lax e Path=/ | sessão (spec 3/6) | login | `303`; atributos do cookie; linha em `sessions` pelo SHA-256 do token: `user_id` da conta, validade 604800 s |
| GET /entrar: guarda o next seguro no campo oculto do formulário | `next` no formulário | `?next=%2Fmeus-ingressos` | `200`; oculto `next=/meus-ingressos` |
| troca next externo por / no campo oculto do formulário | `next` inseguro | `?next=%2F%2Fevil.example` | `200`; oculto `next=/` |
| POST /sair: encerra a sessão: 303 /, cookie expirado, sessão apagada e cabeçalho de visitante | `logout-login` | cadastro + `POST /sair` | `303 /`; `catraca_session=` com `Max-Age=0`; 0 sessões da conta; cookie antigo → `/meus-ingressos` `303 /entrar?next=%2Fmeus-ingressos`; cabeçalho com "Entrar" e "Criar conta", sem "Sair" |
| depois de sair, entrar com o e-mail e a senha do cadastro volta logado | `logout-login` | cadastro, sair, login | `303 /`; cabeçalho com "Meus ingressos" e "Sair" |
| sem sessão responde 303 / | logout sem sessão (spec 5) | `POST /sair` sem cookie | `303 /` |
| GET /sair responde 404 e não encerra a sessão | logout só por POST (spec 3) | `GET /sair` com cookie | `404`; o cookie continua abrindo `/meus-ingressos` (`200`) |

### `access.test.ts` — `ACCESS-01`

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| visitante em GET /organizador vai para /entrar?next=%2Forganizador | `organizer-area-visitor` | sem sessão | `303`, `Location: /entrar?next=%2Forganizador` |
| visitante em GET /organizador/eventos/evt_x vai para /entrar com o caminho codificado em next | `organizer-area-visitor` | sem sessão | `303`, `/entrar?next=%2Forganizador%2Feventos%2Fevt_x` |
| visitante em POST numa ação da área vai para /entrar (a guarda vale para qualquer método) | guarda de prefixo, qualquer método | `POST /organizador/eventos/evt_x/publicar` | `303`, `/entrar?next=%2Forganizador%2Feventos%2Fevt_x%2Fpublicar` |
| participante em GET /organizador recebe 403 "Acesso restrito a organizadores" sem dados de evento | `organizer-area-participant` | cookie de participante | `403`, a mensagem; nada de "Meus eventos" nem lista de eventos |
| participante em GET /organizador/eventos/evt_x recebe 403 "Acesso restrito a organizadores" sem o id pedido | `organizer-area-participant` | cookie de participante | `403`, a mensagem; `evt_x` ausente da página |
| participante em POST numa ação da área recebe 403 "Acesso restrito a organizadores" | autorização em ação | `POST …/publicar` com cookie de participante | `403`, a mensagem |
| organizador em GET /organizador recebe 200 com o título "Meus eventos" e o cabeçalho de organizador | organizador chega a "Meus eventos" | cookie de organizador | `200`, `<h1>Meus eventos</h1>`; cabeçalho com "Meus eventos" e "Sair", sem "Meus ingressos" |
| organizador passa pela guarda: rota inexistente da área responde 404 "Página não encontrada" | não encontrado | `GET /organizador/eventos/evt_x` como organizador | `404`, "Página não encontrada" |
| GET /meus-ingressos: visitante vai para /entrar?next=%2Fmeus-ingressos | login exigido (spec 5) | sem sessão | `303`, `/entrar?next=%2Fmeus-ingressos` |
| participante recebe 200 com o título "Meus ingressos" e "Você ainda não tem ingressos." | página provisória (spec 5) | cookie de participante | `200`, `<h1>Meus ingressos</h1>`, o texto |
| organizador recebe 200 com a lista vazia | qualquer papel logado (spec 3) | cookie de organizador | `200`, "Você ainda não tem ingressos." |
| visitante levado ao login volta à página pedida depois de entrar | `next` de ponta a ponta | guarda → formulário → login com o `next` do campo oculto | `303`; `200`; `303 /meus-ingressos`; `200` |
| sessão expirada vale como visitante | validade da sessão | sessão válida e sessão vencida gravadas no banco | válida → `200`; vencida → `303 /entrar?next=%2Fmeus-ingressos` |
| cookie de sessão desconhecido vale como visitante | credencial inválida | `catraca_session=token-que-nao-existe` | `303 /entrar?next=%2Fmeus-ingressos` |
| GET /api/nada responde 404 {"error":"not_found"} em JSON | rota `/api` inexistente (spec 5) | `GET /api/nada` | `404`, `application/json`, corpo exato `{"error":"not_found"}` |
| GET fora de /api responde 404 com a página "Página não encontrada" | rota inexistente fora de `/api` | `GET /pagina-que-nao-existe` | `404`, `text/html`, "Página não encontrada" |
| POST /api/nada com JSON malformado responde 404 {"error":"not_found"} | rota `/api` inexistente, com qualquer corpo (spec 5) | `{` com `application/json` | `404`, `application/json`, corpo exato `{"error":"not_found"}` |

## 2. Query growth

O perfil do projeto não declara contador de consultas (`GATES.md`, "Contador de consultas"):
nenhum teste de crescimento e nenhum resultado registrado.

## 3. Notes

- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript executado direto
  pelo Node 24, `node:test` + `node:assert/strict`).
- Perfil tirado do `GATES.md` (suíte `integration`, `npm run gates -- test-integration <arquivo>`,
  helpers de `test/support/`). O `GATES.md` não diz a língua do código de teste: segui o teste da
  suíte que já existia (`harness.test.ts`) e a seção 7 da spec — títulos e comentários em pt-BR,
  identificadores em inglês (`AGENTS.md`). O projeto não tem regras de teste escritas; segui as
  convenções do `harness.test.ts`.
- **Limpeza (regra D7):** o banco dos gates é descartável (`tmpfs`, apagado com `down -v` no fim de
  cada execução) e a política de dados do `GATES.md` diz "Não há limpeza manual por teste". Por isso
  nenhum teste remove o que criou. Cada registro tem marcador único: e-mails `uniqueEmail()`
  (`@test.local`), nomes com sufixo aleatório (`uniqueName`) e o schema `migrate_test_<hex>`. Nas
  rodadas vermelhas, a prova de limpeza é que nenhum container do projeto compose daquela execução
  (`<pasta>-gates-<pid>`) continuou em `docker ps -a`.
- As contas da seed só aparecem onde o contrato as nomeia (`seed.test.ts`, `login-invalid` e
  `organizer-login-redirect` em `auth.test.ts`), depois de `seed(pool)` no próprio arquivo, e nenhum
  teste as altera. As contagens da seed filtram `@catraca.local` (contas) e o nome "Parceiro local"
  (chave). O `verify` do contrato conta a tabela `partner_keys` inteira, e a política de dados proíbe
  isso: escolhi filtrar pelo nome (padrão aplicado a uma ambiguidade).
- O `verify` do `seed-accounts-login` mostra o `redirect_url` absoluto do curl; o teste confere o
  cabeçalho `Location`, que é relativo (`/organizador`, `/`).
- O caso `200 {"status":"ok"}` de `GET /healthz` já está coberto por `harness.test.ts` e não foi
  duplicado.
- Os textos provisórios ("Você ainda não tem ingressos.", título "Meus eventos") são os valores que a
  spec da F01 fixa. A F02 e a F03 os substituem e terão de atualizar estes testes.
- Categorias que não se aplicam:
  - `GET /healthz`: sem papel, sem entrada, sem id; autenticação, validação, não encontrado, limites
    e entrada hostil não se aplicam.
  - `GET /cadastro` e `GET /entrar`: rotas públicas (sem autenticação nem autorização); a única
    entrada é o `next`, coberta em `GET /entrar`.
  - `POST /cadastro` e `POST /entrar`: rotas públicas, sem papel exigido e sem id (não encontrado não
    se aplica).
  - `POST /sair`: sem entrada para validar e sem id; com e sem sessão estão cobertos.
  - Área de organizador e `/meus-ingressos`: sem entrada para validar; limites não declarados.
  - `requirePartnerKey`: o único "campo" é o cabeçalho; não há id (não encontrado não se aplica).
  - `migrate`: módulo sem HTTP, sem autenticação nem entrada de usuário.
- Ramo não coberto: `requireParticipant` (`src/auth/guards.ts`) não está montado em nenhuma rota da F01,
  então nenhuma requisição chega a ele. O `413` (corpo acima de 1 MiB) e os outros 4xx do framework
  fora do JSON malformado não têm teste próprio: passam pelo mesmo ramo do handler de erro que o teste
  do JSON malformado cobre.
- Página de erro 4xx fora de `/api`: a spec (seção 5) fixa só "página HTML". O título "Requisição
  inválida" e o texto "Não foi possível entender o envio. Volte e tente de novo." vêm da decisão
  comunicada na re-despacho do implementador (fonte de fora do código do produto). Se a spec ganhar
  outros textos, o teste do JSON malformado acompanha.
- spec mismatch: POST /cadastro com nome de 101 caracteres — spec: 422 "Informe seu nome" (seção 5, erro do campo `nome`); code: 422 "O nome pode ter até 100 caracteres" — mantida de propósito pelo implementador e registrada em Deviations; o teste continua como o código responde.
- Histórico (sem pendência): a primeira despacho registrou duas divergências de erro, porque o
  `setErrorHandler` vinha depois das rotas: JSON em vez de página HTML fora de `/api`, e `500` em vez de
  `404` numa rota `/api` inexistente com JSON malformado. Registrou também duas entradas não tratadas
  (byte NUL em `nome`/`email` do cadastro e em `email` do login respondiam `500`) e `next` com
  caractere de controle (redirecionamento externo com tabulação, `500` com CR/LF/NUL). O implementador
  corrigiu o código. Os testes agora seguem a spec, e nenhuma dessas notas continua em aberto.

## 4. Execution

Comandos rodados no host, que sobe o projeto de gates descartável a cada execução. "Projeto" é o
compose daquela rodada vermelha.

- **Lote 1** — `npm run gates -- test-integration test/integration/health.test.ts test/integration/migrate.test.ts`:
  verde 8 executados, 8 passaram, 0 falharam. Vermelho (8 asserções invertidas): 8 executados, 0
  passaram, 8 falharam, cada um na asserção invertida; projeto `gates-36540` sem container restante.
  Restaurado: 8 / 8 / 0.
- **Lote 2** — `npm run gates -- test-integration test/integration/seed.test.ts`: verde 7 / 7 / 0.
  Vermelho: 7 / 0 / 7, cada um na asserção invertida; projeto `gates-8688` sem container restante.
  Restaurado: 7 / 7 / 0.
- **Lote 3** — `npm run gates -- test-integration test/integration/partnerKey.test.ts`: verde 7 / 7 / 0.
  Vermelho: 7 / 0 / 7; projeto `gates-11212` sem container restante. Restaurado: 7 / 7 / 0.
- **Lote 4** — `npm run gates -- test-integration test/integration/auth.test.ts` (GET /cadastro + 9 de
  POST /cadastro): verde 10 / 10 / 0. Vermelho: 10 / 0 / 10; projeto `gates-10180` sem container
  restante. Restaurado: 10 / 10 / 0.
- **Lote 5** — mesmo comando (+10 de POST /cadastro): verde 20 / 20 / 0. Vermelho: 20 / 10 / 10 (os 10
  do lote); projeto `gates-41800` sem container restante. Restaurado: 20 / 20 / 0.
- **Lote 6** — mesmo comando (+2 de POST /cadastro, +8 de POST /entrar): verde 30 / 30 / 0. Vermelho:
  30 / 20 / 10 (os 10 do lote); projeto `gates-42764` sem container restante. Restaurado: 30 / 30 / 0.
- **Lote 7** — mesmo comando (+12: resto de POST /entrar, GET /entrar, POST /sair e o `next` com
  caractere de controle no cadastro). Primeira rodada verde: 41 / 40 / 1. Falhou "next com tabulação
  … (diverge da spec)", escrito como o código respondia: o `safeNext` tinha sido corrigido no meio
  da execução. Reescrevi o teste pela spec e acrescentei o caso do cadastro. Verde: 42 / 42 / 0.
  Vermelho: 42 / 30 / 12 (os 12 do lote); projeto `gates-34188` sem container restante.
  Restaurado: 42 / 42 / 0.
- **Lote 8** — `npm run gates -- test-integration test/integration/access.test.ts` (guarda da área de
  organizador): verde 8 / 8 / 0. Vermelho: 8 / 0 / 8; projeto `gates-34992` sem container restante.
  Restaurado: 8 / 8 / 0.
- **Lote 9** — mesmo comando (+9: /meus-ingressos, sessão, rotas inexistentes): verde 17 / 17 / 0.
  Vermelho: 17 / 8 / 9 (os 9 do lote); projeto `gates-43248` sem container restante.
  Restaurado: 17 / 17 / 0.
- **Suíte inteira** — `npm run gates -- test-integration`: 82 testes (15 suítes), 82 passaram,
  0 falharam (inclui o `harness.test.ts`).
- **Lint e typecheck** — `npm run gates -- lint typecheck`: ✓ lint, ✓ typecheck.

Re-despacho (o implementador corrigiu o handler de erro e a validação de caracteres de controle):

- **Lote R1** — `npm run gates -- test-integration test/integration/auth.test.ts test/integration/access.test.ts`.
  Dois testes reescritos pela spec: JSON malformado em `POST /cadastro` (agora página HTML `400`) e
  em `POST /api/nada` (agora `404` `not_found`). Três testes novos: NUL no nome e no e-mail do
  cadastro, NUL no e-mail do login. Verde: 62 executados, 62 passaram, 0 falharam. Vermelho (5
  asserções invertidas, nenhuma de volta ao valor antigo da divergência): 62 / 57 / 5, exatamente os
  5 do lote, cada um na asserção invertida; projeto `gates-30552` sem container restante.
  Restaurado: 62 / 62 / 0.
- **Suíte inteira** — `npm run gates -- test-integration`: 85 testes (15 suítes), 85 passaram,
  0 falharam.
- **Lint e typecheck** — `npm run gates -- lint typecheck`: ✓ lint, ✓ typecheck.
