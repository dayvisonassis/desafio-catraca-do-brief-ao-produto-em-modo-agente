// npm run fluxo [-- --rajadas N]
//
// Executa por HTTP, contra a stack no ar, os passos 2 a 16 do "Fluxo do avaliador" de
// REGRAS_DESAFIO.md, com os mesmos valores e prazos: 5 s, 10 s, 30 s e 45 s, os números do painel e
// as mensagens exatas. A interface é conferida pelo HTML das páginas (vitrine, página do evento,
// "Meus ingressos", página de gestão, painel e check-in); a API de parceiros, pelo JSON.
//
// - Endereços por variável de ambiente: WEB e API (só a origem; padrão http://localhost:3000) e a
//   chave de parceiro KEY (padrão catraca-parceiro-local).
// - Usa as contas da seed e cria os próprios dados: eventos novos com nome único (sufixo de data e
//   hora) e uma conta de participante nova, criada por POST /cadastro. O banco local é descartável.
// - --rajadas N (padrão 2) repete o passo 15 (30 compras simultâneas, lotação 5) em N eventos novos.
// - Imprime cada verificação como PASS ou FAIL, com o passo e o valor visto, e um resumo no fim. Sai
//   com código diferente de zero se alguma verificação falhar.
//
// Só módulos nativos do Node (>= 20) e o fetch global: roda num clone limpo, sem npm install. Leva
// uns 2 minutos, porque os passos 8 e 14 esperam 45 s pelos cartões lentos do gateway simulado.
import { randomBytes } from 'node:crypto';
import { setTimeout as dormir } from 'node:timers/promises';
import { parseArgs } from 'node:util';

// ---------------------------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------------------------

/** Origem sem barra final (o README define $WEB e $API assim). */
function origem(valor) {
  return (valor || 'http://localhost:3000').replace(/\/+$/, '');
}

const WEB = origem(process.env.WEB);
const API = origem(process.env.API);
const KEY = process.env.KEY || 'catraca-parceiro-local';

const SENHA_SEED = 'catraca123';
const CONTAS = {
  A: 'organizador.a@catraca.local',
  B: 'organizador.b@catraca.local',
  participante: 'participante@catraca.local',
};

const CARTAO = {
  aprovadoRapido: '4000000000000001',
  aprovadoLento: '4000000000000003',
  recusadoLento: '4000000000000004',
};

/** Textos exatos do brief (R07, R10) e as mensagens de recusa da interface. */
const MENSAGENS = {
  esgotado: 'Ingressos esgotados',
  dataPassada: 'A data de início precisa estar no futuro',
  lotacaoMenor: 'A lotação não pode ficar menor que as vagas ocupadas',
  edicaoCancelado: 'Evento cancelado não pode ser editado',
  entradaLiberada: 'Entrada liberada',
  jaUtilizado: 'Ingresso já utilizado',
  naoConfirmado: 'Ingresso não confirmado',
  invalido: 'Ingresso inválido para este evento',
  eventoCancelado: 'Evento cancelado',
};

const SEGUNDO = 1000;

let opcoes;
try {
  opcoes = parseArgs({
    options: { rajadas: { type: 'string', default: '2' }, ajuda: { type: 'boolean', short: 'h' } },
  }).values;
} catch (erro) {
  console.error(erro.message);
  process.exit(2);
}
if (opcoes.ajuda) {
  console.log('Uso: npm run fluxo [-- --rajadas N]   (variáveis WEB, API e KEY mudam endereços e chave)');
  process.exit(0);
}
const RAJADAS = Number(opcoes.rajadas);
if (!Number.isInteger(RAJADAS) || RAJADAS < 1) {
  console.error(`--rajadas precisa ser um inteiro maior ou igual a 1 (recebido: ${opcoes.rajadas})`);
  process.exit(2);
}

/** Sufixo único dos nomes desta execução: data e hora UTC mais 4 caracteres aleatórios. */
const SUFIXO = `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}-${randomBytes(2).toString('hex')}`;

// ---------------------------------------------------------------------------------------------
// Registro das verificações
// ---------------------------------------------------------------------------------------------

/** Falha de um pré-requisito: o resto do fluxo depende dele e não pode continuar. */
class FluxoInterrompido extends Error {}

const resultados = [];
let passoAtual = 'preparo';

function passo(numero, titulo) {
  passoAtual = numero;
  console.log(`\n=== Passo ${numero} — ${titulo} ===`);
}

function info(texto) {
  console.log(`     ${texto}`);
}

/** Registra e imprime uma verificação; devolve se passou. */
function verificar(descricao, ok, visto) {
  const passou = Boolean(ok);
  resultados.push({ passo: passoAtual, descricao, ok: passou, visto });
  console.log(`${passou ? 'PASS' : 'FAIL'} [passo ${passoAtual}] ${descricao} — visto: ${visto}`);
  return passou;
}

/** Como `verificar`, mas interrompe o fluxo se falhar (os passos seguintes dependem disto). */
function exigir(descricao, ok, visto) {
  if (!verificar(descricao, ok, visto)) {
    throw new FluxoInterrompido(`o passo ${passoAtual} não pode continuar sem: ${descricao}`);
  }
}

function segundos(ms) {
  return `${(ms / SEGUNDO).toFixed(2).replace('.', ',')} s`;
}

function presenca(presente) {
  return presente ? 'presente' : 'ausente';
}

/**
 * Repete `condicao` a cada `intervaloMs` até ela passar ou o prazo vencer. O tempo conta a partir
 * de `desde` e é medido depois de cada resposta (a leitura mais conservadora). Devolve se passou
 * dentro do prazo, o último valor visto e o tempo decorrido.
 */
async function aguardar(condicao, { desde, prazoMs, intervaloMs = 250 }) {
  for (;;) {
    const { ok, visto } = await condicao();
    const ms = Date.now() - desde;
    if (ok || ms >= prazoMs) return { ok: Boolean(ok) && ms <= prazoMs, visto, ms };
    await dormir(intervaloMs);
  }
}

/** Dorme até completar `ms` desde o instante `desde`. */
async function esperarAte(desde, ms) {
  const falta = desde + ms - Date.now();
  if (falta > 0) await dormir(falta);
}

