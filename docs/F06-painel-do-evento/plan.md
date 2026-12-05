# Implementation Plan: F06. Painel do evento

**Prerequisites:**
- F01 a F05 CLEAN e integradas na `main` (guarda de `/organizador`, página de gestão com a montagem
  única `renderManagementPage`, ingressos com status, preço pago e `checked_in`, cálculo de vagas da
  R05, `formatBRL`, API de parceiros e check-in).
- Wave 5 só com a F06: implementação na `main` ou numa branch `feat/F06-painel-do-evento` (`AGENTS.md`,
  seção 4).
- Mesmas ferramentas: Docker com Compose v2+ e Node.js ≥ 20 no host; Node 24 e Postgres 16 nos
  containers. Nenhuma dependência npm nova, nenhuma variável de ambiente nova, nenhuma migração, nenhuma
  rota nova.
- Leia `AGENTS.md` (seções 5.3 R03, R05 e R12, e 6 itens 1, 6, 9 e 12), o `GATES.md` e a spec desta
  feature antes de começar; a spec (seção 4) também lista a linha nova do `GATES.md`.

### Stage 1: Números do painel

**1. Regras do painel** - Criar as regras puras do painel: o título, os seis rótulos exatos da R12 na ordem fixa e o cálculo dos seis valores exibidos a partir das contagens do evento, com as vagas pela regra da R05 já existente e a receita no formato de dinheiro da interface (seções 3 e 5 da spec).

**2. Consulta agregada do painel** - Implementar a leitura que devolve, numa só consulta ao banco, a lotação, o estado do evento e as contagens de ingressos do evento do organizador dono, sem nenhuma consulta por ingresso (seção 6 da spec).

### Stage 2: Seção na página de gestão

**3. Seção "Painel"** - Criar a seção com o título "Painel" e os seis rótulos com os números ao lado, na marcação estável que a spec define, e estender o estilo comum para os números ficarem ao lado dos rótulos (seção 5 da spec).

**4. Montagem na página de gestão** - Fazer a montagem única da página de gestão ler o painel do evento do organizador da sessão e incluir a seção logo depois da seção de check-in, para que toda resposta que mostra a gestão (consulta, check-in e recusas de edição e publicação) traga o painel atualizado.
