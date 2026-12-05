# AGENTS.md — Catraca

Porta de entrada de todo agente que trabalha neste repositório (implementador, avaliador,
corretor, orquestrador). Leia este arquivo inteiro antes de agir.

## 1. Leia primeiro

- **O que é:** o MVP da Catraca (venda de ingressos para eventos pequenos), construído por agentes
  em modo SDD, como entrega do desafio "Catraca: do brief ao produto em modo agente". O objetivo é
  **100% dos critérios de aceite do desafio**.
- **Fonte da verdade:** [REGRAS_DESAFIO.md](REGRAS_DESAFIO.md) — o brief da fundadora (regras
  R01 a R13), o contrato fixo da API de parceiros, o gateway simulado, os requisitos, os critérios
  de aceite e o Fluxo do avaliador. **Nunca altere esse arquivo.**
- **Precedência:** `REGRAS_DESAFIO.md` > este `AGENTS.md` > as skills em `.claude/skills/`. Se uma
  skill mandar algo que contradiz este arquivo, vale este arquivo. Se este arquivo divergir do
  brief, vale o brief, e corrija este arquivo.
- **Onde o projeto está:** leia [docs/progress.json](docs/progress.json) (o estado de cada feature) e
  `git log --oneline -20`. Se `docs/progress.json` ainda não existe, o próximo passo é o PRD (seção 4).
- **Idioma:** os artefatos (PRD, spec, plano, contrato, relatórios, README) são escritos em
  português do Brasil, mantendo os títulos de seção dos templates das skills (as skills os procuram
  pelo nome). Identificadores de código em inglês. Os textos que o brief fixa aparecem na interface
  **exatamente** como estão no brief.
- **Ambiente de desenvolvimento:** a máquina do avaliador tem só Linux ou macOS, Docker, Git e
  Node.js LTS. Qualquer runtime além do Node roda em container. Quem desenvolve no Windows usa o WSL
  (exigência do desafio).
- **Nota da máquina de desenvolvimento atual (Windows + Git Bash):** no Git Bash, `cd` falha por
  causa de um hook do `fnm`; rode `npm`/`node` pela PowerShell (que já abre na raiz do projeto) ou
  use caminhos absolutos com `git -C <caminho>`. Repasse esta nota a todo subagente que rodar
  comandos.

## 2. Comandos

Estes nomes são o contrato do harness. A F01 (fundação) os implementa exatamente assim, e o README
os repete.

| Comando | O que faz | Exigência |
|---|---|---|
| `npm run up` | sobe tudo (containers, banco, migrações, seed) | funciona a partir de um clone limpo, sem nenhum outro passo (sem `npm install` manual, sem criar `.env`); termina só quando o produto responde; roda de novo sem erro depois de um `down`; não altera nenhum arquivo versionado |
| `npm run down` | derruba tudo que o `up` iniciou | depois dele, nenhuma porta do produto responde e nenhum container do projeto aparece em `docker ps` |
| `npm run gates` | roda os gates do projeto (`scripts/runGate.mjs`), testes automatizados incluídos | passa na `main`; funciona a partir de um clone limpo só com Node LTS e Docker (instala sozinho o que precisa, com `npm ci`); passa com a stack no ar **e** com ela parada; não usa as portas do host que o `up` usa; encerra todo container que iniciar, mesmo quando falha; não altera arquivo versionado; inclui o teste de concorrência da R07 |
| `npm run seed` | roda a seed de novo | idempotente: rodar duas vezes não dá erro nem duplica dados; o `up` já a executa |

Status: implementados na F01. Os gates (`lint`, `typecheck`, `test-unit`, `test-integration`), o
perfil de testes e a política de dados estão no [GATES.md](GATES.md); `npm run gates -- <ids>`
roda só alguns gates. Além deles, `npm run fluxo` executa os passos 2 a 16 do Fluxo do avaliador
contra a stack no ar (seção 8).

**Endereços e credenciais.** `$WEB` (produto), `$API` (API de parceiros), as credenciais da seed
(organizador A, organizador B, participante) e a chave de parceiro são definidos na F01 e
documentados no README e na seção 11 deste arquivo.
- `$WEB` e `$API` são **só a origem** (esquema, host e porta), sem `/api` e sem barra final: com os
  valores do README, `curl -H "X-Api-Key: $KEY" "$API/api/partner/events"` tem de funcionar.
- A **chave de parceiro é fixa** (valor versionado), igual à do README; não muda entre `down` e `up`
  nem quando a seed roda de novo. O mesmo vale para as senhas da seed.
- Portas configuráveis por variável de ambiente, com padrão no próprio compose (`${VAR:-padrão}`).
  Sem `container_name` e sem `name:` fixos no compose, para que duas worktrees possam subir stacks
  ao mesmo tempo.

## 3. Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| Brief e regras do desafio | `REGRAS_DESAFIO.md` |
| Este arquivo / ponteiro para ferramentas | `AGENTS.md` / `CLAUDE.md` (importa este arquivo) |
| README da entrega | `README.md` (criado na F01 com como rodar, endereços e credenciais; completo desde o fechamento, com as seções da seção 12) |
| PRD | `docs/PRD.md` |
| Arquivo de estado | `docs/progress.json` |
| Roteiro de acompanhamento (checklist por fase, para o usuário) | `docs/ROTEIRO.md` — marque os itens ao concluir cada etapa |
| Pasta de cada feature | uma por feature, na tabela abaixo |
| Spec, plano e contrato | `spec.md`, `plan.md` e `contract.md` na pasta da feature (mais os checklists das test-writers, `unit-test.md` e `integration-test.md`) |
| Relatórios de avaliação | `avaliacoes/<stamp>.md` na pasta da feature (+ `<stamp>.json` e a pasta `<stamp>/` de evidências) |
| Gates | `GATES.md` e `scripts/runGate.mjs` (criados pelo `gate-builder`) |
| Script do Fluxo do avaliador | `scripts/fluxo-avaliador.mjs` (`npm run fluxo`; seção 8) |
| Skills do fluxo (cópias locais adaptadas) | `.claude/skills/` (seção 10) |

