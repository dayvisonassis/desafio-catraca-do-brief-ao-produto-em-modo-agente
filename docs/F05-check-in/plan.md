# Implementation Plan: F05. Check-in

**Prerequisites:**
- F01, F02 e F03 CLEAN na `main` (guarda de `/organizador`, eventos com a trava do dono e o ponto de
  extensão `sections` da página de gestão, ingressos com código único, status e o campo `checked_in`,
  worker do gateway).
- Wave 4 em paralelo com a F04: a F05 roda na própria branch e worktree, criadas a partir da `main`
  atualizada (`AGENTS.md`, seção 7.4); primeiro commit cedo, sem rebase, amend nem force-push.
- Mesmas ferramentas: Docker com Compose v2+ e Node.js ≥ 20 no host; Node 24 e Postgres 16 nos
  containers. Nenhuma dependência npm nova, nenhuma variável de ambiente nova, nenhuma migração.
- Não tocar `src/partner/`, o tratamento de erros de `/api` nem o `GATES.md` (área da F04 e fonte de
  conflito); em `src/app.ts`, só o `import` e o registro das rotas (spec, seção 3, "Coordenação com a
  F04").
- Um teste da F02 que exige "nenhum formulário" na gestão de evento cancelado passa a admitir o
  formulário de check-in (spec, seção 4, "Testes existentes").
- Leia `AGENTS.md` (seções 5.3 R10, 6 itens 3, 5, 8 e 9, e 7.4), o `GATES.md` e a spec desta feature
  antes de começar.

### Stage 1: Regra e serviço do check-in

**1. Regras do check-in** - Criar as regras puras do check-in: os textos exatos da R10 e o do código vazio, a normalização do código digitado e a decisão que devolve a primeira situação verdadeira da lista da R10, conforme as seções 3 e 5 da spec.

**2. Ingressos do evento para o check-in** - Implementar a busca do ingresso pelo código restrita ao evento da página, travando a linha, e a gravação do check-in que só acontece em ingresso confirmado ainda sem check-in (seção 6 da spec).

**3. Serviço de check-in** - Implementar o serviço que, numa transação com a trava do evento do organizador dono, recusa evento alheio, trata o código vazio, aplica a decisão da R10 e registra a entrada de forma atômica, devolvendo o resultado para a página.

### Stage 2: Página de gestão e rotas

**4. Montagem da página de gestão** - Criar o ponto único que monta a página de gestão com as seções das features (check-in agora; painel e cancelamento depois, nessa ordem) e fazer todas as respostas da área de eventos que mostram a gestão passarem por ele.

**5. Seção "Check-in"** - Criar a seção com o campo "Código do ingresso", o botão "Registrar entrada" e o resultado em destaque logo abaixo do campo, que volta limpo depois de cada leitura, presente em qualquer estado do evento (seção 5 da spec).

**6. Rotas do check-in** - Ligar a ação de registrar entrada ao serviço, respondendo a própria página de gestão com o resultado e "Evento não encontrado" para evento alheio, acrescentar o endereço que leva de volta à gestão e registrar as rotas no app com a menor mudança possível (seção 5 da spec).
