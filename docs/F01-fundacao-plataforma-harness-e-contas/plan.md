# Implementation Plan: F01. Fundação: plataforma, harness e contas

**Prerequisites:**
- Docker com Docker Compose v2 ou superior (aqui: Docker 29, Compose v5).
- Node.js ≥ 20 no host, só para os scripts do harness (aqui: Node 22.15).
- Imagens `node:24-alpine` e `postgres:16-alpine`.
- Nenhuma variável de ambiente obrigatória; `CATRACA_PORT` opcional (padrão 3000).
- Leia `AGENTS.md` (seções 2, 6, 7.3 e 8) e a spec desta feature antes de começar.

### Stage 1: Projeto e harness

**1. Base do repositório** - Criar o manifesto do projeto com os scripts de host e de container, o lockfile, a configuração do TypeScript para execução sem build, o lint e os arquivos de controle de versão e de contexto do Docker, conforme a seção 4 da spec. O `.gitattributes` entra neste primeiro commit, antes de qualquer relatório de avaliação.

**2. Imagem e stack de containers** - Criar a imagem única do app e o compose do produto com o Postgres (volume persistente, sem porta no host) e o app (porta configurável, healthchecks), sem nome de projeto nem de container fixos.

**3. Comandos do host** - Implementar os scripts de subir, derrubar e semear, que usam só módulos nativos do Node, esperam o produto ficar saudável, mostram endereços e credenciais e explicam falhas comuns como porta ocupada ou stack parada.

**4. Servidor mínimo** - Criar a entrada do processo, a montagem do app com os plugins, o health check, o layout HTML com o cabeçalho por papel e os tratadores de erro e de rota inexistente (HTML fora de `/api`, JSON dentro).

### Stage 2: Banco e seed

**5. Migrações** - Implementar o runner de migrações SQL idempotente e protegido contra execução concorrente, e a migração inicial de contas, sessões e chaves de parceiro descrita na seção 6 da spec.

**6. Seed** - Implementar a seed idempotente das três contas fixas e da chave de parceiro, executada pelo app na subida, depois das migrações, e pelo comando de seed.

### Stage 3: Contas e acesso

**7. Senhas e sessões** - Implementar o hash de senhas e as sessões persistidas com cookie, incluindo a resolução do usuário em toda requisição e a remoção da sessão no logout.

**8. Cadastro, login e logout** - Implementar as páginas e os formulários de cadastro de participante, login único com destino por papel e logout, com as mensagens de validação e de erro da seção 5 da spec.

**9. Guardas e páginas-base** - Implementar as guardas de acesso, o bloqueio de todo o prefixo da área de organizador e as páginas provisórias da vitrine, de "Meus eventos" e de "Meus ingressos" que as próximas features substituem.

**10. Chave de parceiro** - Implementar a verificação da chave de parceiro e o preHandler que responde `401` no formato do contrato fixo, pronto para a F04 montar nas rotas da API.

### Stage 4: Gates e documentação

**11. Gates** - Executar a skill `gate-builder` (greenfield, sem relatórios de análise) para construir os gates descritos na spec e na seção 8 do `AGENTS.md`: lint, typecheck e as suítes unitária e de integração, rodando num projeto compose isolado que se derruba sozinho, com o orquestrador em `scripts/runGate.mjs` e o `GATES.md` com o perfil de testes e a política de dados. O plano de gates é aprovado pelo usuário; sem ele disponível, aprove quando seguir a seção 8 do `AGENTS.md` e registre em `Deviations`.

**12. README e AGENTS.md** - Escrever o README inicial (como rodar, endereços, credenciais e chave de parceiro) e atualizar o `AGENTS.md`: remover o aviso de comandos não implementados e preencher endereços e credenciais na seção 11.

**13. Verificação do harness** - Conferir, a partir de um clone limpo numa pasta vazia, que a subida funciona sem nenhum outro passo, que a derrubada não deixa portas nem containers, que a nova subida mantém credenciais e chave e que os gates passam com a stack no ar e parada.