| Feature | Pasta |
|---|---|
| F01 Fundação: plataforma, harness e contas | `docs/F01-fundacao-plataforma-harness-e-contas/` |
| F02 Eventos e vitrine | `docs/F02-eventos-e-vitrine/` |
| F03 Compra de ingressos e gateway simulado | `docs/F03-compra-de-ingressos-e-gateway-simulado/` |
| F04 API de parceiros | `docs/F04-api-de-parceiros/` |
| F05 Check-in | `docs/F05-check-in/` |
| F06 Painel do evento | `docs/F06-painel-do-evento/` |
| F07 Cancelamento de evento | `docs/F07-cancelamento-de-evento/` |

`<stamp>` = `<data UTC>T<HHMM>Z-<sha curto do commit avaliado>`, por exemplo `2026-12-05T1432Z-3f9c2ab`.

## 4. Fluxo de trabalho

Ordem obrigatória. Cada etapa usa a skill indicada.

1. **Setup:** skills instaladas e adaptadas em `.claude/skills/`, este arquivo e o `CLAUDE.md`
   (feito). Faça o commit inicial com eles **e com o `REGRAS_DESAFIO.md`**: uma worktree e um clone
   só enxergam o que está commitado. Crie o repositório **público** no GitHub e faça push da `main`.
2. **PRD:** skill `prd-writer`, com `PRODUCT_DESCRIPTION` = `REGRAS_DESAFIO.md` e
   `PRD_PATH` = `docs/PRD.md`. O brief responde à entrevista; pergunte só o que ele deixa em aberto.
   Confira o PRD contra a seção 7.1 antes de seguir.
3. **Estado inicial:** crie `docs/progress.json` listando **todas** as features do PRD com
   `state: "NOT_STARTED"` e `status: "não iniciada"`, e `config.maxFixAttempts: 5` (formato na seção
   7.7). Commit.
4. **Por wave, na ordem do PRD:**
   1. `spec-writer` para as features da wave (modo batch para mais de uma), na `main`. Commit.
   2. `implement-feature` para cada feature. Waves de uma feature: na `main` ou numa branch. A wave
      paralela: uma worktree e uma branch por feature, ao mesmo tempo (seção 7.4).
   3. Avaliação por um agente de **contexto novo** (seção 7.5). FAIL → protocolo de correção (seção
      7.6) → nova avaliação por outro contexto novo, até CLEAN.
   4. Integração na `main` (PR para as features da wave paralela), `npm run gates` verde na `main`.
   5. A wave seguinte só começa com a anterior inteira na `main`.
5. **F01 (fundação)** inclui o harness completo (seção 7.3) e, no seu plano, a execução do
   `gate-builder` para criar os gates (`GATES.md`, `scripts/runGate.mjs`, `npm run gates`). O plano
   de gates que o `gate-builder` apresenta é aprovado pelo usuário; se a F01 roda sem o usuário
   disponível, o implementador aprova quando o plano segue a seção 8 e registra isso em `Deviations`.
6. **Fechamento** (com todas as features CLEAN e integradas):
   1. Escreva o README completo (seção 12), com os links dos PRs da wave paralela, e atualize este
      arquivo (sem avisos de comandos pendentes, com endereços e credenciais na seção 11 e as pastas
      reais das features no mapa da seção 3). Commit e push.
   2. `git clone <URL do GitHub>` numa pasta vazia e rode o Fluxo do avaliador inteiro (passos 1 a 18
      de `REGRAS_DESAFIO.md`) **seguindo só o README**. Repita a rajada do passo 15 várias vezes em
      eventos novos.
   3. Qualquer falha volta para correção, com nova avaliação da feature afetada. **Todo commit
      depois de uma rodada pede uma rodada nova a partir de um clone limpo.**
   4. Confira o checklist de entrega (seção 11).

## 5. Regras do produto (resumo do brief)

O resumo serve para consulta rápida; em dúvida, leia o brief. Textos entre aspas são exatos.

### 5.1 Quem usa

- **Visitante:** sem login, vê a vitrine de eventos.
- **Participante:** cria a própria conta (nome, e-mail e senha), entra, sai, compra ingressos e vê os
  próprios ingressos.
- **Organizador:** não se cadastra pelo produto; as contas vêm da seed. Cria e opera os próprios
  eventos.
- **Parceiro:** sistema externo que vende pela API de parceiros, autenticado pela chave no cabeçalho
  `X-Api-Key`.

### 5.2 Status do ingresso

| Rótulo na interface | Valor na API | Quando |
|---|---|---|
| "pendente" | `pending` | compra criada, aguardando o gateway |
| "confirmado" | `confirmed` | o gateway aprovou |
| "recusado" | `declined` | o gateway recusou |
| "cancelado" | `cancelled` | estava pendente quando o evento foi cancelado |
| "estornado" | `refunded` | estava confirmado quando o evento foi cancelado |

Check-in **não é status**: é o campo à parte `checkedIn` (booleano na API).

### 5.3 Regras R01 a R13

