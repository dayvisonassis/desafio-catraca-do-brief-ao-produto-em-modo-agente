# Catraca

Venda de ingressos para eventos pequenos — shows em bar, workshops e meetups. Organizadores criam e
operam os próprios eventos; participantes compram na vitrine; parceiros vendem pela API.

Projeto do desafio "Catraca: do brief ao produto em modo agente" (as regras estão em
[REGRAS_DESAFIO.md](REGRAS_DESAFIO.md)), construído por agentes em modo SDD.

> Este README nasce na F01 com como rodar, endereços e credenciais. As seções de mapa completo dos
> artefatos, links dos PRs da wave paralela e decisões são completadas no fechamento.

## Como rodar

**Pré-requisitos:** Docker (com Docker Compose v2 ou superior), Git e Node.js LTS. Nada mais
precisa ser instalado: o produto e os gates rodam em containers.

| Comando | O que faz |
|---|---|
| `npm run up` | Sobe tudo (Postgres, migrações, seed e app) e só termina com o produto respondendo |
| `npm run down` | Derruba tudo que o `up` iniciou (os dados do banco ficam guardados para a próxima subida) |
| `npm run gates` | Roda os gates — lint, typecheck, testes unitários e de integração — num ambiente Docker isolado, que se desfaz ao terminar |
| `npm run seed` | Roda a seed de novo (o `up` já roda; é idempotente) |

A partir de um clone limpo, `npm run up` é o único passo. Para usar outra porta no host:
`CATRACA_PORT=3100 npm run up`.

## Endereços

| Variável | Valor | O que é |
|---|---|---|
| `$WEB` | `http://localhost:3000` | O produto (vitrine, contas, área do organizador) |
| `$API` | `http://localhost:3000` | A API de parceiros (rotas em `/api/partner/...`) |

Os dois são a mesma origem (só esquema, host e porta, sem `/api` e sem barra final): por exemplo,
`curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"`.

## Credenciais

Criadas pela seed; continuam valendo depois de `npm run down` e `npm run up`.

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.local` | `catraca123` |
| Organizador B | `organizador.b@catraca.local` | `catraca123` |
| Participante | `participante@catraca.local` | `catraca123` |

**Chave de parceiro** (`$KEY`, cabeçalho `X-Api-Key`): `catraca-parceiro-local`

O modo padrão usa o gateway de pagamento simulado; nenhuma chave de pagamento é necessária.

## Mapa dos artefatos

| Artefato | Onde está |
|---|---|
| Regras do desafio | [REGRAS_DESAFIO.md](REGRAS_DESAFIO.md) |
| Porta de entrada dos agentes | [AGENTS.md](AGENTS.md) (o [CLAUDE.md](CLAUDE.md) aponta para ele) |
| PRD | [docs/PRD.md](docs/PRD.md) |
| Arquivo de estado | [docs/progress.json](docs/progress.json) |
| Roteiro de acompanhamento | [docs/ROTEIRO.md](docs/ROTEIRO.md) |
| Gates | [GATES.md](GATES.md) |
| F01 — spec, plano, contrato e relatórios | [docs/F01-fundacao-plataforma-harness-e-contas/](docs/F01-fundacao-plataforma-harness-e-contas/) |