// ---------------------------------------------------------------------------------------------
// Datas (a interface interpreta a data no horário de São Paulo, UTC−03:00)
// ---------------------------------------------------------------------------------------------

const FUSO_MS = 3 * 60 * 60 * SEGUNDO;

function dois(numero) {
  return String(numero).padStart(2, '0');
}

function partesEmSaoPaulo(ms) {
  const data = new Date(ms - FUSO_MS);
  return {
    ano: data.getUTCFullYear(),
    mes: data.getUTCMonth() + 1,
    dia: data.getUTCDate(),
    hora: data.getUTCHours(),
    minuto: data.getUTCMinutes(),
  };
}

/** Valor do campo "Data e hora de início" (`AAAA-MM-DDTHH:MM`) no mês seguinte, às 21:00. */
function inicioNoMesSeguinte() {
  const { ano, mes, dia } = partesEmSaoPaulo(Date.now());
  const proximoMes = mes === 12 ? 1 : mes + 1;
  const proximoAno = mes === 12 ? ano + 1 : ano;
  return `${proximoAno}-${dois(proximoMes)}-${dois(Math.min(dia, 28))}T21:00`;
}

/** A mesma hora de agora, ontem (24 h atrás). */
function inicioOntem() {
  const { ano, mes, dia, hora, minuto } = partesEmSaoPaulo(Date.now() - 24 * 60 * 60 * SEGUNDO);
  return `${ano}-${dois(mes)}-${dois(dia)}T${dois(hora)}:${dois(minuto)}`;
}

const INICIO = inicioNoMesSeguinte();

// ---------------------------------------------------------------------------------------------
// Leitura do HTML (marcações reais das páginas em src/)
// ---------------------------------------------------------------------------------------------

const ENTIDADES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