| Regra | Conteúdo |
|---|---|
| R01 | Evento tem nome, data e hora de início, local, lotação (inteiro, mínimo 1) e preço (reais, maior que zero). A data de início precisa estar no futuro **ao criar e ao editar**. |
| R02 | Todo evento nasce rascunho. Só evento **publicado e não cancelado** aparece na vitrine, na listagem da API e aceita compras. |
| R03 | A lotação nunca fica menor que as vagas ocupadas. Mudança de preço vale **só para compras feitas depois dela**. |
| R04 | Cada evento tem uma página de gestão com URL própria, onde o organizador edita, publica, cancela, faz o check-in e vê o painel. |
| R05 | Vagas ocupadas = pendentes + confirmados. Vagas disponíveis = lotação − ocupadas; em evento cancelado, **zero**. |
| R06 | Cada compra é de um ingresso, pela vitrine (participante) ou pela API (parceiro). Nasce **pendente**, já ocupa vaga e é respondida **sem esperar o gateway**. |
| R07 | Sem vaga, a compra é recusada: a vitrine exibe "Ingressos esgotados" (no lugar da compra ou como resposta à tentativa) e a API responde `409` `sold_out`. As vagas ocupadas **nunca** passam da lotação, **nem com compras simultâneas**. |
| R08 | Gateway aprova → confirmado. Gateway recusa → recusado, e a vaga é liberada. |
| R09 | Cada ingresso tem um código único, usado no check-in. Em "Meus ingressos" o participante vê evento, status e código de cada ingresso que comprou. |
| R10 | Check-in na página de gestão: o organizador informa um código; vale a **primeira** situação verdadeira, nesta ordem: 1) código não existe ou é de outro evento → "Ingresso inválido para este evento"; 2) evento cancelado → "Evento cancelado"; 3) ingresso não confirmado → "Ingresso não confirmado"; 4) já passou pelo check-in → "Ingresso já utilizado"; 5) nenhuma → "Entrada liberada". Em evento cancelado, "Evento cancelado" pode aparecer no lugar do campo; se o campo continuar disponível, vale a lista. |
| R11 | O organizador pode cancelar um evento publicado; é **irreversível**: sai da vitrine e da API, não vende, não pode ser editado nem republicado. Em **até 10 segundos**, confirmados → estornados e pendentes → cancelados. Resposta do gateway que chegue depois **não muda** o status de nenhum deles. |
| R12 | Painel na página de gestão, contando vendas da vitrine **e** da API, com exatamente estes rótulos: "Confirmados" (inclusive os que já fizeram check-in), "Pendentes", "Check-ins" (confirmados com check-in), "Vagas disponíveis" (R05), "Receita" (soma do valor pago pelos **confirmados**, com o preço vigente **no momento de cada compra**, no formato "R$ 350,00", inclusive "R$ 0,00") e "Estornados". |
| R13 | Na área de organizador, cada um só vê e opera os próprios eventos, **inclusive pelo endereço direto** da página de gestão de evento alheio. Participante e visitante não acessam a área de organizador. |

### 5.4 Gateway de pagamento simulado (modo padrão, o que o avaliador usa)

| Final do cartão | Resultado | Tempo de resposta |
|---|---|---|
| `0001` | aprovado | 2 a 5 s |
| `0002` | recusado | 2 a 5 s |
| `0003` | aprovado | 30 a 40 s |
| `0004` | recusado | 30 a 40 s |
| qualquer outro | recusado | 2 a 5 s |

- O cartão tem **16 dígitos** (ex.: `4000000000000001`); fora disso, a compra é rejeitada **antes de
  criar o ingresso**, na vitrine e na API.
- O modo padrão não usa nenhuma chave real.
- **O status final aparece dentro do prazo, contando a latência do worker:** final 0001 está
  confirmado em até 5 s depois da resposta da compra (o fluxo confere isso nos passos 5 e 8). Os
  finais 0003 e 0004 ficam `pending` por pelo menos 30 s e se resolvem antes de 45 s (passos 7 e 8).
  Para caber, sorteie o atraso rápido entre 2 e 4 s (a F03 usa 2 a 4 s com varredura de 100 ms) e agende cada resposta ou faça polling
  a cada 250 ms ou menos.
- **Cada pagamento segue o seu prazo, em paralelo com os outros:** um cartão lento nunca atrasa
  outro (no passo 12, T6 confirma enquanto T5 espera), e 30 pagamentos pendentes se resolvem juntos
  (no passo 15, o painel mostra Confirmados 5 em até 10 s).
- Os atrasos podem ser encurtados **só** por uma variável de ambiente usada no comando dos testes.
  O `up` nunca a define: nem no compose, nem em arquivo versionado. Sem ela, valem os tempos da tabela.

### 5.5 API de parceiros (contrato fixo — não mude campos, status nem códigos)

- Toda rota exige `X-Api-Key` com a chave documentada no README. Sem cabeçalho ou com chave
  inválida: `401` `{"error":"unauthorized"}`, nas três rotas. IDs são strings.
- A API autentica **só** pela chave: não passa por CSRF, sessão, rate limit nem redirecionamento de
  login. As respostas têm exatamente os campos do contrato.
- `GET /api/partner/events` → `200` com um **array** no topo, dos eventos **publicados e não
  cancelados**: `[{"id","name","startsAt","priceCents","availableSeats"}]` — `startsAt` em ISO 8601
  com fuso, `priceCents` inteiro, `availableSeats` = vagas disponíveis da R05. **Evento esgotado
  continua na lista, com `availableSeats: 0`** (passo 6): "à venda" quer dizer publicado e não
  cancelado; nunca filtre por vagas.
