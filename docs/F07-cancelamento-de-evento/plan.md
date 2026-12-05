# Implementation Plan: F07. Cancelamento de evento

**Prerequisites:**
- F01 a F06 CLEAN e integradas na `main` (guarda de `/organizador`, página de gestão com a montagem
  única `renderManagementPage` e a trava `lockOwnedEvent`, recusa de editar e publicar evento cancelado,
  regra "à venda", serviço de compra e worker de pagamentos que só mudam ingresso pendente de evento não
  cancelado, API de parceiros, check-in com "Evento cancelado" e painel com "Estornados").
- Wave 6 só com a F07: implementação na `main` ou numa branch `feat/F07-cancelamento-de-evento`
  (`AGENTS.md`, seção 4).
- Mesmas ferramentas: Docker com Compose v2+ e Node.js ≥ 20 no host; Node 24 e Postgres 16 nos
  containers. Nenhuma dependência npm nova, nenhuma variável de ambiente nova, nenhuma migração.
- Leia `AGENTS.md` (seções 5.3 R05, R10, R11, R12 e R13, e 6 itens 3, 5, 7, 9, 10 e 12), o `GATES.md`
  e a spec desta feature antes de começar.

### Stage 1: Transação do cancelamento

**1. Regra e textos do cancelamento** - Criar a regra de quais eventos podem ser cancelados (só os publicados) e os textos da seção e das mensagens, com os textos do PRD exatos e os demais como a spec os define (seções 3 e 5 da spec).

**2. Escritas do cancelamento** - Implementar as três escritas da feature: o evento publicado passa a cancelado, os ingressos pendentes do evento passam a cancelados e os confirmados passam a estornados, cada uma registrando o instante da transação (seção 6 da spec).

**3. Serviço de cancelamento** - Implementar a operação única que, numa transação com a linha do evento do organizador travada, confere o dono e o estado, recusa o que não está publicado sem mudar nada e aplica as três escritas na ordem da spec, desfazendo tudo em caso de falha (seções 3, 5 e 6 da spec).

### Stage 2: Ação na página de gestão

**4. Seção "Cancelamento"** - Criar a seção da página de gestão nos três estados que a spec define (publicado, publicado em confirmação e cancelado), ausente em rascunho, com a confirmação feita por formulários comuns, sem caixa de diálogo do navegador nem script (seção 5 da spec).

**5. Montagem da gestão e aviso** - Incluir a seção de cancelamento depois do painel na montagem única da página de gestão, com a opção de abri-la em modo de confirmação, e acrescentar o aviso de evento cancelado aos avisos da gestão.

**6. Rotas da confirmação e da ação** - Criar a rota que mostra a confirmação na própria página de gestão e a rota que executa o cancelamento, com as respostas, os redirecionamentos e as recusas da spec, e registrá-las no app junto das demais rotas da área de organizador (seção 5 da spec).
