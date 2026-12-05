# Implementation Plan: F03. Compra de ingressos e gateway simulado

**Prerequisites:**
- F01 e F02 implementadas e CLEAN na `main` (stack, sessões e guardas, eventos com a trava de edição e
  o ponto `capacityEditError`, vitrine e página pública com pontos de extensão).
- Mesmas ferramentas: Docker com Compose v2+, Node.js ≥ 20 no host; Node 24 e Postgres 16 nos
  containers. Nenhuma dependência npm nova.
- Variável nova `CATRACA_GATEWAY_DELAY_FACTOR`: definida só no comando do gate `test-integration`;
  nunca no `docker-compose.yml`, nem em `.env`, nem no `up`.
- Leia `AGENTS.md` (seções 5.3, 5.4, 6 e 8), o `GATES.md` e a spec desta feature antes de começar.

### Stage 1: Modelo, regras e vagas

**1. Migração de ingressos e pagamentos** - Criar a migração das tabelas de ingressos e de pagamentos, com o código único, os estados, o canal, o preço pago, o campo de check-in e os índices da seção 6 da spec.

**2. Regras puras da compra** - Implementar o gerador do código do ingresso, a validação do cartão e a decisão do gateway simulado (resultado e prazo pelo final do cartão, com o fator de atraso), conforme a seção 3 da spec.

**3. Configuração do fator de atraso** - Ler o fator de atraso do gateway da variável de ambiente, com padrão que mantém os tempos do brief e recusa de valores inválidos ao subir.

**4. Vagas ocupadas e disponíveis** - Implementar o cálculo de vagas ocupadas e disponíveis (R05), as listagens "à venda" com as vagas numa só consulta e o ponto de validação da lotação na edição do evento, que passa a recusar lotação menor que as ocupadas com a mensagem da spec.

### Stage 2: Serviço de compra e gateway

**5. Serviço único de compra** - Implementar o repositório de ingressos e pagamentos e o serviço de compra numa transação que trava a linha do evento, na ordem de recusas da spec, deixando-o pronto para a F04 chamar pelo canal da API.

**6. Worker de pagamentos** - Implementar o processamento dos pagamentos vencidos, cada um numa transação que trava o evento e só muda ingresso pendente de evento não cancelado, e ligá-lo ao ciclo de vida do app para começar ao subir e parar ao fechar.

**7. Comando dos gates** - Com o `gate-builder`, fazer o gate de integração rodar com o fator de atraso encurtado e documentar no `GATES.md` a variável, onde ela é definida e a prova da R07 na suíte de integração.

**8. Prova automatizada da R07** - Acrescentar aos gates a verificação por HTTP de 30 compras simultâneas num evento de lotação 5, repetida em eventos novos, contra o app real e o Postgres dos gates.

### Stage 3: Telas da compra

**9. Área de compra e vitrine** - Mostrar na página pública as vagas disponíveis e a área de compra por papel (entrar para comprar, formulário do cartão, aviso para organizador, "Ingressos esgotados") e marcar na vitrine os eventos esgotados.

**10. Ação de comprar** - Ligar o formulário da página pública ao serviço de compra, com o redirecionamento a "Meus ingressos" no sucesso e as respostas de recusa da seção 5 da spec.

**11. Meus ingressos** - Substituir a página provisória pela lista real dos ingressos do usuário logado, com evento, data, rótulo do status, código e valor pago, e o aviso da compra registrada.