- `POST /api/partner/events/{eventId}/purchases` com `{"buyerEmail","cardNumber"}` → `202`
  `{"ticketId","code","status":"pending"}`. Erros, **nesta ordem**, depois da chave:
  1. corpo inválido (campo faltando, e-mail mal formado, cartão sem 16 dígitos) → `422`
     `{"error":"invalid_request"}`;
  2. evento inexistente, em rascunho ou cancelado → `404` `{"error":"event_not_available"}`;
  3. sem vaga → `409` `{"error":"sold_out"}`.
- `GET /api/partner/tickets/{ticketId}` → `200`
  `{"ticketId","code","eventId","status","checkedIn"}`, para ingresso de **qualquer canal**.
  Inexistente → `404` `{"error":"ticket_not_found"}`.
- Compras pela API não ficam vinculadas a conta de participante, mas valem para lotação, painel,
  check-in e cancelamento **exatamente** como as da vitrine. O mesmo `buyerEmail` pode comprar
  várias vezes.

### 5.6 Fora de escopo (do brief)

Deploy; gateway real, e-mail e notificações; app mobile e qualidade visual (nenhum critério avalia
design); cadastro de organizador pelo produto; mais de um ingresso por compra, mapa de assentos,
cancelamento ou transferência pelo participante; atualização em tempo real (recarregar a página
basta); fuso horário (use o que preferir — o fluxo usa datas com pelo menos um dia de folga).

## 6. Armadilhas entre features (invariantes que valem sempre)

A primeira tentativa do produto falhou aqui: cada feature funcionava sozinha e quebrava ao encontrar
as outras. Todo contrato que toca estes pontos tem critério para eles, e os testes os cobrem.

1. **Um único caminho de compra.** Vitrine e API usam o mesmo serviço de domínio: mesma validação,
   mesma reserva de vaga, mesmo gateway, mesma contagem no painel, no check-in e no cancelamento.
   Sem unicidade de `buyerEmail` e sem limite de ingressos por participante: o estado da vitrine
   depende só das vagas (no passo 7, quem já comprou vê "Ingressos esgotados").
2. **Lotação sob concorrência (R07).** A checagem de vaga e a criação do ingresso são atômicas no
   banco (por exemplo: transação com bloqueio da linha do evento, `SELECT … FOR UPDATE`; ou
   `UPDATE` condicional de um contador; ou isolamento serializável com nova tentativa até
   conseguir). Nunca "contar e depois inserir" sem bloqueio. Toda resposta da rajada é `202` ou
   `409`, nunca `5xx` nem `429`: dimensione o pool de conexões e retente conflitos de serialização.
   A prova é um teste automatizado nos gates, **por HTTP, contra o mesmo motor de banco e a mesma
   configuração do `up`** (nada de SQLite em memória nem chamada direta ao serviço): 30 compras
   simultâneas num evento com lotação 5 → exatamente 5 `202` e 25 `409`, conferindo a contagem
   exata de status, repetido em vários eventos novos. Documente no README como foi garantido e como
   foi provado.
3. **Transições de status só a partir de `pending`.** A resposta do gateway aplica
   `pending → confirmed|declined` numa transação que confere que o ingresso continua `pending` e o
   evento não está cancelado (`… WHERE status = 'pending'`, tomando a trava do evento). Assim uma
   resposta atrasada não ressuscita ingresso cancelado ou estornado (R11).
4. **Resposta assíncrona que sobrevive a reinício.** A compra responde na hora (`202` / pendente) e o
   gateway responde depois, cada pagamento com o seu prazo (`due_at`), em paralelo (seção 5.4).
   Prefira um processamento persistido (tabela de pagamentos com um worker) a um `setTimeout` em
   memória: um `down`/`up` no meio não pode deixar ingresso pendente para sempre, ocupando vaga.
   Documente a escolha no README.
5. **Cancelamento completo.** Cancelar faz tudo de uma vez, numa transação que trava a linha do
   evento: marca o evento cancelado, converte primeiro os pendentes em cancelados e depois os
   confirmados em estornados (assim um pagamento aprovado no meio vira estornado). Evento sai da
   vitrine e da API, compras da API dão `404` `event_not_available`, vagas disponíveis viram 0,
   edição e republicação ficam bloqueadas (interface **e** backend). Tudo em até 10 s (fazer na
   própria requisição é o mais seguro).
6. **Receita.** Soma só os `confirmed`, com o preço gravado **no ingresso** no momento da compra.
   Estornado, cancelado, recusado e pendente não entram.
7. **Edição.** Evento publicado continua editável (no passo 9, preço e lotação mudam depois de
   publicar). Lotação abaixo das vagas ocupadas é rejeitada; aumentar é aceito (a edição de lotação
   toma a trava do evento). Preço novo vale só para compras novas. Data no passado é rejeitada
   também na edição. O campo de preço aceita "150", "150,00" e "150.00". Ações feitas de uma página
   carregada antes funcionam (sem bloqueio por versão), exceto depois do cancelamento, que o backend
   recusa.
8. **Check-in no escopo do evento.** Código de outro evento é "Ingresso inválido para este evento",
   mesmo que seja válido lá. A ordem da lista da R10 é obrigatória. O código digitado passa por
   `trim`.
9. **Isolamento de organizador.** A página de gestão de evento alheio não exibe nenhum dado dele
   (nome, números, ingressos) — responda como se não existisse. Valide o dono no backend, em toda
   rota da área de organizador, inclusive as de ação (editar, publicar, cancelar, check-in, painel).
   Participante e visitante não acessam a área.
10. **Visibilidade.** Rascunho e cancelado não aparecem na vitrine nem na listagem da API, e a compra
    deles pela API responde `404` `event_not_available`. Publicado e esgotado aparece nas duas: na
    API com `availableSeats: 0`, na vitrine com "Ingressos esgotados" no lugar da compra.
