# Implementation Plan: F02. Eventos e vitrine

**Prerequisites:**
- F01 implementada e CLEAN na `main`: stack (`npm run up`), sessões com papel, guarda de
  `/organizador`, contas da seed, gates (`npm run gates`).
- Mesmas ferramentas da F01: Docker com Compose v2+, Node.js ≥ 20 no host; Node 24 e Postgres 16 nos
  containers. Nenhuma dependência npm nova.
- Nenhuma variável de ambiente nova.
- Leia `AGENTS.md` (seções 5.3, 6 e 8), o `GATES.md` e a spec desta feature antes de começar.

### Stage 1: Modelo e regras do evento

**1. Migração de eventos** - Criar a migração da tabela de eventos com os estados, os limites de lotação e preço e os índices da seção 6 da spec, aplicada pelo runner da F01 na subida e nos gates.

**2. Datas e dinheiro** - Criar os utilitários de data no horário de São Paulo e de dinheiro em centavos descritos na seção 4 da spec, com os formatos de entrada e de exibição fixados pelo PRD, e a validação de formato de id.

**3. Validação do formulário de evento** - Implementar a validação dos cinco campos do evento com as mensagens exatas da seção 5 da spec, recebendo o instante atual para decidir se a data está no futuro.

**4. Repositório e serviço de eventos** - Implementar o acesso ao banco e as ações de criar, editar e publicar, com o dono conferido em toda consulta, a linha do evento travada na edição e na publicação, a recusa de evento cancelado e o ponto de validação da lotação que a F03 vai completar.

### Stage 2: Área do organizador

**5. Meus eventos e novo evento** - Substituir a página provisória de "Meus eventos" pela lista real dos eventos do organizador logado e criar a página e a ação de criação, que levam à gestão do evento recém-criado em rascunho.

**6. Página de gestão** - Criar a página de gestão de cada evento com o estado, o formulário de edição, a publicação no rascunho e o comportamento por estado da seção 5 da spec, montada por seções para que check-in, painel e cancelamento entrem depois, e com "Evento não encontrado" para evento alheio, inexistente ou com id inválido.

**7. Ações de editar e publicar** - Ligar os formulários da gestão às ações de edição e publicação, com redirecionamento e aviso no sucesso, re-renderização com mensagens no erro de campo e as respostas de recusa para evento alheio e cancelado.

### Stage 3: Vitrine pública

**8. Vitrine** - Substituir a vitrine provisória pela lista dos eventos à venda, na ordem da data de início, com nome, data, local e preço nos formatos do PRD.

**9. Página pública do evento** - Criar a página pública de cada evento à venda, com "Evento não encontrado" para rascunho, cancelado, inexistente ou id inválido, deixando o espaço para a área de compra da F03.

**10. Registro e limpeza** - Registrar as novas rotas no app, remover as páginas provisórias que elas substituem e ajustar o que da F01 esperava a rota de gestão inexistente, conforme a seção 4 da spec.