/** Desfaz o escape de HTML do produto (`src/lib/html.ts`). */
function texto(html) {
  return html.replace(/&(?:amp|lt|gt|quot|#39);/g, (entidade) => ENTIDADES[entidade]);
}

function tituloDaPagina(html) {
  return texto(/<h1>([^<]*)<\/h1>/.exec(html)?.[1] ?? '(sem título)');
}

/** "Rascunho", "Publicado" ou "Cancelado", na página de gestão. */
function estadoDoEvento(html) {
  return texto(/Estado: <strong class="status">([^<]*)<\/strong>/.exec(html)?.[1] ?? '(ausente)');
}

/** Os números do painel, pelo rótulo exato: `<dt>rótulo</dt><dd data-metric="…">valor</dd>`. */
function numerosDoPainel(html) {
  const numeros = new Map();
  for (const [, rotulo, valor] of html.matchAll(/<dt>([^<]*)<\/dt><dd data-metric="[^"]*">([^<]*)<\/dd>/g)) {
    numeros.set(texto(rotulo), texto(valor));
  }
  return numeros;
}

/** A mensagem em destaque da seção de check-in, depois de uma leitura. */
function resultadoDoCheckin(html) {
  return texto(/class="checkin-result"[^>]*><strong>([^<]*)<\/strong>/.exec(html)?.[1] ?? '');
}

/** Os ingressos de "Meus ingressos": evento, rótulo do status e código. */
function ingressosDaPagina(html) {
  return [...html.matchAll(/<li class="ticket">([\s\S]*?)<\/li>/g)].map(([, item]) => ({
    evento: texto(/<span class="event">([^<]*)<\/span>/.exec(item)?.[1] ?? ''),
    status: texto(/<span class="status">([^<]*)<\/span>/.exec(item)?.[1] ?? ''),
    codigo: texto(/<span class="code">([^<]*)<\/span>/.exec(item)?.[1] ?? ''),
  }));
}

/** Valor de um campo do formulário de edição (ex.: `lotacao`). */
function valorDoCampo(html, nome) {
  return texto(new RegExp(`name="${nome}"[^>]*value="([^"]*)"`).exec(html)?.[1] ?? '(ausente)');
}

/** O evento aparece na página: link para ele ou o nome. */
function mostraEvento(html, id, nome) {
  return html.includes(`/eventos/${id}"`) || texto(html).includes(nome);
}

// ---------------------------------------------------------------------------------------------
// HTTP: interface (com cookie de sessão) e API de parceiros
// ---------------------------------------------------------------------------------------------

const COOKIE_SESSAO = 'catraca_session';

/** Um "navegador" mínimo: guarda o cookie de sessão e não segue redirecionamentos sozinho. */
class Navegador {
  constructor(quem) {
    this.quem = quem;
    this.cookie = '';
  }

  async abrir(caminho, { metodo = 'GET', form } = {}) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    const resposta = await fetch(new URL(caminho, WEB), { method: metodo, headers, body, redirect: 'manual' });
    for (const linha of resposta.headers.getSetCookie()) {
      const [par = ''] = linha.split(';');
      const igual = par.indexOf('=');
      if (igual < 0 || par.slice(0, igual).trim() !== COOKIE_SESSAO) continue;
      const valor = par.slice(igual + 1).trim();
      this.cookie = valor ? `${COOKIE_SESSAO}=${valor}` : '';
    }
    return { status: resposta.status, local: resposta.headers.get('location') ?? '', html: await resposta.text() };
  }
}

/** Requisição à API de parceiros. `chave: null` omite o cabeçalho `X-Api-Key`. */
async function api(caminho, { metodo = 'GET', corpo, chave = KEY } = {}) {
  const headers = {};
  if (chave !== null) headers['x-api-key'] = chave;
  let body;
  if (corpo !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(corpo);
  }
  const resposta = await fetch(new URL(caminho, API), { method: metodo, headers, body, redirect: 'manual' });
  const bruto = await resposta.text();
  let json;
  try {
    json = JSON.parse(bruto);
  } catch {
    json = undefined;
  }
  return { status: resposta.status, json, bruto };
}

function caminhoDaCompra(eventId) {
  return `/api/partner/events/${encodeURIComponent(eventId)}/purchases`;
}

function comprarPelaApi(eventId, cardNumber, buyerEmail) {
  return api(caminhoDaCompra(eventId), { metodo: 'POST', corpo: { buyerEmail, cardNumber } });
}

function consultarIngresso(ticketId) {
  return api(`/api/partner/tickets/${encodeURIComponent(ticketId)}`);
}

async function statusNaApi(ticketId) {
  const resposta = await consultarIngresso(ticketId);
  return resposta.json?.status ?? `${resposta.status} ${resposta.bruto}`;
}

async function eventoNaApi(id) {
  const resposta = await api('/api/partner/events');
  return Array.isArray(resposta.json) ? resposta.json.find((evento) => evento.id === id) : undefined;
}

function chaves(objeto) {
  return objeto && typeof objeto === 'object' ? Object.keys(objeto).sort().join(',') : String(objeto);
}

function mesmoJson(recebido, esperado) {
  return JSON.stringify(recebido) === JSON.stringify(esperado);
}

const CHAVES_EVENTO = 'availableSeats,id,name,priceCents,startsAt';
const CHAVES_COMPRA = 'code,status,ticketId';
const CHAVES_INGRESSO = 'checkedIn,code,eventId,status,ticketId';
const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

// ---------------------------------------------------------------------------------------------
// Ações da interface
// ---------------------------------------------------------------------------------------------

async function entrar(quem, email) {
  const navegador = new Navegador(quem);
  const resposta = await navegador.abrir('/entrar', { metodo: 'POST', form: { email, senha: SENHA_SEED } });
  exigir(
    `${quem} entra com ${email}`,
    resposta.status === 303 && navegador.cookie !== '',
    `${resposta.status} → ${resposta.local || '(sem redirecionamento)'}`,
  );
  return navegador;
}

/** Campos do formulário de evento (nomes e local únicos desta execução). */
function dadosDoEvento(rotulo, lotacao, preco) {
  return { nome: `${rotulo} Fluxo ${SUFIXO}`, inicio: INICIO, local: `Palco ${rotulo} ${SUFIXO}`, lotacao: String(lotacao), preco };
}

async function criarEvento(navegador, dados) {
  const resposta = await navegador.abrir('/organizador/eventos', { metodo: 'POST', form: dados });
  const id = /^\/organizador\/eventos\/([^/?#]+)\?aviso=criado$/.exec(resposta.local)?.[1] ?? '';
  return { ...resposta, id };
}

async function criarEPublicar(navegador, dados, descricao) {
  const criado = await criarEvento(navegador, dados);
  exigir(`${descricao}: criado`, criado.status === 303 && criado.id, `${criado.status} → ${criado.local}`);
  const publicado = await navegador.abrir(`/organizador/eventos/${criado.id}/publicar`, { metodo: 'POST' });
  exigir(`${descricao}: publicado`, publicado.status === 303, `${publicado.status} → ${publicado.local}`);
  return criado.id;
}

function gestao(navegador, id) {
  return navegador.abrir(`/organizador/eventos/${id}`);
}

async function fazerCheckin(navegador, id, codigo) {
  const resposta = await navegador.abrir(`/organizador/eventos/${id}/checkin`, { metodo: 'POST', form: { codigo } });
  return { ...resposta, mensagem: resultadoDoCheckin(resposta.html) };
}

async function conferirCheckin(navegador, id, codigo, esperado, rotulo = codigo) {
  const resposta = await fazerCheckin(navegador, id, codigo);
  verificar(`check-in: ${rotulo} → "${esperado}"`, resposta.mensagem === esperado, `${resposta.status} "${resposta.mensagem}"`);
}

/** Abre a página de gestão e confere cada número do painel pelo rótulo exato (R12). */
async function conferirPainel(navegador, id, esperado) {
  const numeros = numerosDoPainel((await gestao(navegador, id)).html);
  for (const [rotulo, valor] of Object.entries(esperado)) {
    const visto = numeros.get(rotulo);
    verificar(`painel: ${rotulo} ${valor}`, visto === valor, `${rotulo} ${visto ?? '(ausente)'}`);
  }
}

/** Compra pela API e espera o ingresso ficar `confirmed` em até 5 s depois da resposta (cartão 0001). */
async function comprarEConfirmar(eventId, buyerEmail, rotulo) {
  const compra = await comprarPelaApi(eventId, CARTAO.aprovadoRapido, buyerEmail);
  const depois = Date.now();
  exigir(
    `compra de ${rotulo} pela API com ${CARTAO.aprovadoRapido} → 202 pending`,
    compra.status === 202 && compra.json?.status === 'pending' && chaves(compra.json) === CHAVES_COMPRA,
    `${compra.status} ${compra.bruto}`,
  );
  const confirmado = await aguardar(
    async () => {
      const status = await statusNaApi(compra.json.ticketId);
      return { ok: status === 'confirmed', visto: status };
    },
    { desde: depois, prazoMs: 5 * SEGUNDO },
  );
  verificar(`${rotulo} confirmed em até 5 s`, confirmado.ok, `${confirmado.visto} em ${segundos(confirmado.ms)}`);
  return compra.json;
}

// ---------------------------------------------------------------------------------------------
// O fluxo
// ---------------------------------------------------------------------------------------------

async function fluxo() {
  passo('preparo', 'stack no ar');
  let saude;
  try {
    saude = await fetch(new URL('/healthz', WEB));
  } catch (erro) {
    exigir('o produto responde em $WEB/healthz', false, `sem conexão (${erro.cause?.code ?? erro.message}); suba a stack com npm run up`);
  }
  exigir('o produto responde em $WEB/healthz', saude.status === 200, `${saude.status} ${await saude.text()}`);

  const visitante = new Navegador('visitante');

  // ---- Passo 2 -------------------------------------------------------------------------------
  passo('2', 'E1 em rascunho fica fora da vitrine e da API (R02)');
  const A = await entrar('organizador A', CONTAS.A);
  const e1 = dadosDoEvento('E1', 2, '100,00');
  const criadoE1 = await criarEvento(A, e1);
  exigir(
    `A cria E1 (lotação 2, R$ 100,00, início ${e1.inicio}) sem publicar`,
    criadoE1.status === 303 && criadoE1.id,
    `${criadoE1.status} → ${criadoE1.local}`,
  );
  const E1 = criadoE1.id;
  const estadoE1 = estadoDoEvento((await gestao(A, E1)).html);
  verificar('E1 nasce como rascunho', estadoE1 === 'Rascunho', `estado "${estadoE1}"`);
  const vitrine2 = await visitante.abrir('/');
  verificar(
    'deslogado, a vitrine não mostra E1',
    vitrine2.status === 200 && !mostraEvento(vitrine2.html, E1, e1.nome),
    `${vitrine2.status}, E1 ${presenca(mostraEvento(vitrine2.html, E1, e1.nome))}`,
  );
  const lista2 = await api('/api/partner/events');
  const naLista2 = Array.isArray(lista2.json) && lista2.json.some((evento) => evento.id === E1);
  verificar(
    'a listagem da API não mostra E1',
    lista2.status === 200 && Array.isArray(lista2.json) && !naLista2,
    `${lista2.status}, ${Array.isArray(lista2.json) ? `array com ${lista2.json.length} eventos` : lista2.bruto}, E1 ${presenca(naLista2)}`,
  );

  // ---- Passo 3 -------------------------------------------------------------------------------
  passo('3', 'data de início no passado é rejeitada (R01)');
  const ontem = { ...dadosDoEvento('Ontem', 2, '100,00'), inicio: inicioOntem() };
  const tentativa3 = await criarEvento(A, ontem);
  verificar(
    `criar evento com a data de ontem (${ontem.inicio}) é rejeitado`,
    tentativa3.status !== 303 && texto(tentativa3.html).includes(MENSAGENS.dataPassada),
    `${tentativa3.status}${tentativa3.local ? ` → ${tentativa3.local}` : ''}, mensagem ${presenca(texto(tentativa3.html).includes(MENSAGENS.dataPassada))}`,
  );
  const meusEventos3 = await A.abrir('/organizador');
  verificar(
    'o evento com data de ontem não foi criado',
    meusEventos3.status === 200 && !texto(meusEventos3.html).includes(ontem.nome),
    `${meusEventos3.status}, "${ontem.nome}" ${presenca(texto(meusEventos3.html).includes(ontem.nome))} em "Meus eventos"`,
  );

  // ---- Passo 4 -------------------------------------------------------------------------------
  passo('4', 'E1 publicado aparece na vitrine e na API (R02)');
  const publicado4 = await A.abrir(`/organizador/eventos/${E1}/publicar`, { metodo: 'POST' });
  exigir('A publica E1', publicado4.status === 303, `${publicado4.status} → ${publicado4.local}`);
  const vitrine4 = await visitante.abrir('/');
  verificar(
    'deslogado, a vitrine mostra E1',
    vitrine4.status === 200 && mostraEvento(vitrine4.html, E1, e1.nome),
    `${vitrine4.status}, E1 ${presenca(mostraEvento(vitrine4.html, E1, e1.nome))}`,
  );
  const item4 = await eventoNaApi(E1);
  verificar(
    'a listagem da API mostra E1 com availableSeats 2 e priceCents 10000',
    item4?.availableSeats === 2 && item4?.priceCents === 10000,
    item4 ? `availableSeats ${item4.availableSeats}, priceCents ${item4.priceCents}` : 'E1 ausente',
  );
  verificar(
    'o item da listagem tem exatamente id, name, startsAt, priceCents e availableSeats (startsAt em ISO 8601 com fuso)',
    chaves(item4) === CHAVES_EVENTO && typeof item4.id === 'string' && ISO_COM_FUSO.test(item4.startsAt),
    item4 ? `${JSON.stringify(item4)}` : 'E1 ausente',
  );

  // ---- Passo 5 -------------------------------------------------------------------------------
  passo('5', 'compra na vitrine: pendente e confirmada em até 5 s (R06, R08, R09)');
  const P = new Navegador('participante novo');
  const emailP = `participante.fluxo.${SUFIXO}@example.com`;
  const cadastro = await P.abrir('/cadastro', {
    metodo: 'POST',
    form: { nome: `Participante Fluxo ${SUFIXO}`, email: emailP, senha: 'fluxo-123' },
  });
  exigir(
    `conta de participante nova criada pela interface (${emailP})`,
    cadastro.status === 303 && P.cookie !== '',
    `${cadastro.status} → ${cadastro.local}`,
  );
  const pagina5 = await P.abrir(`/eventos/${E1}`);
  exigir(
    'a página de E1 na vitrine oferece a compra ao participante',
    pagina5.status === 200 && pagina5.html.includes(`action="/eventos/${E1}/comprar"`),
    `${pagina5.status}, formulário de compra ${presenca(pagina5.html.includes(`action="/eventos/${E1}/comprar"`))}`,
  );
  const compra5 = await P.abrir(`/eventos/${E1}/comprar`, { metodo: 'POST', form: { cartao: CARTAO.aprovadoRapido } });
  const depois5 = Date.now();
  exigir(
    `compra de E1 na vitrine com o cartão ${CARTAO.aprovadoRapido}`,
    compra5.status === 303 && compra5.local.startsWith('/meus-ingressos'),
    `${compra5.status} → ${compra5.local}`,
  );
  const lerIngressoE1 = async () => {
    const pagina = await P.abrir('/meus-ingressos');
    return ingressosDaPagina(pagina.html).find((ingresso) => ingresso.evento === e1.nome);
  };
  const primeiraLeitura = await lerIngressoE1();
  verificar(
    '"Meus ingressos" mostra o ingresso de E1 pendente',
    primeiraLeitura?.status === 'pendente',
    primeiraLeitura ? `status "${primeiraLeitura.status}" aos ${segundos(Date.now() - depois5)}` : 'ingresso de E1 ausente',
  );
  verificar(
    '"Meus ingressos" mostra o evento, o status e o código',
    primeiraLeitura && primeiraLeitura.evento === e1.nome && primeiraLeitura.status && /^[A-Z0-9]{8}$/.test(primeiraLeitura.codigo),
    primeiraLeitura ? `evento "${primeiraLeitura.evento}", status "${primeiraLeitura.status}", código ${primeiraLeitura.codigo}` : 'ausente',
  );
  const C1 = primeiraLeitura?.codigo ?? '';
  const confirmado5 = await aguardar(
    async () => {
      const ingresso = await lerIngressoE1();
      return { ok: ingresso?.status === 'confirmado', visto: ingresso?.status ?? '(ausente)' };
    },
    { desde: depois5, prazoMs: 5 * SEGUNDO },
  );
  verificar(
    'recarregando "Meus ingressos", o ingresso fica confirmado em até 5 s',
    confirmado5.ok,
    `"${confirmado5.visto}" em ${segundos(confirmado5.ms)}`,
  );
  exigir('código C1 anotado', C1 !== '', `C1 = ${C1 || '(vazio)'}`);

  // ---- Passo 6 -------------------------------------------------------------------------------
  passo('6', 'compra pela API com cartão lento recusado ocupa vaga (R05, R06)');
  const antes6 = Date.now();
  const compra6 = await comprarPelaApi(E1, CARTAO.recusadoLento, 't2@example.com');
  const depois6 = Date.now();
  exigir(
    `compra de E1 pela API com ${CARTAO.recusadoLento} → 202 com exatamente ticketId, code e status pending`,
    compra6.status === 202 && compra6.json?.status === 'pending' && chaves(compra6.json) === CHAVES_COMPRA,
    `${compra6.status} ${compra6.bruto}`,
  );
  const T2 = compra6.json.ticketId;
  const C2 = compra6.json.code;
  const item6 = await eventoNaApi(E1);
  verificar(
    'a listagem passa a mostrar E1 com availableSeats 0',
    item6?.availableSeats === 0,
    item6 ? `availableSeats ${item6.availableSeats}` : 'E1 ausente',
  );

  // ---- Passo 7 -------------------------------------------------------------------------------
  passo('7', 'sem vaga: 409 sold_out na API e "Ingressos esgotados" na vitrine (R07)');
  const compra7 = await comprarPelaApi(E1, CARTAO.aprovadoRapido, 't7@example.com');
  const decorrido7 = Date.now() - antes6;
  verificar(
    `antes de 30 s do passo 6, compra de E1 pela API com ${CARTAO.aprovadoRapido} → 409 sold_out`,
    compra7.status === 409 && mesmoJson(compra7.json, { error: 'sold_out' }) && decorrido7 < 30 * SEGUNDO,
    `${compra7.status} ${compra7.bruto} aos ${segundos(decorrido7)}`,
  );
  const pagina7 = await P.abrir(`/eventos/${E1}`);
  const esgotado7 = texto(pagina7.html).includes(MENSAGENS.esgotado);
  const formulario7 = pagina7.html.includes(`/eventos/${E1}/comprar`);
  verificar(
    'a vitrine exibe "Ingressos esgotados" para o participante do passo 5, no lugar da compra',
    pagina7.status === 200 && esgotado7 && !formulario7 && Date.now() - antes6 < 30 * SEGUNDO,
    `${pagina7.status}, "Ingressos esgotados" ${presenca(esgotado7)}, formulário de compra ${presenca(formulario7)}, aos ${segundos(Date.now() - antes6)}`,
  );
  const tentativa7 = await P.abrir(`/eventos/${E1}/comprar`, { metodo: 'POST', form: { cartao: CARTAO.aprovadoRapido } });
  verificar(
    'a tentativa de compra na vitrine responde "Ingressos esgotados"',
    tentativa7.status === 409 && texto(tentativa7.html).includes(MENSAGENS.esgotado),
    `${tentativa7.status}, "Ingressos esgotados" ${presenca(texto(tentativa7.html).includes(MENSAGENS.esgotado))}`,
  );

  // ---- Passo 8 -------------------------------------------------------------------------------
  passo('8', 'a recusa do gateway libera a vaga (R08); T3 confirma em até 5 s');
  info('aguardando 45 s desde o passo 6 (cartão final 0004: recusado entre 30 e 40 s)...');
  // Leituras de T2 enquanto espera: as que terminam antes de 30 s da compra precisam ver `pending`.
  const antesDe30 = [];
  while (Date.now() - depois6 < 45 * SEGUNDO) {
    const status = await statusNaApi(T2);
    const ms = Date.now() - antes6;
    if (ms < 30 * SEGUNDO) antesDe30.push(status);
    await dormir(Math.min(SEGUNDO, Math.max(0, depois6 + 45 * SEGUNDO - Date.now())));
  }
  const fora = antesDe30.filter((status) => status !== 'pending');
  verificar(
    'T2 continua pending antes de 30 s (cartão lento)',
    antesDe30.length > 0 && fora.length === 0,
    `${antesDe30.length} leituras antes de 30 s, ${fora.length ? `fora de pending: ${[...new Set(fora)].join(', ')}` : 'todas pending'}`,
  );
  const consulta8 = await consultarIngresso(T2);
  const esperado8 = { ticketId: T2, code: C2, eventId: E1, status: 'declined', checkedIn: false };
  verificar(
    'passados 45 s do passo 6, GET /api/partner/tickets/$T2 → 200 declined, com exatamente os campos do contrato',
    consulta8.status === 200 && chaves(consulta8.json) === CHAVES_INGRESSO && mesmoJson({ ...esperado8, ...consulta8.json }, esperado8),
    `${consulta8.status} ${consulta8.bruto} aos ${segundos(Date.now() - depois6)}`,
  );
  const item8 = await eventoNaApi(E1);
  verificar('E1 volta a ter availableSeats 1', item8?.availableSeats === 1, item8 ? `availableSeats ${item8.availableSeats}` : 'E1 ausente');
  const T3 = await comprarEConfirmar(E1, 't3@example.com', 'T3 (E1)');

  // ---- Passo 9 -------------------------------------------------------------------------------
  passo('9', 'lotação e preço depois de publicar; receita pelo preço de cada compra (R03, R12)');
  const reduzir = await A.abrir(`/organizador/eventos/${E1}/editar`, { metodo: 'POST', form: { ...e1, lotacao: '1' } });
  verificar(
    'reduzir a lotação de E1 para 1 é rejeitado',
    reduzir.status !== 303 && texto(reduzir.html).includes(MENSAGENS.lotacaoMenor),
    `${reduzir.status}, mensagem ${presenca(texto(reduzir.html).includes(MENSAGENS.lotacaoMenor))}`,
  );
  const lotacao9 = valorDoCampo((await gestao(A, E1)).html, 'lotacao');
  verificar('a lotação de E1 continua 2 depois da recusa', lotacao9 === '2', `lotação ${lotacao9}`);
  const salvar = await A.abrir(`/organizador/eventos/${E1}/editar`, {
    metodo: 'POST',
    form: { ...e1, preco: '150,00', lotacao: '3' },
  });
  verificar(
    'mudar o preço para R$ 150,00 e a lotação para 3 é aceito',
    salvar.status === 303 && salvar.local.endsWith('?aviso=salvo'),
    `${salvar.status} → ${salvar.local}`,
  );
  const item9 = await eventoNaApi(E1);
  verificar(
    'a listagem mostra E1 com priceCents 15000 e availableSeats 1',
    item9?.priceCents === 15000 && item9?.availableSeats === 1,
    item9 ? `priceCents ${item9.priceCents}, availableSeats ${item9.availableSeats}` : 'E1 ausente',
  );
  const T4 = await comprarEConfirmar(E1, 't4@example.com', 'T4 (E1)');
  await conferirPainel(A, E1, {
    Confirmados: '3',
    Pendentes: '0',
    'Check-ins': '0',
    'Vagas disponíveis': '0',
    Receita: 'R$ 350,00',
    Estornados: '0',
  });

  // ---- Passo 10 ------------------------------------------------------------------------------
  passo('10', 'check-in de E1 com a mensagem exata de cada situação (R10)');
  await conferirCheckin(A, E1, C1, MENSAGENS.entradaLiberada, `C1 (${C1})`);
  await conferirCheckin(A, E1, C1, MENSAGENS.jaUtilizado, `C1 de novo (${C1})`);
  await conferirCheckin(A, E1, C2, MENSAGENS.naoConfirmado, `C2 (${C2})`);
  await conferirCheckin(A, E1, 'ZZZZZZZZ', MENSAGENS.invalido);
  await conferirPainel(A, E1, { 'Check-ins': '1' });
  const enderecoE1 = `/organizador/eventos/${E1}`;
  info(`endereço da página de gestão de E1: ${WEB}${enderecoE1}`);

  // ---- Passo 11 ------------------------------------------------------------------------------
  passo('11', 'isolamento entre organizadores e da área de organizador (R13)');
  const marcasDeE1 = [e1.nome, e1.local, C1, C2, T3.code, T4.code];
  const dadosDeE1 = (html) => {
    const legivel = texto(html);
    const achados = marcasDeE1.filter((marca) => legivel.includes(marca));
    if (html.includes('data-metric=')) achados.push('números do painel');
    if (html.includes('name="codigo"')) achados.push('campo de check-in');
    return achados;
  };
  // A área de organizador recusa (404, 403 ou o login); a página de login em si responde 200.
  const conferirSemDados = (descricao, resposta, { recusa = true } = {}) => {
    const achados = dadosDeE1(resposta.html);
    verificar(
      descricao,
      (!recusa || resposta.status !== 200) && achados.length === 0,
      `${resposta.status} "${tituloDaPagina(resposta.html)}"${resposta.local ? ` → ${resposta.local}` : ''}, dados de E1: ${achados.length ? achados.join(', ') : 'nenhum'}`,
    );
  };

  const B = await entrar('organizador B', CONTAS.B);
  const lista11 = await B.abrir('/organizador');
  verificar(
    'a lista de eventos de B não mostra E1',
    lista11.status === 200 && !mostraEvento(lista11.html, E1, e1.nome),
    `${lista11.status}, E1 ${presenca(mostraEvento(lista11.html, E1, e1.nome))}`,
  );
  conferirSemDados('B abre o endereço da gestão de E1 e não vê nenhum dado de E1', await B.abrir(enderecoE1));

  const e2 = dadosDoEvento('E2', 1, '20,00');
  await criarEPublicar(B, e2, 'B cria e publica E2 (lotação 1, R$ 20,00)');
  const lista11Api = await api('/api/partner/events');
  const itemE2 = Array.isArray(lista11Api.json) ? lista11Api.json.find((evento) => evento.name === e2.nome) : undefined;
  exigir('id de E2 encontrado na listagem da API', itemE2 && typeof itemE2.id === 'string', itemE2 ? `id ${itemE2.id}` : 'E2 ausente');
  const compra11 = await comprarPelaApi(itemE2.id, CARTAO.aprovadoRapido, 't-e2@example.com');
  exigir(
    `compra de E2 pela API com ${CARTAO.aprovadoRapido} → 202`,
    compra11.status === 202 && compra11.json?.status === 'pending',
    `${compra11.status} ${compra11.bruto}`,
  );
  const C3 = compra11.json.code;

  const participanteSeed = await entrar('participante da seed', CONTAS.participante);
  conferirSemDados('o participante da seed abre o endereço da gestão de E1 e não vê nenhum dado de E1', await participanteSeed.abrir(enderecoE1));
  const deslogado11 = await new Navegador('visitante').abrir(enderecoE1);
  conferirSemDados('deslogado, o endereço da gestão de E1 não exibe nenhum dado de E1', deslogado11);
  if (deslogado11.local) {
    conferirSemDados('deslogado, a página para onde o endereço leva não exibe nenhum dado de E1', await visitante.abrir(deslogado11.local), {
      recusa: false,
    });
  }
  await conferirCheckin(A, E1, C3, MENSAGENS.invalido, `de volta como A, C3 (${C3}, de E2) no check-in de E1`);

  // ---- Passo 12 ------------------------------------------------------------------------------
  passo('12', 'E3: cancelar com T5 pendente e T6 confirmado, pela página aberta antes (R11)');
  const e3 = dadosDoEvento('E3', 5, '50,00');
  const E3 = await criarEPublicar(A, e3, 'A cria e publica E3 (lotação 5, R$ 50,00)');
  const paginaAberta = await gestao(A, E3);
  const acaoCancelar = /<form method="get" action="([^"#]*\/cancelar)[^"]*"/.exec(paginaAberta.html)?.[1];
  exigir('a página de gestão de E3, aberta agora, oferece "Cancelar evento"', acaoCancelar, acaoCancelar ?? 'botão ausente');

  const antes12 = Date.now();
  const compraT5 = await comprarPelaApi(E3, CARTAO.aprovadoLento, 't5@example.com');
  const depoisT5 = Date.now();
  exigir(
    `compra de E3 pela API com ${CARTAO.aprovadoLento} (T5) → 202 pending`,
    compraT5.status === 202 && compraT5.json?.status === 'pending',
    `${compraT5.status} ${compraT5.bruto}`,
  );
  const T5 = compraT5.json.ticketId;
  const T6 = await comprarEConfirmar(E3, 't6@example.com', 'T6 (E3)');
  const C6 = T6.code;
  const statusT5 = await statusNaApi(T5);
  verificar('T5 continua pending antes do cancelamento', statusT5 === 'pending', `T5 ${statusT5} aos ${segundos(Date.now() - antes12)}`);

  // Cancelamento pelos formulários da página carregada antes das compras: confirmação e ação.
  const confirmacao = await A.abrir(acaoCancelar);
  const acaoConfirmar = /<form method="post" action="([^"]*\/cancelar)"/.exec(confirmacao.html)?.[1];
  exigir('"Cancelar evento" abre a confirmação na página de gestão', confirmacao.status === 200 && acaoConfirmar, `${confirmacao.status}, ${acaoConfirmar ?? 'confirmação ausente'}`);
  const cancelamento = await A.abrir(acaoConfirmar, { metodo: 'POST' });
  const depoisCancelamento = Date.now();
  verificar(
    'E3 cancelado antes de completar 30 s da compra de T5',
    cancelamento.status === 303 && depoisCancelamento - antes12 < 30 * SEGUNDO,
    `${cancelamento.status} → ${cancelamento.local}, aos ${segundos(depoisCancelamento - antes12)} da compra de T5`,
  );

  // ---- Passo 13 ------------------------------------------------------------------------------
  passo('13', 'E3 cancelado sai da vitrine e da API; estornos e cancelamentos em até 10 s (R11)');
  const vitrine13 = await visitante.abrir('/');
  verificar(
    'E3 sai da vitrine',
    vitrine13.status === 200 && !mostraEvento(vitrine13.html, E3, e3.nome),
    `vitrine ${vitrine13.status}, E3 ${presenca(mostraEvento(vitrine13.html, E3, e3.nome))}`,
  );
  const publica13 = await visitante.abrir(`/eventos/${E3}`);
  verificar('a página pública de E3 não está mais disponível', publica13.status === 404, `${publica13.status} "${tituloDaPagina(publica13.html)}"`);
  const lista13 = await api('/api/partner/events');
  const naLista13 = Array.isArray(lista13.json) && lista13.json.some((evento) => evento.id === E3);
  verificar('E3 sai da listagem da API', lista13.status === 200 && Array.isArray(lista13.json) && !naLista13, `${lista13.status}, E3 ${presenca(naLista13)}`);
  const compra13 = await comprarPelaApi(E3, CARTAO.aprovadoRapido, 't-e3@example.com');
  verificar(
    'compra de E3 pela API → 404 event_not_available',
    compra13.status === 404 && mesmoJson(compra13.json, { error: 'event_not_available' }),
    `${compra13.status} ${compra13.bruto}`,
  );
  const estornos = await aguardar(
    async () => {
      const [t6, t5] = [await statusNaApi(T6.ticketId), await statusNaApi(T5)];
      return { ok: t6 === 'refunded' && t5 === 'cancelled', visto: `T6 ${t6}, T5 ${t5}` };
    },
    { desde: depoisCancelamento, prazoMs: 10 * SEGUNDO },
  );
  verificar('em até 10 s, T6 refunded e T5 cancelled', estornos.ok, `${estornos.visto} em ${segundos(estornos.ms)}`);
  const gestao13 = await gestao(A, E3);
  const formEditar = gestao13.html.includes(`action="/organizador/eventos/${E3}/editar"`);
  const formPublicar = gestao13.html.includes(`action="/organizador/eventos/${E3}/publicar"`);
  verificar(
    'a página de gestão de E3 não permite editar (nem republicar) o evento',
    gestao13.status === 200 && estadoDoEvento(gestao13.html) === 'Cancelado' && !formEditar && !formPublicar,
    `${gestao13.status}, estado "${estadoDoEvento(gestao13.html)}", formulário de edição ${presenca(formEditar)}, botão Publicar ${presenca(formPublicar)}`,
  );
  const editar13 = await A.abrir(`/organizador/eventos/${E3}/editar`, {
    metodo: 'POST',
    form: { ...e3, nome: `${e3.nome} editado`, lotacao: '10' },
  });
  const republicar13 = await A.abrir(`/organizador/eventos/${E3}/publicar`, { metodo: 'POST' });
  const depois13 = await gestao(A, E3);
  verificar(
    'o backend recusa editar e republicar E3 (enviados da página aberta antes)',
    editar13.status !== 303 &&
      texto(editar13.html).includes(MENSAGENS.edicaoCancelado) &&
      republicar13.status !== 303 &&
      tituloDaPagina(depois13.html) === e3.nome &&
      estadoDoEvento(depois13.html) === 'Cancelado',
    `editar ${editar13.status}, publicar ${republicar13.status}${republicar13.local ? ` → ${republicar13.local}` : ''}; depois: "${tituloDaPagina(depois13.html)}", estado "${estadoDoEvento(depois13.html)}"`,
  );

  // ---- Passo 14 ------------------------------------------------------------------------------
  passo('14', 'resposta tardia do gateway não muda nada; check-in e painel de E3 (R10, R11, R12)');
  info('aguardando 45 s desde a compra de T5 (cartão final 0003: aprovado entre 30 e 40 s)...');
  await esperarAte(depoisT5, 45 * SEGUNDO);
  const t5Final = await statusNaApi(T5);
  const t6Final = await statusNaApi(T6.ticketId);
  verificar(
    'passados 45 s da compra de T5, T5 continua cancelled (e T6 refunded)',
    t5Final === 'cancelled' && t6Final === 'refunded',
    `T5 ${t5Final}, T6 ${t6Final} aos ${segundos(Date.now() - depoisT5)}`,
  );
  const checkin14 = await fazerCheckin(A, E3, C6);
  const noLugarDoCampo = !checkin14.html.includes('name="codigo"') && texto(checkin14.html).includes(MENSAGENS.eventoCancelado);
  verificar(
    `no check-in de E3, C6 (${C6}) resulta em "Evento cancelado"`,
    checkin14.mensagem === MENSAGENS.eventoCancelado || noLugarDoCampo,
    `${checkin14.status} "${checkin14.mensagem || (noLugarDoCampo ? 'Evento cancelado no lugar do campo' : '')}"`,
  );
  await conferirPainel(A, E3, {
    Confirmados: '0',
    Pendentes: '0',
    'Check-ins': '0',
    'Vagas disponíveis': '0',
    Receita: 'R$ 0,00',
    Estornados: '1',
  });

  // ---- Passo 15 ------------------------------------------------------------------------------
  passo('15', `rajadas: 30 compras simultâneas pela API em ${RAJADAS} eventos novos de lotação 5 (R07)`);
  for (let rodada = 1; rodada <= RAJADAS; rodada += 1) {
    const rotulo = `E${3 + rodada}`;
    const dados = dadosDoEvento(rotulo, 5, '10,00');
    const id = await criarEPublicar(A, dados, `A cria e publica ${rotulo} (lotação 5, R$ 10,00)`);
    const respostas = await Promise.all(
      Array.from({ length: 30 }, (_, indice) => comprarPelaApi(id, CARTAO.aprovadoRapido, `carga${indice + 1}@example.com`)),
    );
    const fimDaRajada = Date.now();
    const contagem = new Map();
    for (const resposta of respostas) contagem.set(resposta.status, (contagem.get(resposta.status) ?? 0) + 1);
    const resumoDaRajada = [...contagem.entries()]
      .sort(([a], [b]) => a - b)
      .map(([status, quantas]) => `${quantas} × ${status}`)
      .join(', ');
    verificar(
      `${rotulo}: exatamente 5 respostas 202 e 25 respostas 409`,
      contagem.get(202) === 5 && contagem.get(409) === 25 && contagem.size === 2,
      resumoDaRajada,
    );
    const corposErrados = respostas.filter(
      (resposta) =>
        !(resposta.status === 202 && resposta.json?.status === 'pending' && chaves(resposta.json) === CHAVES_COMPRA) &&
        !(resposta.status === 409 && mesmoJson(resposta.json, { error: 'sold_out' })),
    );
    verificar(
      `${rotulo}: cada 202 é pending e cada 409 é sold_out`,
      corposErrados.length === 0,
      corposErrados.length ? corposErrados.slice(0, 3).map((resposta) => `${resposta.status} ${resposta.bruto}`).join(' | ') : 'todos os corpos conforme o contrato',
    );
    const painel15 = await aguardar(
      async () => {
        const numeros = numerosDoPainel((await gestao(A, id)).html);
        const [confirmados, vagas] = [numeros.get('Confirmados'), numeros.get('Vagas disponíveis')];
        return { ok: confirmados === '5' && vagas === '0', visto: `Confirmados ${confirmados}, Vagas disponíveis ${vagas}` };
      },
      { desde: fimDaRajada, prazoMs: 10 * SEGUNDO },
    );
    verificar(`${rotulo}: em até 10 s, o painel mostra Confirmados 5 e Vagas disponíveis 0`, painel15.ok, `${painel15.visto} em ${segundos(painel15.ms)}`);
  }

  // ---- Passo 16 ------------------------------------------------------------------------------
  passo('16', 'API: 401 sem chave ou com chave errada, 422 e 404 do contrato');
  const rotas = [
    { nome: 'GET /api/partner/events', caminho: '/api/partner/events' },
    {
      nome: 'POST /api/partner/events/{id}/purchases',
      caminho: caminhoDaCompra(E1),
      metodo: 'POST',
      corpo: { buyerEmail: 'sem.chave@example.com', cardNumber: CARTAO.aprovadoRapido },
    },
    { nome: 'GET /api/partner/tickets/{id}', caminho: `/api/partner/tickets/${encodeURIComponent(T3.ticketId)}` },
  ];
  for (const rota of rotas) {
    for (const [como, chave] of [
      ['sem o cabeçalho', null],
      ['com chave errada', `chave-errada-${SUFIXO}`],
    ]) {
      const resposta = await api(rota.caminho, { metodo: rota.metodo, corpo: rota.corpo, chave });
      verificar(
        `${rota.nome} ${como} → 401 unauthorized`,
        resposta.status === 401 && mesmoJson(resposta.json, { error: 'unauthorized' }),
        `${resposta.status} ${resposta.bruto}`,
      );
    }
  }
  const invalida = await comprarPelaApi(E1, '123', 'cartao.curto@example.com');
  verificar(
    'compra com "cardNumber":"123" → 422 invalid_request',
    invalida.status === 422 && mesmoJson(invalida.json, { error: 'invalid_request' }),
    `${invalida.status} ${invalida.bruto}`,
  );
  const inexistente = await consultarIngresso('tkt_zzzzzzzzzzzzzzzz');
  verificar(
    'consulta de ticketId inexistente → 404 ticket_not_found',
    inexistente.status === 404 && mesmoJson(inexistente.json, { error: 'ticket_not_found' }),
    `${inexistente.status} ${inexistente.bruto}`,
  );
}

// ---------------------------------------------------------------------------------------------
// Execução e resumo
// ---------------------------------------------------------------------------------------------

console.log('Fluxo do avaliador (REGRAS_DESAFIO.md, passos 2 a 16)');
console.log(`  $WEB ${WEB}   $API ${API}   $KEY ${KEY}`);
console.log(`  rajadas do passo 15: ${RAJADAS}   sufixo dos nomes: ${SUFIXO}`);

const inicio = Date.now();
let interrupcao = '';
try {
  await fluxo();
} catch (erro) {
  if (erro instanceof FluxoInterrompido) {
    interrupcao = erro.message;
  } else {
    const causa = erro?.cause ? ` (${erro.cause.code ?? erro.cause.message ?? erro.cause})` : '';
    verificar('execução sem erro inesperado', false, `${erro instanceof Error ? erro.message : String(erro)}${causa}`);
    interrupcao = `erro inesperado no passo ${passoAtual}`;
  }
}

const falhas = resultados.filter((resultado) => !resultado.ok);
console.log('\n=== Resumo ===');
console.log(
  `${resultados.length} verificações: ${resultados.length - falhas.length} PASS, ${falhas.length} FAIL (em ${segundos(Date.now() - inicio)})`,
);
for (const falha of falhas) console.log(`  FAIL [passo ${falha.passo}] ${falha.descricao} — visto: ${falha.visto}`);
if (interrupcao) console.log(`Fluxo interrompido: ${interrupcao}.`);
if (falhas.length === 0 && !interrupcao) console.log('Todos os passos de 2 a 16 passaram.');

process.exit(falhas.length > 0 || interrupcao ? 1 : 0);