11. **Vaga liberada na recusa.** Recusado sai das vagas ocupadas na hora em que o gateway responde.
12. **Textos e valores exatos.** Mensagens da R07 e da R10, rótulos de status, **rótulos do painel**
    ("Confirmados", "Pendentes", "Check-ins", "Vagas disponíveis", "Receita", "Estornados"), campos e
    códigos da API e dinheiro como "R$ 350,00" na interface (com espaço comum: o `Intl.NumberFormat`
    gera um espaço não separável) e `priceCents` inteiro na API.
13. **Erros da API de parceiros e o parser do Fastify (F04).** O Fastify interpreta o corpo JSON
    antes de rodar `preHandler`: um JSON malformado sem `X-Api-Key` viraria erro de corpo antes do
    `401`, invertendo a ordem do contrato (401 → 422 → 404 → 409). Verifique a chave num hook
    `onRequest` das rotas da API (roda antes do parse) e trate o erro de parse da rota de compra
    como `422` `{"error":"invalid_request"}`. Hoje o handler global (`src/app.ts`) responde `404`
    `not_found` para rota inexistente e, para outros 4xx em `/api`, mantém o status com
    `{"error":"invalid_request"}` — a F04 precisa garantir o `422` exato.

## 7. Requisitos de processo

### 7.1 PRD (`docs/PRD.md`)

- Pelo menos **5 features**, cada uma com ID (`F01`, `F02`…).
- **Toda feature tem os blocos Provides e Consumes**, mesmo vazios ("Nenhum"). Identidade, sessão e
  papel do organizador e do participante, a chave de parceiro e o serviço de compra entram nos blocos
  quando são o que passa pela aresta (a cópia local do `prd-writer` já exige isso).
- **Grafo de dependências** (tabela + Mermaid) e **waves**, com pelo menos uma wave de **duas ou mais
  features que não sejam de fundação** (será a wave paralela).
- Critérios de aceite por feature, com ID (`AC-F03-01`…).
- Bloco Cross-Feature Integration com **pelo menos um critério por dependência do grafo** —
  dependências de infraestrutura (autenticação) incluídas — com ID (`XF-01`…) e a aresta que cobre,
  `(F01 → F04)`. Cada um comprova que o que uma feature provê chega e funciona na que consome.
- **Cada regra R01 a R13 citada em pelo menos um critério**, entre parênteses: `(R05, R07)`.
- Seção **fora de escopo** (seção 7 do PRD), coerente com a seção 5.6 deste arquivo.
- **Cada verificação dos passos 1 a 17 do Fluxo do avaliador está coberta por um critério `AC` ou
  `XF`, com os mesmos valores** (5 s, 10 s, 30 s e 45 s, os números do painel, a página aberta antes
  do cancelamento, a rajada). As exigências do harness (seções 2 e 7.3) são critérios da F01.
- Features da mesma wave não dependem uma da outra. Comportamento que nasce do encontro de duas
  features (ex.: "Evento cancelado" no check-in) fica na feature posterior, com critério
  cross-feature.

### 7.2 Spec, plano e contrato por feature (`spec-writer`)

- Toda feature tem `spec.md` (decisões técnicas), `plan.md` (etapas) e `contract.md`.
- O contrato tem: pré-requisitos de ambiente (o `npm run up` e as contas da seed), gates por `id`,
  itens verificáveis por comando ou efeito observável (cada critério diz como verificar) e a tabela
  **PRD Traceability**, que liga cada critério da feature no PRD (`AC-…`) a pelo menos um item.
- **Cada critério cross-feature (`XF-…`) aparece na tabela de pelo menos um contrato** — o da feature
  que consome. O item que o verifica exercita a cadeia inteira, de ponta a ponta.

### 7.3 Harness mínimo (entregue pela F01)

- Os quatro comandos da seção 2, com as exigências da tabela.
- Seed: **dois organizadores e um participante**, idempotente; credenciais e chave de parceiro
  fixas, iguais às do README, antes e depois de `down`/`up`.
- Modo padrão com o gateway simulado e nenhuma chave real.
- Tudo que o `up` inicia roda em containers do projeto, para que o `down` encerre tudo. Sem host
  networking.
- Scripts do harness em Node (só módulos nativos) ou `sh` POSIX — nada de PowerShell nem de
  dependência npm para subir. Dependências com `npm ci`.
- Nada depende de arquivo não versionado: sem `.env` obrigatório (padrões no compose), sem passo
  manual. Arquivos gerados e `.tmp/` no `.gitignore`.
- `.gitattributes` definido na F01, **antes do primeiro relatório**: `* text=auto eol=lf` e
  `*.png binary` (o Windows converte para CRLF e quebra shell scripts no Linux). Depois disso, nunca
  rode `git add --renormalize`.
- Formatadores e linters ignoram `docs/**/avaliacoes/**` (`.prettierignore`, ignores do lint e de
  hooks): um `--write` ou `--fix` num relatório o altera.

### 7.4 Waves e a wave paralela

- Implementação por agentes, na ordem das waves do PRD.
- **Pelo menos uma wave de duas ou mais features é implementada em paralelo**: uma branch por feature
  (`feat/F<NN>-<nome>`), cada uma na sua worktree, criadas a partir da `main` atualizada:
  `git worktree add ../catraca-F<NN> -b feat/F<NN>-<nome> main`.
- Os implementadores rodam **ao mesmo tempo**: duas sessões do Claude Code, uma em cada worktree, ou
  subagentes em segundo plano lançados **nas worktrees já criadas** com o comando acima, com a
  instrução de trabalhar só naquele caminho. Não use o isolamento automático de worktree dos
  subagentes: ele cria uma branch com outro nome e pode apagar a worktree sozinho.
