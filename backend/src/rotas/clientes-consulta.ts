import type { FastifyInstance } from 'fastify';
import { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { exigirPermissao } from '../lib/permissao';
import { gerarXlsx } from '../lib/xlsx';

/**
 * Consulta de clientes (tela "pessoa", Buscar cliente), exportação em Excel e
 * dashboard de produção (tela "dashboard"). Só leitura.
 *
 * Situação do cliente: a da view app.vw_pessoa_situacao (regra no banco):
 * apolice_vigente = Ativo, apolice_encerrada = Inativo, sem regra = ainda não é cliente.
 */

const TAMANHO_PAGINA = 50;
const LIMITE_EXPORTACAO = 50000;

/** Filtro de situação pela REGRA (o nome do status pode ser renomeado). */
const SITUACOES: Record<string, Prisma.Sql> = {
  ativo: Prisma.sql`v.regra = 'apolice_vigente'`,
  inativo: Prisma.sql`v.regra = 'apolice_encerrada'`,
  sem: Prisma.sql`v.regra IS NULL`,
};

/**
 * Agrupamentos do dashboard ("Ver por"): rótulo e chave a partir de a (apólice), p (pessoa).
 * chave = o valor que o clique na linha manda para a lista (ver condicaoDrill).
 */
export const AGRUPAMENTOS: Record<string, { titulo: string; rotulo: Prisma.Sql; chave: Prisma.Sql; join: Prisma.Sql }> = {
  seguradora: { titulo: 'Seguradora', rotulo: Prisma.sql`s.nome::text`, chave: Prisma.sql`s.id::text`, join: Prisma.sql`JOIN app.seguradora s ON s.id = a.seguradora_id` },
  ramo: { titulo: 'Ramo', rotulo: Prisma.sql`r.nome::text`, chave: Prisma.sql`r.id::text`, join: Prisma.sql`JOIN app.ramo r ON r.id = a.ramo_id` },
  grupo: { titulo: 'Grupo de produção', rotulo: Prisma.sql`g.nome::text`, chave: Prisma.sql`g.id::text`, join: Prisma.sql`JOIN app.grupo_producao g ON g.id = a.grupo_producao_id` },
  // Canal de venda e unidade (usuário, 10/11/2026: padronização do grupo do Quiver)
  canal: {
    titulo: 'Canal de venda',
    rotulo: Prisma.sql`coalesce(cv.nome::text, 'Sem canal')`,
    chave: Prisma.sql`coalesce(cv.id::text, 'n')`,
    join: Prisma.sql`LEFT JOIN app.canal_venda cv ON cv.id = a.canal_venda_id`,
  },
  // Local do canal: loja (Teleport/Concessionária) ou PA da Credi (usuário, 10/11/2026)
  unidade: {
    titulo: 'Local (loja / PA)',
    rotulo: Prisma.sql`coalesce(cv.nome::text || ' · ' || coalesce(lj.nome::text, pa.nome::text), cv.nome::text || ' · sem local', 'Sem canal')`,
    chave: Prisma.sql`coalesce('l' || lj.id, 'p' || pa.id, 'c' || cv.id, 'n')`,
    join: Prisma.sql`LEFT JOIN app.canal_venda cv ON cv.id = a.canal_venda_id LEFT JOIN app.loja lj ON lj.id = a.loja_id LEFT JOIN app.pa_credi pa ON pa.id = a.pa_credi_id`,
  },
  // Grupo de ORIGEM do cliente (usuário, 11/11/2026: Escritório, Loja, Credi, Diretoria 1, Diretoria 2).
  // A loja / PA de cada apólice fica em "Local (loja / PA)".
  origem: {
    titulo: 'Grupo de origem',
    rotulo: Prisma.sql`og.nome::text`,
    chave: Prisma.sql`og.id::text`,
    join: Prisma.sql`JOIN app.grupo_cliente og ON og.id = p.grupo_cliente_id`,
  },
  corretor: {
    titulo: 'Produtor',
    rotulo: Prisma.sql`coalesce(f.nome, fl.nome || ' (loja)', a.corretor_origem, 'Sem produtor')`,
    chave: Prisma.sql`coalesce('f' || f.id, 'l' || fl.id, 'o:' || a.corretor_origem, 'n')`,
    join: Prisma.sql`LEFT JOIN app.funcionario f ON f.id = a.funcionario_id LEFT JOIN app.produtor_loja fl ON fl.id = a.produtor_loja_id`,
  },
};

/**
 * Apólice que conta na produção: ramos marcados "Conta na produção = não"
 * (cartões C6, Porto...) ficam fora de todas as contagens (usuário, 09/11/2026).
 */
export const CONTA_PRODUCAO = Prisma.sql`NOT EXISTS (SELECT 1 FROM app.ramo rx WHERE rx.id = a.ramo_id AND NOT rx.conta_producao)`;

/**
 * Período da PRODUÇÃO (usuário, 11/11/2026: filtro de mês e ano no dashboard): "AAAA-MM" (mês),
 * "AAAA" (ano inteiro) ou um período móvel até hoje, inclusive (usuário, 11/11/2026):
 * "30d" = últimos 30 dias, "6m" = últimos 6 meses (mesmo dia de 6 meses atrás + 1),
 * "12m" = últimos 12 meses (365 dias). Produção do período = apólices com início de vigência nele.
 */
export function periodoValido(p: unknown): { de: string; ate: string; texto: string } | null {
  const s = String(p ?? '');
  if (s === '30d' || s === '6m' || s === '12m') {
    // "Hoje" no fuso de São Paulo; conta em UTC só para somar dias sem horário de verão.
    const hoje = new Date(`${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })}T00:00:00Z`);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const dia = (d: number) => new Date(hoje.getTime() + d * 86_400_000);
    let de: Date;
    if (s === '30d') de = dia(-29);
    else if (s === '12m') de = dia(-364);
    else {
      de = new Date(hoje);
      de.setUTCMonth(de.getUTCMonth() - 6);
      // 31/08 menos 6 meses vira 03/03 no JS: volta para o último dia do mês certo.
      if (de.getUTCDate() !== hoje.getUTCDate()) de.setUTCDate(0);
      de = new Date(de.getTime() + 86_400_000);
    }
    return { de: iso(de), ate: iso(dia(1)), texto: s };
  }
  let m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) {
    const ano = Number(m[1]), mes = Number(m[2]);
    if (mes < 1 || mes > 12) return null;
    const prox = mes === 12 ? `${ano + 1}-01-01` : `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
    return { de: `${s}-01`, ate: prox, texto: s };
  }
  m = /^(\d{4})$/.exec(s);
  if (m) return { de: `${s}-01-01`, ate: `${Number(s) + 1}-01-01`, texto: s };
  // Ciclo da corretora (usuário, 12/11/2026: período do dashboard de produção): "c2026" = dez/2025 a nov/2026.
  m = /^c(\d{4})$/.exec(s);
  if (m) return { de: `${Number(m[1]) - 1}-12-01`, ate: `${m[1]}-12-01`, texto: s };
  return null;
}

/**
 * O mesmo período UM ANO ANTES, para o "Ano passado" dos cards (usuário, 12/11/2026). Período em
 * andamento (termina depois de hoje) compara até o MESMO DIA: o atual vai até hoje e o anterior até
 * o mesmo dia do ano passado. Devolve os dois já cortados.
 */
export function comAnoAnterior(p: { de: string; ate: string }): { atual: { de: string; ate: string }; anterior: { de: string; ate: string } } {
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const amanha = new Date(Date.parse(`${hoje}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const ate = p.ate > amanha ? amanha : p.ate;
  const menos1 = (iso: string) => {
    const d = `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
    return d.endsWith('02-29') ? d.replace('02-29', '03-01') : d;
  };
  return { atual: { de: p.de, ate }, anterior: { de: menos1(p.de), ate: menos1(ate) } };
}
const noPeriodo = (p: { de: string; ate: string }) => Prisma.sql`a.inicio_vigencia >= ${p.de}::date AND a.inicio_vigencia < ${p.ate}::date`;

/** Apólice cancelada: status cujo nome começa com "Cancel" (não há efeito próprio de cancelada). */
export const CANCELADA = Prisma.sql`a.status_apolice_id IN (SELECT sx.id FROM app.status_apolice sx WHERE sx.nome::text ILIKE 'cancel%')`;

/** Recortes válidos do card clicado: "t<id>" = tipo de seguro, "c" = canceladas, "k" = cartões. */
const recorteValido = (r: unknown): string => {
  const s = String(r ?? '');
  return /^t\d+$/.test(s) || s === 'c' || s === 'k' ? s : '';
};

/**
 * Apólices da PRODUÇÃO do período no recorte do card (usuário, 11/11/2026, igual à conta da gestora):
 * a produção NÃO conta as canceladas nem os cartões (ramos "Conta na produção = não"); os dois
 * aparecem só nos seus cards. Sem recorte = produção; "t<id>" = produção daquele tipo de seguro;
 * "c" = canceladas (fora os cartões); "k" = cartões não cancelados.
 */
function apolicesDoRecorte(p: { de: string; ate: string }, r: unknown): Prisma.Sql {
  const s = recorteValido(r);
  if (s === 'c') return Prisma.sql`${noPeriodo(p)} AND ${CONTA_PRODUCAO} AND ${CANCELADA}`;
  if (s === 'k') return Prisma.sql`${noPeriodo(p)} AND NOT ${CONTA_PRODUCAO} AND NOT ${CANCELADA}`;
  const producao = Prisma.sql`${noPeriodo(p)} AND ${CONTA_PRODUCAO} AND NOT ${CANCELADA}`;
  return s ? Prisma.sql`${producao} AND a.tipo_seguro_id = ${Number(s.slice(1))}` : producao;
}

const inteiro = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Filtro vindo do dashboard (verPor + valor = a linha clicada). O cliente
 * precisa ter apólice VIGENTE daquele agrupamento, o mesmo critério da tabela
 * do dashboard, para os números baterem. Devolve a condição sobre a apólice "a".
 */
function condicaoDrill(verPor: string | undefined, valor: string | undefined): Prisma.Sql | null {
  if (!verPor || !valor) return null;
  const id = inteiro(valor);
  switch (verPor) {
    case 'seguradora':
      return id ? Prisma.sql`a.seguradora_id = ${id}` : null;
    case 'ramo':
      return id ? Prisma.sql`a.ramo_id = ${id}` : null;
    case 'grupo':
      return id ? Prisma.sql`a.grupo_producao_id = ${id}` : null;
    case 'canal':
      if (valor === 'n') return Prisma.sql`a.canal_venda_id IS NULL`;
      return id ? Prisma.sql`a.canal_venda_id = ${id}` : null;
    case 'unidade': {
      if (valor === 'n') return Prisma.sql`a.canal_venda_id IS NULL`;
      const lj = /^l(\d+)$/.exec(valor);
      if (lj) return Prisma.sql`a.loja_id = ${Number(lj[1])}`;
      const pa = /^p(\d+)$/.exec(valor);
      if (pa) return Prisma.sql`a.pa_credi_id = ${Number(pa[1])}`;
      const k = /^c(\d+)$/.exec(valor);
      if (k) return Prisma.sql`a.canal_venda_id = ${Number(k[1])} AND a.loja_id IS NULL AND a.pa_credi_id IS NULL`;
      return null;
    }
    case 'origem':
      return id ? Prisma.sql`p.grupo_cliente_id = ${id}` : null;
    case 'corretor': {
      // Mesma prioridade do rótulo: funcionário > funcionário de loja > nome na origem.
      const f = /^f(\d+)$/.exec(valor);
      if (f) return Prisma.sql`a.funcionario_id = ${Number(f[1])}`;
      const l = /^l(\d+)$/.exec(valor);
      if (l) return Prisma.sql`a.funcionario_id IS NULL AND a.produtor_loja_id = ${Number(l[1])}`;
      if (valor.startsWith('o:')) return Prisma.sql`a.funcionario_id IS NULL AND a.produtor_loja_id IS NULL AND a.corretor_origem = ${valor.slice(2)}`;
      if (valor === 'n') return Prisma.sql`a.funcionario_id IS NULL AND a.produtor_loja_id IS NULL AND a.corretor_origem IS NULL`;
      return null;
    }
    default:
      return null;
  }
}

interface FiltrosClientes {
  busca?: string;
  situacao?: string;
  verPor?: string;
  valor?: string;
  /** Período da produção (drill do dashboard): conta as apólices do período em vez das vigentes. */
  periodo?: string;
  /** Card clicado no dashboard de produção (ver recorteCard). */
  recorte?: string;
}

/** WHERE da lista (e da exportação) + condição das apólices contadas em "vigentes". */
function montarFiltros(q: FiltrosClientes): { onde: Prisma.Sql; condApolice: Prisma.Sql; drill: boolean } {
  const busca = String(q.busca ?? '').trim().slice(0, 100);
  const digitos = busca.replace(/\D/g, '');
  const filtros: Prisma.Sql[] = [];
  if (busca) {
    const texto = `%${busca}%`;
    const partes = [
      Prisma.sql`public.unaccent(p.nome) ILIKE public.unaccent(${texto})`,
      Prisma.sql`EXISTS (SELECT 1 FROM app.pessoa_email e WHERE e.pessoa_id = p.id AND e.email::text ILIKE ${texto})`,
      Prisma.sql`EXISTS (SELECT 1 FROM app.apolice a WHERE a.pessoa_id = p.id AND a.numero = ${busca})`,
    ];
    // Com 3+ dígitos: também CPF/CNPJ e telefone (ignora pontuação digitada).
    if (digitos.length >= 3) {
      partes.push(Prisma.sql`p.cpf_cnpj LIKE ${`%${digitos}%`}`);
      partes.push(Prisma.sql`EXISTS (SELECT 1 FROM app.pessoa_telefone t WHERE t.pessoa_id = p.id AND t.numero LIKE ${`%${digitos}%`})`);
    }
    filtros.push(Prisma.sql`(${Prisma.join(partes, ' OR ')})`);
  }
  if (q.situacao && SITUACOES[q.situacao]) filtros.push(SITUACOES[q.situacao]!);

  const drill = condicaoDrill(q.verPor, q.valor);
  const periodo = drill ? periodoValido(q.periodo) : null;
  // Sem período: apólices VIGENTES do agrupamento (sem cartões). Com período (dashboard de produção):
  // as do período no recorte do card, com a mesma regra do dashboard (apolicesDoRecorte).
  const base = periodo ? apolicesDoRecorte(periodo, q.recorte) : Prisma.sql`s.efeito = 'vigente' AND ${CONTA_PRODUCAO}`;
  if (drill) {
    filtros.push(Prisma.sql`EXISTS (SELECT 1 FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
      WHERE a.pessoa_id = p.id AND ${base} AND ${drill})`);
  }
  return {
    onde: filtros.length ? Prisma.sql`WHERE ${Prisma.join(filtros, ' AND ')}` : Prisma.empty,
    // Com filtro do dashboard, a coluna de apólices segue a regra do dashboard.
    condApolice: drill ? Prisma.sql`${base} AND ${drill}` : Prisma.sql`s.efeito = 'vigente'`,
    drill: drill !== null,
  };
}

interface LinhaCliente {
  id: number;
  nome: string;
  tipo: string;
  documento: string;
  situacao: string | null;
  regra: string | null;
  telefone: string | null;
  email: string | null;
  vigentes: number;
  proximo_vencimento: Date | null;
  /** Números das apólices vigentes contadas em "vigentes" (usado na lista do dashboard). */
  apolices: string | null;
}

function consultarClientes(onde: Prisma.Sql, condApolice: Prisma.Sql, limite: number, deslocamento: number) {
  return prisma.$queryRaw<LinhaCliente[]>`
    SELECT p.id, p.nome, p.tipo_pessoa AS tipo, p.cpf_cnpj AS documento,
           v.situacao::text AS situacao, v.regra::text AS regra,
           (SELECT t.numero FROM app.pessoa_telefone t WHERE t.pessoa_id = p.id ORDER BY t.principal DESC, t.id LIMIT 1) AS telefone,
           (SELECT e.email::text FROM app.pessoa_email e WHERE e.pessoa_id = p.id ORDER BY e.principal DESC, e.id LIMIT 1) AS email,
           vig.qtd::int AS vigentes, vig.proximo AS proximo_vencimento, vig.numeros AS apolices
    FROM app.pessoa p
    JOIN app.vw_pessoa_situacao v ON v.pessoa_id = p.id
    LEFT JOIN LATERAL (
      SELECT count(*) AS qtd, min(a.fim_vigencia) AS proximo,
             string_agg(coalesce(a.numero, 'sem número'), ', ' ORDER BY a.inicio_vigencia, a.numero) AS numeros
      FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
      WHERE a.pessoa_id = p.id AND ${condApolice}
    ) vig ON true
    ${onde}
    ORDER BY p.nome
    LIMIT ${limite} OFFSET ${deslocamento}`;
}

/** Formatação da planilha (a mesma da tela). */
export function documentoFormatado(doc: string): string {
  const s = doc.replace(/[^0-9A-Za-z]/g, '');
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  if (s.length === 14) return s.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\w{2})$/, '$1.$2.$3/$4-$5');
  return doc;
}
export function telefoneFormatado(numero: string | null): string {
  if (!numero) return '';
  const d = numero.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return numero;
}

export async function rotasClientesConsulta(app: FastifyInstance) {
  /**
   * Lista de clientes. Busca por nome (sem acento), CPF/CNPJ, telefone, e-mail
   * ou número de apólice. Filtros: situação e a linha clicada no
   * dashboard (verPor + valor). 50 por página. Com o filtro do dashboard,
   * "vigentes" conta só as apólices vigentes daquela linha.
   */
  app.get('/api/clientes', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request) => {
    const q = request.query as FiltrosClientes & { pagina?: string };
    const pagina = inteiro(q.pagina) ?? 1;
    const { onde, condApolice } = montarFiltros(q);

    const [linhas, total] = await Promise.all([
      consultarClientes(onde, condApolice, TAMANHO_PAGINA, (pagina - 1) * TAMANHO_PAGINA),
      prisma.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total
        FROM app.pessoa p JOIN app.vw_pessoa_situacao v ON v.pessoa_id = p.id
        ${onde}`,
    ]);

    return {
      itens: linhas.map((l) => ({ ...l, proximoVencimento: l.proximo_vencimento ? l.proximo_vencimento.toISOString().slice(0, 10) : null, proximo_vencimento: undefined })),
      total: total[0]?.total ?? 0,
      pagina,
      tamanhoPagina: TAMANHO_PAGINA,
    };
  });

  /** Os clientes da lista atual (mesmos filtros, todas as páginas) em Excel (.xlsx). */
  app.get('/api/clientes/exportar', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request, reply) => {
    const q = request.query as FiltrosClientes & { nome?: string };
    const { onde, condApolice, drill } = montarFiltros(q);
    const linhas = await consultarClientes(onde, condApolice, LIMITE_EXPORTACAO, 0);

    const arquivo = gerarXlsx(
      'Clientes',
      [
        { titulo: 'Nome', largura: 45 },
        { titulo: 'Tipo', largura: 6 },
        { titulo: 'CPF / CNPJ', largura: 20 },
        { titulo: 'Situação', largura: 14 },
        { titulo: 'Telefone', largura: 17 },
        { titulo: 'E-mail', largura: 35 },
        { titulo: drill ? 'Apólices vigentes (do filtro)' : 'Apólices vigentes', largura: 16 },
        { titulo: 'Próximo vencimento', largura: 14 },
        ...(drill ? [{ titulo: 'Nº das apólices', largura: 30 }] : []),
      ],
      linhas.map((l) => [
        l.nome,
        l.tipo,
        documentoFormatado(l.documento),
        l.situacao ?? 'Não é cliente',
        telefoneFormatado(l.telefone),
        l.email,
        l.vigentes,
        l.proximo_vencimento,
        ...(drill ? [l.apolices] : []),
      ]),
    );

    // Nome do arquivo: clientes-<filtro sem acento>-AAAA-MM-DD.xlsx
    const hoje = new Date().toISOString().slice(0, 10);
    const sufixo = String(q.nome ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="clientes${sufixo ? `-${sufixo}` : ''}-${hoje}.xlsx"`)
      .header('cache-control', 'no-store')
      .send(arquivo);
  });

  /**
   * Relatório do dashboard de produção em Excel (usuário, 11/11/2026): uma linha por apólice do
   * período e do card marcado (o mesmo recorte da tabela), com os dados de cada "Ver por".
   */
  app.get('/api/dashboard/producao/exportar', { preHandler: exigirPermissao('dashboard', 'visualizar') }, async (request, reply) => {
    const q = request.query as { periodo?: string; recorte?: string };
    const periodo = periodoValido(q.periodo);
    if (!periodo) return reply.code(400).send({ erro: 'Período inválido.' });
    const linhas = await prisma.$queryRaw<
      {
        numero: string | null; cliente: string; documento: string | null; seguradora: string; ramo: string; tipo: string; status: string;
        grupo: string; origem: string | null; corretor: string; emitida_em: Date | null; inicio: Date | null; fim: Date | null;
        premio_liquido: string | null; premio_total: string | null;
      }[]
    >`
      SELECT a.numero, p.nome AS cliente, p.cpf_cnpj AS documento, s.nome::text AS seguradora, r.nome::text AS ramo,
             t.nome::text AS tipo, st.nome::text AS status, g.nome::text AS grupo, og.nome::text AS origem,
             coalesce(f.nome, fl.nome || ' (loja)', a.corretor_origem, 'Sem produtor') AS corretor,
             a.emitida_em, a.inicio_vigencia AS inicio, a.fim_vigencia AS fim,
             a.premio_liquido::text AS premio_liquido, a.premio_total::text AS premio_total
      FROM app.apolice a
      JOIN app.pessoa p ON p.id = a.pessoa_id
      JOIN app.seguradora s ON s.id = a.seguradora_id
      JOIN app.ramo r ON r.id = a.ramo_id
      JOIN app.tipo_seguro t ON t.id = a.tipo_seguro_id
      JOIN app.status_apolice st ON st.id = a.status_apolice_id
      JOIN app.grupo_producao g ON g.id = a.grupo_producao_id
      LEFT JOIN app.grupo_cliente og ON og.id = p.grupo_cliente_id
      LEFT JOIN app.funcionario f ON f.id = a.funcionario_id
      LEFT JOIN app.produtor_loja fl ON fl.id = a.produtor_loja_id
      WHERE ${apolicesDoRecorte(periodo, q.recorte)}
      ORDER BY a.inicio_vigencia, p.nome
      LIMIT ${LIMITE_EXPORTACAO}`;

    const arquivo = gerarXlsx(
      'Produção',
      [
        { titulo: 'Nº da apólice', largura: 22 },
        { titulo: 'Cliente', largura: 40 },
        { titulo: 'CPF / CNPJ', largura: 20 },
        { titulo: 'Seguradora', largura: 18 },
        { titulo: 'Ramo', largura: 16 },
        { titulo: 'Tipo de seguro', largura: 14 },
        { titulo: 'Status', largura: 11 },
        { titulo: 'Grupo de produção', largura: 20 },
        { titulo: 'Grupo de origem', largura: 16 },
        { titulo: 'Produtor', largura: 30 },
        { titulo: 'Emissão', largura: 12 },
        { titulo: 'Início da vigência', largura: 12 },
        { titulo: 'Fim da vigência', largura: 12 },
        { titulo: 'Prêmio líquido', largura: 14 },
        { titulo: 'Prêmio total', largura: 14 },
      ],
      linhas.map((l) => [
        l.numero,
        l.cliente,
        l.documento ? documentoFormatado(l.documento) : null,
        l.seguradora,
        l.ramo,
        l.tipo,
        l.status,
        l.grupo,
        l.origem,
        l.corretor,
        l.emitida_em,
        l.inicio,
        l.fim,
        l.premio_liquido === null ? null : Number(l.premio_liquido),
        l.premio_total === null ? null : Number(l.premio_total),
      ]),
    );

    // producao-<periodo>[-canceladas|-cartoes|-tipo<id>]-AAAA-MM-DD.xlsx
    const r = recorteValido(q.recorte);
    const nomeRecorte = r === 'c' ? '-canceladas' : r === 'k' ? '-cartoes' : r ? `-tipo${r.slice(1)}` : '';
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="producao-${periodo.texto}${nomeRecorte}-${hoje}.xlsx"`)
      .header('cache-control', 'no-store')
      .send(arquivo);
  });

  /**
   * Dashboard de PRODUÇÃO (usuário, 11/11/2026: era "de clientes"; filtro de mês e ano acima dos cards).
   * Produção do período = apólices com início de vigência no período (como o relatório de produção
   * do Quiver), menos os ramos fora da produção (cartões). 3 números (apólices, prêmio líquido,
   * clientes) e UMA tabela "Ver por". Sem período: o último mês com produção até hoje.
   * Cada linha leva a chave para abrir a lista de clientes filtrada (com o período).
   */
  app.get('/api/dashboard/producao', { preHandler: exigirPermissao('dashboard', 'visualizar') }, async (request) => {
    const q = request.query as { verPor?: string; periodo?: string; recorte?: string };
    // Fora do Ver por (usuário, 11/11/2026): "Canal de venda". "Local (loja / PA)" voltou quando a
    // origem do cliente virou o grupo de origem (sem loja/PA) — a loja/PA ficou só na apólice.
    // Os agrupamentos continuam para links antigos (drill).
    // "Local (loja / PA)" saiu de novo (usuário, 11/11/2026: "o local (loja/PA) não deve existir para ninguém ali").
    const FORA_DO_VER_POR = new Set(['canal', 'unidade']);
    const chave = q.verPor && AGRUPAMENTOS[q.verPor] && !FORA_DO_VER_POR.has(q.verPor) ? q.verPor : 'grupo';
    const ag = AGRUPAMENTOS[chave]!;

    const meses = await prisma.$queryRaw<{ mes: string }[]>`
      SELECT DISTINCT to_char(a.inicio_vigencia, 'YYYY-MM') AS mes FROM app.apolice a ORDER BY 1 DESC`;
    const esteMes = new Date().toISOString().slice(0, 7);
    const padrao = meses.find((m) => m.mes <= esteMes)?.mes ?? meses[0]?.mes ?? esteMes;
    const periodo = periodoValido(q.periodo) ?? periodoValido(padrao)!;
    const anos = [...new Set([...meses.map((m) => m.mes.slice(0, 4)), esteMes.slice(0, 4)])].sort().reverse();
    // Produção = sem canceladas e sem cartões (usuário, 11/11/2026: igual à conta da gestora).
    const filtro = apolicesDoRecorte(periodo, '');

    const [numeros, linhas, tipos] = await Promise.all([
      prisma.$queryRaw<{ apolices: number; vigentes: number; canceladas: number; cartoes: number; clientes: number; premio: string | null }[]>`
        SELECT count(*) FILTER (WHERE ${filtro})::int AS apolices,
               count(*) FILTER (WHERE ${filtro} AND st.efeito = 'vigente')::int AS vigentes,
               -- Cards no fim (fora da produção): canceladas do período e cartões não cancelados.
               count(*) FILTER (WHERE ${apolicesDoRecorte(periodo, 'c')})::int AS canceladas,
               count(*) FILTER (WHERE ${apolicesDoRecorte(periodo, 'k')})::int AS cartoes,
               count(DISTINCT a.pessoa_id) FILTER (WHERE ${filtro})::int AS clientes,
               sum(a.premio_liquido) FILTER (WHERE ${filtro})::text AS premio
        FROM app.apolice a JOIN app.status_apolice st ON st.id = a.status_apolice_id
        WHERE ${noPeriodo(periodo)}`,
      prisma.$queryRaw<{ chave: string; rotulo: string; clientes: number; apolices: number; premio: string | null }[]>`
        SELECT ${ag.chave} AS chave, ${ag.rotulo} AS rotulo, count(DISTINCT a.pessoa_id)::int AS clientes, count(*)::int AS apolices, sum(a.premio_liquido)::text AS premio
        FROM app.apolice a
        JOIN app.pessoa p ON p.id = a.pessoa_id
        ${ag.join}
        WHERE ${apolicesDoRecorte(periodo, q.recorte)}
        GROUP BY 1, 2
        ORDER BY apolices DESC, rotulo`,
      // Um card por tipo de seguro (Seguro novo, Renovação, Prospecção...; usuário, 11/11/2026)
      prisma.$queryRaw<{ id: number; nome: string; apolices: number }[]>`
        SELECT t.id, t.nome::text AS nome, count(a.id)::int AS apolices
        FROM app.tipo_seguro t
        LEFT JOIN app.apolice a ON a.tipo_seguro_id = t.id AND ${filtro}
        WHERE t.ativo OR a.id IS NOT NULL
        GROUP BY t.id, t.nome
        ORDER BY t.id`,
    ]);

    // "Ano passado" dos cards (usuário, 12/11/2026): o mesmo período um ano antes (período em
    // andamento: até o mesmo dia). Mesmos critérios dos cards de cima.
    const { anterior: pAnt } = comAnoAnterior(periodo);
    const filtroAnt = apolicesDoRecorte(pAnt, '');
    const [numAnt, tiposAnt] = await Promise.all([
      prisma.$queryRaw<{ apolices: number; canceladas: number; cartoes: number; clientes: number; premio: string | null }[]>`
        SELECT count(*) FILTER (WHERE ${filtroAnt})::int AS apolices,
               count(*) FILTER (WHERE ${apolicesDoRecorte(pAnt, 'c')})::int AS canceladas,
               count(*) FILTER (WHERE ${apolicesDoRecorte(pAnt, 'k')})::int AS cartoes,
               count(DISTINCT a.pessoa_id) FILTER (WHERE ${filtroAnt})::int AS clientes,
               sum(a.premio_liquido) FILTER (WHERE ${filtroAnt})::text AS premio
        FROM app.apolice a WHERE ${noPeriodo(pAnt)}`,
      prisma.$queryRaw<{ id: number; apolices: number }[]>`
        SELECT a.tipo_seguro_id AS id, count(*)::int AS apolices FROM app.apolice a WHERE ${filtroAnt} GROUP BY 1`,
    ]);
    const na = numAnt[0]!;
    // Ciclos (dez–nov) com produção, para o seletor de período: do 1º com dados até o atual.
    const cicloDe = (aaaamm: string) => Number(aaaamm.slice(0, 4)) + (aaaamm.slice(5, 7) === '12' ? 1 : 0);
    const mesesAteHoje = meses.map((m) => m.mes).filter((m) => m <= esteMes);
    const ciclos: number[] = [];
    if (mesesAteHoje.length) for (let c = cicloDe(mesesAteHoje[0]!); c >= cicloDe(mesesAteHoje.at(-1)!); c--) ciclos.push(c);

    const n = numeros[0]!;
    return {
      periodo: periodo.texto,
      recorte: recorteValido(q.recorte),
      anos,
      ciclos,
      /** O mesmo período um ano antes (até o mesmo dia, se o período está em andamento). */
      anterior: {
        de: pAnt.de,
        ate: pAnt.ate,
        temDados: na.apolices + na.canceladas + na.cartoes > 0,
        numeros: { apolices: na.apolices, canceladas: na.canceladas, cartoes: na.cartoes, clientes: na.clientes, premio: Number(na.premio ?? 0) },
        tipos: Object.fromEntries(tiposAnt.map((t) => [t.id, t.apolices])),
      },
      numeros: { apolices: n.apolices, vigentes: n.vigentes, canceladas: n.canceladas, cartoes: n.cartoes, clientes: n.clientes, premio: Number(n.premio ?? 0) },
      tipos,
      verPor: chave,
      opcoesVerPor: Object.entries(AGRUPAMENTOS).filter(([valor]) => !FORA_DO_VER_POR.has(valor)).map(([valor, a]) => ({ valor, rotulo: a.titulo })),
      linhas: linhas.map((l) => ({ chave: l.chave, rotulo: l.rotulo, clientes: l.clientes, apolices: l.apolices, premio: Number(l.premio ?? 0) })),
    };
  });
}
