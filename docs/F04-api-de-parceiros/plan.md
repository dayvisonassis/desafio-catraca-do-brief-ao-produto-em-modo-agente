# Implementation Plan: F04. API de parceiros

**Prerequisites:**
- F01, F02 e F03 implementadas e CLEAN na `main` (chave de parceiro e `requirePartnerKey`, eventos e a
  regra "à venda", serviço único de compra, vagas, consulta de ingresso e worker de pagamentos).
- Mesmas ferramentas: Docker com Compose v2+ e Node.js ≥ 20 no host; Node 24 e Postgres 16 nos
  containers. Nenhuma dependência npm nova, nenhuma migração e nenhuma variável de ambiente nova.
- Wave 4, em paralelo com a F05: trabalhar só na worktree e na branch da F04
  (`feat/F04-api-de-parceiros`), mexendo apenas nos arquivos da seção 4 da spec. Não tocar
  `src/events/`, a página de gestão, `src/tickets/` nem as migrações (a F05 usa o `005`).
- Leia `AGENTS.md` (seções 5.5 e 6, itens 1, 2, 10 e 13), o `GATES.md` e a spec desta feature antes
  de começar.

### Stage 1: Regras puras da API

**1. Data com fuso** - Acrescentar ao módulo de datas a formatação do instante em ISO 8601 com o
deslocamento de São Paulo, no formato do exemplo do brief, conforme a seção 3 da spec.

**2. Corpo da compra** - Implementar a validação do corpo da compra pela API, reusando a regra de
e-mail da F01 e a de cartão da F03, com as decisões de tipo e normalização das premissas da spec.

**3. Formato das respostas** - Implementar a montagem de cada resposta do contrato fixo (evento,
compra aceita, ingresso) com exatamente os campos do brief, os corpos de erro e o mapeamento das
recusas do serviço de compra para os status HTTP da seção 5 da spec.

### Stage 2: Rotas da API

**4. Plugin da API de parceiros** - Criar o plugin encapsulado que confere a chave antes da leitura do
corpo, aceita só corpo JSON e converte erros de corpo e falhas inesperadas nas respostas da spec, sem
mudar o comportamento do resto do app.

**5. As três rotas** - Ligar a listagem às vagas da F03, a compra ao serviço único de compra pelo
canal da API e a consulta à busca de ingresso por id, respeitando a ordem de verificações do contrato.

**6. Montagem no app** - Registrar o plugin no app com o fator de atraso do gateway e atualizar o
comentário do módulo da chave para refletir onde ela passa a ser conferida.

### Stage 3: Prova da R07 pela API

**7. Prova da R07 nos gates** - Acrescentar aos gates a verificação por HTTP de 30 compras simultâneas
pela API num evento de lotação 5, repetida em eventos novos, e registrar no `GATES.md` que a prova da
R07 também passa pela API.