- A prova, verificada no GitHub, é: **o primeiro commit de cada PR da wave é anterior ao último
  commit dos outros PRs da wave.** Por isso: comece todas as features da wave antes de terminar
  qualquer uma; faça o primeiro commit de cada branch cedo; **não reescreva o histórico dessas
  branches** (sem rebase, sem amend, sem force-push). Para trazer a `main`, use `git merge main`.
- Cada feature da wave é avaliada na própria branch (relatório commitado na branch) antes do PR.
- Integração por **PR no GitHub** (`gh pr create`), um por feature, mergeado com
  `gh pr merge <n> --merge` (merge commit: sem squash e sem rebase, para que os commits avaliados
  continuem no histórico da `main`). Confira com `gh pr view <n> --json state,mergedAt`.
- Conflitos de merge são esperados (o `docs/progress.json` sempre conflita: mantenha a entrada de
  cada feature com os valores da sua branch). Depois do último merge: `npm run gates` na `main`; se
  a resolução de conflito mudou comportamento, nova avaliação na `main`.
- Os links dos PRs da wave paralela vão para o README. As branches podem ser apagadas depois do
  merge; os PRs continuam visíveis.
- Duas stacks ao mesmo tempo disputam portas: use portas diferentes por worktree (variáveis de
  ambiente) e informe `$WEB` e `$API` ao avaliador, ou suba uma stack de cada vez. Nunca derrube uma
  stack que você não subiu.

### 7.5 Avaliação independente (skill `evaluator`)

- **Quem implementou não avalia.** Cada avaliação roda num **contexto novo**: um subagente novo, de
  contexto vazio (tipo `general-purpose`, **nunca `fork`**, que herda a conversa), ou uma sessão
  nova. Nunca no contexto que planejou, implementou ou corrigiu a feature.
- O avaliador trabalha no diretório da branch avaliada (a worktree dela, ou a raiz na `main`); ele
  não troca de branch. O pedido é neutro e curto: só a feature, o caminho, a branch e os endereços,
  se não forem os padrões. Nada de "está pronto, só confirme" e nenhum resumo do que foi feito.
  Modelo de pedido:
  > Use a skill `evaluator` para avaliar a feature F<NN> deste repositório. Trabalhe só em
  > `<caminho da worktree ou da raiz>` (branch `<branch>`), contra `docs/F<NN>-<nome>/contract.md`.
  > Você não participou da implementação. Siga o AGENTS.md.
- **Cada avaliação gera um relatório novo** em `docs/F<NN>-<nome>/avaliacoes/<stamp>.md`, com:
  data, commit avaliado, ferramenta e modelo usados, o contexto em que rodou e **o veredito de
  cada item do contrato, com evidência** (saída de comando, resposta HTTP, screenshot). FAIL,
  PENDING e ABORTED também geram o `<stamp>.json` para a correção.
- **Um relatório commitado nunca é alterado, renomeado nem apagado** — por ninguém. Um engano num
  relatório se corrige com uma avaliação nova. Não faça amend, rebase nem squash de commits que
  contenham relatórios, não renomeie pastas de feature que tenham relatórios e não passe formatador
  neles. Conferência: `git log --format="%h %ad" --date=iso -- <relatório>` mostra um único commit.
- O avaliador sobe a stack com `npm run up` se ela estiver parada, cria os próprios dados (o banco
  local é descartável) e não altera código, testes, specs nem contratos.
- Item reprovado volta para correção (seção 7.6) e para uma nova avaliação, até que **o relatório mais
  recente da feature aprove todos os itens** (CLEAN).
- O relatório atesta a feature no commit avaliado. Se uma feature posterior mudar o comportamento de
  outra, quem pega a regressão é o Fluxo do avaliador rodado na `main` no fechamento (seção 4, passo 6).

### 7.6 Protocolo de correção

Roda num contexto que **não** avaliou a feature (a sessão do implementador ou um subagente
implementador novo), a partir do JSON da avaliação mais recente (o `.json` de mesmo nome do
`lastEvaluationReport` do `docs/progress.json`). Detalhes do roteamento:
`.claude/skills/evaluator/references/correction-routing.md`.

| `kind` da falha | Quem corrige |
|---|---|
| `gate`, `observable-criterion` | skill `fix-runner` (correção mínima de código, um commit) |
| `test` | a test-writer da suíte (`unit-test-writer`, `integration-test-writer` ou `e2e-test-writer`), depois a test-validator correspondente; commit do teste confirmado (`test(F<NN>): …`) |
| `contract` | `spec-writer` em modo de uma feature, corrigindo **só o `contract.md`** (tabela PRD Traceability e itens que faltam), com as respostas tiradas do PRD e da spec existentes; commit |

- Nunca edite nada em `avaliacoes/`, nunca escreva CLEAN/FAIL no `docs/progress.json` e nunca avalie
  a própria correção.
- Terminada a rodada, com tudo commitado, peça uma **nova avaliação a um contexto novo** (seção 7.5).

### 7.7 Estado do projeto (`docs/progress.json`)

Memória do projeto entre sessões; precisa bater com a realidade na entrega.

```json
{
  "config": { "maxFixAttempts": 5 },
  "features": {
    "F01": {
      "name": "<nome da feature no PRD>",
      "state": "NOT_STARTED | PENDING_EVALUATION | FAIL | PENDING | ABORTED | CLEAN",
      "status": "não iniciada | aguardando avaliação | em correção | bloqueada — decisão humana | concluída",
      "attempt": 0,
      "lastEvaluationReport": "docs/F01-<nome>/avaliacoes/<stamp>.md",
      "lastEvaluatedCommit": "<sha>",
      "updatedAt": "<ISO UTC>"
    }
  }
}
```

- Limite de tentativas: **N = 5** (`config.maxFixAttempts`).
- Quem escreve: `implement-feature` grava `PENDING_EVALUATION` / "aguardando avaliação"; o
  `evaluator` grava os demais estados e o caminho do relatório que acabou de escrever. As únicas
  exceções são a criação inicial do arquivo (seção 4, passo 3) e a resolução de conflito de merge,
  que preserva os valores de cada branch sem inventar estado.
- Na entrega: **todas as features com `state: "CLEAN"` e `status: "concluída"`**, e todo
  `lastEvaluationReport` aponta para um arquivo que existe e que é o relatório mais recente da
  feature.
- ABORTED (tentativas esgotadas) e PENDING pedem uma decisão humana: pare e pergunte ao usuário.

## 8. Gates e testes

- `npm run gates` → `scripts/runGate.mjs`: typecheck (se a stack tiver), lint, build e os testes
  automatizados, com as exigências da seção 2. Construídos pelo `gate-builder` dentro da F01; o
  `GATES.md` registra comandos, perfil de testes e política de dados.
- **Sem gate de design system e sem gate visual** (não há critério de design).
- Os testes cobrem as regras de domínio e os encontros entre features (seção 6), e **o teste de
  concorrência da R07 roda nos gates**, como descrito na seção 6, item 2 (uma rodada que passa uma
  vez não prova nada).
- Nos testes, os atrasos do gateway podem ser encurtados pela variável de ambiente da seção 5.4; o
  modo padrão continua igual ao brief.
- **Política de dados:** o banco local é descartável. Testes e avaliações criam os próprios dados
  (eventos, contas, compras) e não dependem de estado mutável da seed. Nunca altere as contas da seed.
- Recomendado: um script que execute o Fluxo do avaliador (passos 2 a 16 de `REGRAS_DESAFIO.md`)
  contra a stack no ar, para rodar ao final de cada wave e no fechamento. É o `npm run fluxo`
  (`scripts/fluxo-avaliador.mjs`; `--rajadas N` repete o passo 15 em N eventos novos).

## 9. Git, commits e PRs

- Branch padrão `main`. Repositório **público** no GitHub, um projeto por repositório.
- Mensagens no estilo `feat(F03): …`, `fix(F03): …`, `test(F03): …`, `chore(F03): …`, `docs: …`.
- Adicione arquivos pelo nome; nunca `git add -A` / `git add .`. Não pule hooks.
- Nunca commite segredos nem chaves reais (a chave de parceiro é de desenvolvimento e fica no README).
- Não reescreva histórico publicado, nem das branches da wave paralela, nem de commits com relatórios.
- PRs da wave paralela: um por feature, com descrição que liga a feature, o contrato e o relatório
  CLEAN mais recente; merge com `gh pr merge <n> --merge`.

## 10. Skills instaladas e adaptações locais

Copiadas de [dayvisonassis/sdd-skills](https://github.com/dayvisonassis/sdd-skills), commit
`ab0bc31dc4db28734d0504e5af37fc91829742cb`, para `.claude/skills/`. **O repositório de origem não é
alterado.** As mudanças existem só nestas cópias e cada arquivo alterado abre com uma nota "Local
adaptation — Catraca project".

| Skill | Uso aqui | Adaptação local |
|---|---|---|
| `prd-writer` | PRD | o brief responde à entrevista; Provides e Consumes em toda feature, autenticação incluída; IDs nos critérios; critério cross-feature por **aresta** do grafo; citação de R01–R13; conteúdo em pt-BR |
| `spec-writer` | spec, plano e contrato | tabela PRD Traceability; cada critério com forma de verificar; `npm run up` no ambiente (também no `references/contract-template.md`) |
| `gate-builder` | gates (dentro da F01) | sem gates de design e visual; gate de concorrência da R07 |
| `implement-feature` | implementação | sem etapa de design system; campo `status`; preserva `lastEvaluationReport`; nunca avalia o próprio trabalho |
| `evaluator` | avaliação independente | contexto novo obrigatório; relatório novo e imutável por avaliação; sem loop de correção (movido para `references/correction-routing.md`); cross-feature e rastreabilidade podem reprovar; banco descartável; sobe a stack com `npm run up`. Em `references/evaluation-report-schema.md`: JSON imutável por avaliação, com metadados e o `kind: contract` |
| `fix-runner` | correção de código | chamado pela sessão de correção, nunca pelo avaliador; lê o JSON da avaliação mais recente |
| `unit-test-*`, `integration-test-*` | testes e auditoria de testes | sem alteração |
| `e2e-test-*` | só se os gates tiverem suíte e2e | sem alteração |
| `playwright-cli` | navegador real (verificações e screenshots) | sem alteração |

Não instaladas, porque não servem a este desafio: `architecture-analyzer`, `deep-analyzer`,
`coupling-map`, `qa-preflight`, `design-system`, `handoff-writer`.

Skills de processo de outros pacotes (superpowers) são bem-vindas para worktrees
(`using-git-worktrees`), agentes em paralelo (`dispatching-parallel-agents`), depuração
(`systematic-debugging`) e verificação antes de declarar algo pronto
(`verification-before-completion`). **Não** use `brainstorming` nem `writing-plans` para as
features: o plano de cada feature é o `plan.md` do `spec-writer`.

## 11. Checklist de entrega (100%)

Endereços e credenciais (definidos na F01, iguais aos do README):

- `$WEB`: `http://localhost:3000` · `$API`: `http://localhost:3000` (mesma origem; `CATRACA_PORT` muda a porta)
- Organizador A: `organizador.a@catraca.local` · Organizador B: `organizador.b@catraca.local` ·
  Participante: `participante@catraca.local` — senha `catraca123` para os três
- Chave de parceiro (`X-Api-Key`): `catraca-parceiro-local`

**Ambiente e harness**
- [ ] Clone limpo + `npm run up` → produto acessível com a seed, sem outro passo.
- [ ] `npm run down` e `npm run up` de novo → sobe sem erro, seed inclusive; credenciais e chave funcionam.
- [ ] Depois do `down`: nenhuma porta do produto responde; nenhum container do projeto em `docker ps` (inclusive depois de rodar os gates).
- [ ] `npm run gates` passa na `main` e roda testes automatizados (o de concorrência incluído).
- [ ] Sobe e vende no modo simulado, sem chave de pagamento.
- [ ] `AGENTS.md` com os comandos e o mapa; `CLAUDE.md` aponta para ele.

**Produto** (cada item conferido pelo Fluxo do avaliador)
- [ ] Rascunho fora da vitrine e da API; publicado aparece (R02).
- [ ] Data no passado rejeitada (R01).
- [ ] Reduzir lotação abaixo das ocupadas é rejeitado; aumentar é aceito (R03).
- [ ] Compra na vitrine nasce pendente, confirma em até 5 s com final 0001 e aparece em "Meus ingressos" com evento, status e código (R06, R08, R09).
- [ ] Pendente ocupa vaga até o gateway; recusa libera (R05, R06, R08).
- [ ] Sem vaga: "Ingressos esgotados" na vitrine e `409` `sold_out` na API; o evento continua listado com `availableSeats: 0` (R07).
- [ ] Duas rodadas, cada uma em evento novo com lotação 5: 30 compras simultâneas → exatamente 5 `202` e 25 `409` (R07).
- [ ] Depois de cada rajada, em até 10 s, o painel mostra Confirmados 5 e Vagas disponíveis 0 (passo 15).
- [ ] Receita com o preço vigente em cada compra (R03, R12).
- [ ] Check-in com a mensagem exata de cada situação da R10.
- [ ] Evento cancelado sai da vitrine e da API, compra pela API dá `404` `event_not_available`, não pode ser editado (R11).
- [ ] Após cancelar: confirmados → estornados e pendentes → cancelados em até 10 s, e continuam assim depois da resposta do gateway (R11).
- [ ] Cada número do painel, com os rótulos exatos, bate com o estado dos ingressos (R12).
- [ ] Organizador não vê dados de evento alheio, nem pela lista nem pelo endereço direto; participante e visitante não acessam a área (R13).

**API de parceiros**
- [ ] As três rotas seguem o contrato fixo (campos, status HTTP, códigos de erro).
- [ ] Sem chave ou com chave errada: `401` `unauthorized` nas três rotas.
- [ ] Compras pela API contam na lotação, no painel, no check-in e no cancelamento.

**Especificação**
- [ ] PRD: ≥ 5 features com ID, Provides/Consumes em todas, grafo, waves (uma com ≥ 2 features), fora de escopo.
- [ ] Cada dependência do grafo tem ≥ 1 critério cross-feature.
- [ ] R01 a R13, cada uma citada em ≥ 1 critério.
- [ ] Cada feature tem spec, plano e contrato; o contrato mapeia cada critério da feature a ≥ 1 item.
- [ ] Cada critério cross-feature aparece no mapeamento de ≥ 1 contrato.

**Avaliação e estado**
- [ ] Cada feature tem ≥ 1 relatório com data, commit avaliado, ferramenta, modelo e veredito por item com evidência.
- [ ] O relatório mais recente de cada feature aprova todos os itens.
- [ ] Nenhum relatório foi alterado depois do commit que o criou (cada um aparece num único commit no `git log`).
- [ ] `docs/progress.json` lista todas as features como concluídas, com o caminho do relatório mais recente, e todos os caminhos existem.

**Paralelismo e entrega**
- [ ] Uma wave de ≥ 2 features implementada em branches separadas ao mesmo tempo; PRs mergeados e listados no README; o primeiro commit de cada PR é anterior ao último commit dos outros.
- [ ] README com todas as seções da seção 12.
- [ ] `AGENTS.md` atualizado: sem avisos de comandos pendentes, com endereços, credenciais e as pastas reais das features.
- [ ] Tudo na `main` de um repositório público no GitHub.
- [ ] Fluxo do avaliador (passos 1 a 18) executado contra a `main` a partir de um `git clone` do GitHub numa pasta vazia, seguindo só o README, sem falhas, depois do último commit; a rajada do passo 15 repetida várias vezes em eventos novos.

## 12. README final (seções obrigatórias)

O `README.md` é escrito no fechamento, **antes** da rodada final do Fluxo do avaliador, e precisa
ter:

1. **Como rodar:** pré-requisitos (Docker, Git, Node.js LTS) e os comandos de subir, derrubar e gates.
2. **Endereços:** `$WEB` (produto) e `$API` (API de parceiros), só a origem, sem `/api` e sem barra
   final.
3. **Credenciais:** organizador A, organizador B, participante da seed e chave de parceiro.
4. **Mapa dos artefatos:** PRD, a pasta de cada feature (spec, plano, contrato e relatórios), o
   arquivo de estado, o `AGENTS.md` e os **links dos PRs da wave paralela**.
5. **Decisões:** a stack e por quê; como a R07 foi garantida sob concorrência (e como foi provada);
   como a resposta assíncrona do gateway foi implementada; como a avaliação foi isolada do
   implementador.
6. **Regras de entrega:** um projeto por repositório; os PRs da wave paralela continuam visíveis no
   GitHub (as branches podem ser apagadas depois do merge).
