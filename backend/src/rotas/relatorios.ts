import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { exigirPermissao } from '../lib/permissao';
import { gerarXlsx, type Celula } from '../lib/xlsx';
import { casarPendencias } from './importacao-pendente';
import { importarPendentes } from '../lib/comissao-pendente';

/**
 * RELATÓRIOS (usuário, 13/11/2026: "crie uma opção de relatórios, ali dentro deve ter clientes,
 * comissão, pendências administrativas"). Menu Relatórios, uma tela (e permissão) por relatório.
 *
 * Cada relatório devolve o mesmo formato, que a tela mostra sem saber qual é:
 *  - resumo: 3 números; colunas + linhas: a tabela (até 300 linhas na tela); total: quantas há;
 *  - opcoes: as listas dos filtros (seguradoras, ramos, grupos);
 *  - /exportar: a planilha (.xlsx) com TODAS as linhas e os mesmos filtros.
 * Financeiro ("pendentes", tela financeiro): parcelas de comissão pendentes do Quiver, com envio do relatório.
 * Comissão: a tela mostra o total agrupado (mês, seguradora ou ramo); a planilha, parcela a parcela.
 */

type Tipo = 'texto' | 'documento' | 'telefone' | 'data' | 'moeda' | 'inteiro' | 'percentual';
interface Coluna {
  titulo: string;
  tipo: Tipo;
  largura?: number;
}
interface Numero {
  rotulo: string;
  valor: number | null;
  tipo: 'moeda' | 'inteiro';
  nota?: string;
}
interface Relatorio {
  resumo: Numero[];
  colunas: Coluna[];
  linhas: Celula[][];
  /** Planilha (quando diferente da tela, ex.: comissão parcela a parcela). */
  planilha?: { colunas: Coluna[]; linhas: Celula[][] };
  /** Quantas linhas a tabela teria sem o limite da tela (relatório agrupado). */
  totalLinhas?: number;
  nomeArquivo: string;
  opcoes: Record<string, { valor: string; rotulo: string }[]>;
  /** Filtros efetivamente aplicados (ex.: período padrão da comissão). */
  filtros: Record<string, string>;
}

const LIMITE_TELA = 300;
const LIMITE_PLANILHA = 100000;

type Q = Record<string, string | undefined>;
const inteiro = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const dataValida = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const num = (v: unknown): number => Number(v ?? 0);
const hoje = () => new Date().toISOString().slice(0, 10);
/** Início do ciclo da corretora (dezembro a novembro) que contém hoje. */
function inicioCiclo(): string {
  const d = new Date();
  const ano = d.getUTCMonth() === 11 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${ano}-12-01`;
}

async function opcoesComuns() {
  const [seguradoras, ramos, grupos] = await Promise.all([
    prisma.seguradora.findMany({ orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    prisma.ramo.findMany({ orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    prisma.grupo_producao.findMany({ where: { uso_producao: true }, orderBy: { id: 'asc' }, select: { id: true, nome: true } }),
  ]);
  const lista = (l: { id: number; nome: string }[]) => l.map((x) => ({ valor: String(x.id), rotulo: x.nome }));
  return { seguradoras: lista(seguradoras), ramos: lista(ramos), grupos: lista(grupos) };
}

/* ------------------------------------------------------------------ CLIENTES */

const SITUACAO_CLIENTE: Record<string, Prisma.Sql> = {
  ativo: Prisma.sql`v.regra = 'apolice_vigente'`,
  inativo: Prisma.sql`v.regra = 'apolice_encerrada'`,
  sem: Prisma.sql`(v.regra IS NULL OR v.regra = 'sem_apolice')`,
};

/**
 * Clientes com contato, cidade e a carteira VIGENTE (apólices, ramos, seguradoras, prêmio e comissão).
 * Filtros: situação, e ter apólice vigente do ramo / da seguradora / do grupo de produção.
 */
async function relatorioClientes(q: Q, limite: number): Promise<Relatorio> {
  const ramo = inteiro(q.ramo);
  const seguradora = inteiro(q.seguradora);
  const grupo = inteiro(q.grupo);
  const filtros: Prisma.Sql[] = [];
  if (q.situacao && SITUACAO_CLIENTE[q.situacao]) filtros.push(SITUACAO_CLIENTE[q.situacao]!);
  const condVig: Prisma.Sql[] = [];
  if (ramo) condVig.push(Prisma.sql`a.ramo_id = ${ramo}`);
  if (seguradora) condVig.push(Prisma.sql`a.seguradora_id = ${seguradora}`);
  if (grupo) condVig.push(Prisma.sql`a.grupo_producao_id = ${grupo}`);
  if (condVig.length) {
    filtros.push(Prisma.sql`EXISTS (SELECT 1 FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
      WHERE a.pessoa_id = p.id AND s.efeito = 'vigente' AND ${Prisma.join(condVig, ' AND ')})`);
  }
  const onde = filtros.length ? Prisma.sql`WHERE ${Prisma.join(filtros, ' AND ')}` : Prisma.empty;

  const [linhas, [tot], opcoes] = await Promise.all([
    prisma.$queryRaw<
      {
        nome: string;
        tipo: string;
        documento: string;
        telefone: string | null;
        email: string | null;
        cidade: string | null;
        situacao: string | null;
        vigentes: number | null;
        ramos: string | null;
        seguradoras: string | null;
        premio: string | null;
        comissao: string | null;
        proximo: Date | null;
        desde: Date | null;
      }[]
    >`
      SELECT p.nome, p.tipo_pessoa AS tipo, p.cpf_cnpj AS documento,
             (SELECT t.numero FROM app.pessoa_telefone t WHERE t.pessoa_id = p.id ORDER BY t.principal DESC, t.id LIMIT 1) AS telefone,
             (SELECT e.email::text FROM app.pessoa_email e WHERE e.pessoa_id = p.id ORDER BY e.principal DESC, e.id LIMIT 1) AS email,
             (SELECT m.nome || '/' || es.sigla FROM app.pessoa_endereco pe JOIN app.logradouro l ON l.id = pe.logradouro_id
                JOIN app.municipio m ON m.id = l.municipio_id JOIN app.estado es ON es.id = m.estado_id
              WHERE pe.pessoa_id = p.id ORDER BY pe.principal DESC, pe.id LIMIT 1) AS cidade,
             coalesce(v.situacao::text, 'Não é cliente') AS situacao,
             vig.qtd::int AS vigentes, vig.ramos, vig.seguradoras, vig.premio::text AS premio, vig.comissao::text AS comissao, vig.proximo,
             (SELECT min(a.inicio_vigencia) FROM app.apolice a WHERE a.pessoa_id = p.id) AS desde
      FROM app.pessoa p
      JOIN app.vw_pessoa_situacao v ON v.pessoa_id = p.id
      LEFT JOIN LATERAL (
        SELECT count(*) AS qtd, sum(a.premio_liquido) AS premio, sum(a.comissao) AS comissao, min(a.fim_vigencia) AS proximo,
               string_agg(DISTINCT r.nome::text, ', ') AS ramos, string_agg(DISTINCT sg.nome::text, ', ') AS seguradoras
        FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
          JOIN app.ramo r ON r.id = a.ramo_id JOIN app.seguradora sg ON sg.id = a.seguradora_id
        WHERE a.pessoa_id = p.id AND s.efeito = 'vigente'
      ) vig ON true
      ${onde}
      ORDER BY p.nome
      LIMIT ${limite}`,
    prisma.$queryRaw<{ clientes: number; vigentes: number; premio: string | null }[]>`
      SELECT count(*)::int AS clientes, coalesce(sum(vig.qtd), 0)::int AS vigentes, sum(vig.premio)::text AS premio
      FROM app.pessoa p
      JOIN app.vw_pessoa_situacao v ON v.pessoa_id = p.id
      LEFT JOIN LATERAL (
        SELECT count(*) AS qtd, sum(a.premio_liquido) AS premio
        FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
        WHERE a.pessoa_id = p.id AND s.efeito = 'vigente'
      ) vig ON true
      ${onde}`,
    opcoesComuns(),
  ]);

  return {
    resumo: [
      { rotulo: 'Clientes', valor: tot?.clientes ?? 0, tipo: 'inteiro' },
      { rotulo: 'Apólices vigentes', valor: tot?.vigentes ?? 0, tipo: 'inteiro' },
      { rotulo: 'Prêmio líquido vigente', valor: num(tot?.premio), tipo: 'moeda' },
    ],
    colunas: [
      { titulo: 'Nome', tipo: 'texto', largura: 40 },
      { titulo: 'Tipo', tipo: 'texto', largura: 6 },
      { titulo: 'CPF / CNPJ', tipo: 'documento', largura: 20 },
      { titulo: 'Telefone', tipo: 'telefone', largura: 17 },
      { titulo: 'E-mail', tipo: 'texto', largura: 32 },
      { titulo: 'Cidade', tipo: 'texto', largura: 22 },
      { titulo: 'Situação', tipo: 'texto', largura: 13 },
      { titulo: 'Apólices vigentes', tipo: 'inteiro', largura: 10 },
      { titulo: 'Ramos vigentes', tipo: 'texto', largura: 28 },
      { titulo: 'Seguradoras', tipo: 'texto', largura: 28 },
      { titulo: 'Prêmio líquido vigente', tipo: 'moeda', largura: 16 },
      { titulo: 'Comissão vigente', tipo: 'moeda', largura: 14 },
      { titulo: 'Próximo vencimento', tipo: 'data', largura: 13 },
      { titulo: 'Cliente desde', tipo: 'data', largura: 13 },
    ],
    linhas: linhas.map((l) => [
      l.nome,
      l.tipo,
      l.documento,
      l.telefone,
      l.email,
      l.cidade,
      l.situacao,
      l.vigentes || null,
      l.ramos,
      l.seguradoras,
      l.premio === null ? null : num(l.premio),
      l.comissao === null ? null : num(l.comissao),
      l.proximo,
      l.desde,
    ]),
    nomeArquivo: 'relatorio-clientes',
    opcoes: {
      ...opcoes,
      situacoes: [
        { valor: 'ativo', rotulo: 'Ativo (apólice vigente)' },
        { valor: 'inativo', rotulo: 'Inativo (apólice encerrada)' },
        { valor: 'sem', rotulo: 'Sem apólice' },
      ],
    },
    filtros: {},
  };
}

/* ------------------------------------------------------------------ COMISSÃO */

const AGRUPAR_COMISSAO: Record<string, { titulo: string; rotulo: Prisma.Sql; ordem: Prisma.Sql }> = {
  mes: { titulo: 'Mês do recebimento', rotulo: Prisma.sql`to_char(c.data_recebimento, 'YYYY-MM')`, ordem: Prisma.sql`1` },
  seguradora: { titulo: 'Seguradora', rotulo: Prisma.sql`c.seguradora`, ordem: Prisma.sql`sum(c.valor) DESC` },
  ramo: { titulo: 'Ramo', rotulo: Prisma.sql`coalesce(r.nome::text, '(sem ramo)')`, ordem: Prisma.sql`sum(c.valor) DESC` },
};

/**
 * Comissão RECEBIDA (app.comissao_recebida: baixas do Quiver + créditos que o Quiver não baixou + extratos das seguradoras), pela
 * data do recebimento, com os valores já corrigidos (vírgula etc.; o original fica na planilha).
 * Filtros: período (padrão: ciclo atual até hoje), seguradora, ramo, origem. Tela: agrupado; planilha:
 * parcela a parcela.
 */
async function relatorioComissao(q: Q, limite: number): Promise<Relatorio> {
  const de = dataValida(q.de) ?? inicioCiclo();
  const ate = dataValida(q.ate) ?? hoje();
  const ramo = inteiro(q.ramo);
  const seguradora = (q.seguradora ?? '').trim();
  const origem = q.origem === 'baixa' || q.origem === 'ocorrencia' || q.origem === 'extrato' ? q.origem : '';
  const agrupar = AGRUPAR_COMISSAO[q.agrupar ?? ''] ? q.agrupar! : 'mes';
  const g = AGRUPAR_COMISSAO[agrupar]!;
  const filtros: Prisma.Sql[] = [Prisma.sql`c.data_recebimento >= ${de}::date`, Prisma.sql`c.data_recebimento <= ${ate}::date`];
  if (ramo) filtros.push(Prisma.sql`c.ramo_id = ${ramo}`);
  if (seguradora) filtros.push(Prisma.sql`c.seguradora = ${seguradora}`);
  if (origem) filtros.push(Prisma.sql`c.origem = ${origem}`);
  const onde = Prisma.sql`WHERE ${Prisma.join(filtros, ' AND ')}`;

  const [grupos, [tot], detalhe, segs, opcoes] = await Promise.all([
    prisma.$queryRaw<{ rotulo: string; parcelas: number; valor: string | null; sem_baixa: string | null }[]>`
      SELECT ${g.rotulo} AS rotulo, count(*)::int AS parcelas, sum(c.valor)::text AS valor,
             sum(c.valor) FILTER (WHERE c.origem = 'ocorrencia')::text AS sem_baixa
      FROM app.comissao_recebida c LEFT JOIN app.ramo r ON r.id = c.ramo_id
      ${onde}
      GROUP BY 1 ORDER BY ${g.ordem}`,
    prisma.$queryRaw<{ parcelas: number; valor: string | null; sem_baixa: string | null; clientes: number }[]>`
      SELECT count(*)::int AS parcelas, sum(c.valor)::text AS valor, sum(c.valor) FILTER (WHERE c.origem = 'ocorrencia')::text AS sem_baixa,
             count(DISTINCT coalesce(c.cliente_documento, c.cliente))::int AS clientes
      FROM app.comissao_recebida c ${onde}`,
    limite > LIMITE_TELA
      ? prisma.$queryRaw<
          {
            data: Date;
            seguradora: string;
            cliente: string | null;
            documento: string | null;
            apolice: string | null;
            endosso: string | null;
            ramo: string | null;
            ramo_quiver: string | null;
            parcela: string | null;
            premio: string | null;
            percentual: string | null;
            valor: string;
            origem: string;
            ocorrencia: string | null;
            valor_quiver: string | null;
            correcao: string | null;
          }[]
        >`
          SELECT c.data_recebimento AS data, c.seguradora, c.cliente, c.cliente_documento AS documento, c.apolice, c.endosso,
                 r.nome::text AS ramo, c.ramo AS ramo_quiver, c.parcela, c.premio::text AS premio, c.percentual::text AS percentual,
                 c.valor::text AS valor, c.origem, c.ocorrencia, c.valor_quiver::text AS valor_quiver, c.correcao
          FROM app.comissao_recebida c LEFT JOIN app.ramo r ON r.id = c.ramo_id
          ${onde}
          ORDER BY c.data_recebimento, c.seguradora, c.cliente
          LIMIT ${limite}`
      : Promise.resolve([]),
    prisma.$queryRaw<{ seguradora: string }[]>`SELECT DISTINCT seguradora FROM app.comissao_recebida ORDER BY 1`,
    opcoesComuns(),
  ]);
  const total = num(tot?.valor);
  const mesAno = (s: string) => (/^\d{4}-\d{2}$/.test(s) ? `${s.slice(5, 7)}/${s.slice(0, 4)}` : s);

  return {
    resumo: [
      { rotulo: 'Comissão recebida', valor: total, tipo: 'moeda', nota: `${de.split('-').reverse().join('/')} a ${ate.split('-').reverse().join('/')}` },
      { rotulo: 'Parcelas', valor: tot?.parcelas ?? 0, tipo: 'inteiro', nota: `${(tot?.clientes ?? 0).toLocaleString('pt-BR')} clientes` },
      { rotulo: 'Créditos sem baixa no Quiver', valor: num(tot?.sem_baixa), tipo: 'moeda', nota: 'já somados no total' },
    ],
    colunas: [
      { titulo: g.titulo, tipo: 'texto', largura: 28 },
      { titulo: 'Parcelas', tipo: 'inteiro', largura: 10 },
      { titulo: 'Recebido', tipo: 'moeda', largura: 16 },
      { titulo: 'Sem baixa no Quiver', tipo: 'moeda', largura: 16 },
      { titulo: '% do total', tipo: 'percentual', largura: 10 },
    ],
    linhas: grupos.map((x) => [
      agrupar === 'mes' ? mesAno(x.rotulo) : x.rotulo,
      x.parcelas,
      num(x.valor),
      x.sem_baixa === null ? null : num(x.sem_baixa),
      total ? num(x.valor) / total : null,
    ]),
    planilha: {
      colunas: [
        { titulo: 'Data do recebimento', tipo: 'data', largura: 13 },
        { titulo: 'Seguradora', tipo: 'texto', largura: 22 },
        { titulo: 'Cliente', tipo: 'texto', largura: 38 },
        { titulo: 'CPF / CNPJ', tipo: 'documento', largura: 20 },
        { titulo: 'Apólice', tipo: 'texto', largura: 20 },
        { titulo: 'Endosso', tipo: 'texto', largura: 10 },
        { titulo: 'Ramo', tipo: 'texto', largura: 18 },
        { titulo: 'Ramo (Quiver)', tipo: 'texto', largura: 24 },
        { titulo: 'Parcela', tipo: 'texto', largura: 8 },
        { titulo: 'Prêmio', tipo: 'moeda', largura: 13 },
        { titulo: '% comissão', tipo: 'inteiro', largura: 9 },
        { titulo: 'Valor recebido', tipo: 'moeda', largura: 14 },
        { titulo: 'Origem', tipo: 'texto', largura: 16 },
        { titulo: 'Ocorrência', tipo: 'texto', largura: 28 },
        { titulo: 'Valor no Quiver (antes da correção)', tipo: 'moeda', largura: 16 },
        { titulo: 'Correção', tipo: 'texto', largura: 14 },
      ],
      linhas: detalhe.map((d) => [
        d.data,
        d.seguradora,
        d.cliente,
        d.documento,
        d.apolice,
        d.endosso,
        d.ramo,
        d.ramo_quiver,
        d.parcela,
        d.premio === null ? null : num(d.premio),
        d.percentual === null ? null : num(d.percentual),
        num(d.valor),
        d.origem === 'ocorrencia' ? 'Crédito sem baixa' : d.origem === 'extrato' ? 'Extrato da seguradora' : 'Baixa',
        d.ocorrencia,
        d.valor_quiver === null ? null : num(d.valor_quiver),
        d.correcao,
      ]),
    },
    nomeArquivo: `relatorio-comissao-${de}-a-${ate}`,
    opcoes: {
      ...opcoes,
      seguradorasQuiver: segs.map((s) => ({ valor: s.seguradora, rotulo: s.seguradora })),
      origens: [
        { valor: 'baixa', rotulo: 'Só baixas' },
        { valor: 'ocorrencia', rotulo: 'Só créditos sem baixa' },
        { valor: 'extrato', rotulo: 'Só extratos das seguradoras' },
      ],
      agrupar: Object.entries(AGRUPAR_COMISSAO).map(([valor, x]) => ({ valor, rotulo: x.titulo })),
    },
    filtros: { de, ate, agrupar },
  };
}

/* ------------------------------------------------------------------ PENDÊNCIAS */

const STATUS_PENDENCIA: Record<string, string> = { pendente: 'Aguardando importação', importada: 'Importada', descartada: 'Descartada' };

/**
 * Pendências administrativas (app.importacao_pendente: Teleport e Porto Atendimento cadastrados sem
 * cotação), com quanto tempo cada uma esperou. Antes, casa as que já têm apólice (igual ao quadro).
 * Filtros: período do cadastro, situação, grupo de produção.
 */
async function relatorioPendencias(request: FastifyRequest, q: Q, limite: number): Promise<Relatorio> {
  await casarPendencias(request);
  const de = dataValida(q.de);
  const ate = dataValida(q.ate);
  const grupo = inteiro(q.grupo);
  const status = STATUS_PENDENCIA[q.status ?? ''] ? q.status! : '';
  const filtros: Prisma.Sql[] = [];
  if (de) filtros.push(Prisma.sql`(p.criado_em AT TIME ZONE 'America/Sao_Paulo')::date >= ${de}::date`);
  if (ate) filtros.push(Prisma.sql`(p.criado_em AT TIME ZONE 'America/Sao_Paulo')::date <= ${ate}::date`);
  if (grupo) filtros.push(Prisma.sql`p.grupo_producao_id = ${grupo}`);
  if (status) filtros.push(Prisma.sql`p.status = ${status}`);
  const onde = filtros.length ? Prisma.sql`WHERE ${Prisma.join(filtros, ' AND ')}` : Prisma.empty;
  /** Dias de espera: até a resolução, ou até hoje se ainda aguarda. */
  const dias = Prisma.sql`(extract(epoch FROM coalesce(p.resolvido_em, now()) - p.criado_em) / 86400)`;

  const [linhas, [tot], opcoes] = await Promise.all([
    prisma.$queryRaw<
      {
        cadastro: Date;
        cliente: string;
        documento: string;
        telefone: string | null;
        tipo: string;
        ramo: string;
        grupo: string;
        local: string | null;
        produtor: string | null;
        cadastrador: string | null;
        status: string;
        dias: number;
        apolice: string | null;
        seguradora: string | null;
        resolvido_em: Date | null;
        resolvido_por: string | null;
        observacao: string | null;
      }[]
    >`
      SELECT p.criado_em AS cadastro, pe.nome AS cliente, pe.cpf_cnpj AS documento,
             (SELECT t.numero FROM app.pessoa_telefone t WHERE t.pessoa_id = pe.id ORDER BY t.principal DESC, t.id LIMIT 1) AS telefone,
             ts.nome::text AS tipo, r.nome::text AS ramo, g.nome::text AS grupo,
             coalesce(l.nome::text, pa.nome::text) AS local, coalesce(f.nome::text, pl.nome::text) AS produtor,
             u.name AS cadastrador, p.status, floor(${dias})::int AS dias,
             a.numero AS apolice, sg.nome::text AS seguradora, p.resolvido_em, ur.name AS resolvido_por, p.observacao
      FROM app.importacao_pendente p
      JOIN app.pessoa pe ON pe.id = p.pessoa_id
      JOIN app.tipo_seguro ts ON ts.id = p.tipo_seguro_id
      JOIN app.ramo r ON r.id = p.ramo_id
      JOIN app.grupo_producao g ON g.id = p.grupo_producao_id
      LEFT JOIN app.loja l ON l.id = p.loja_id
      LEFT JOIN app.pa_credi pa ON pa.id = p.pa_credi_id
      LEFT JOIN app.funcionario f ON f.id = p.funcionario_id
      LEFT JOIN app.produtor_loja pl ON pl.id = p.produtor_loja_id
      LEFT JOIN auth."user" u ON u.id = p.usuario_id
      LEFT JOIN auth."user" ur ON ur.id = p.resolvido_por
      LEFT JOIN app.apolice a ON a.id = p.apolice_id
      LEFT JOIN app.seguradora sg ON sg.id = a.seguradora_id
      ${onde}
      ORDER BY p.criado_em DESC
      LIMIT ${limite}`,
    prisma.$queryRaw<{ total: number; pendentes: number; importadas: number; media: string | null }[]>`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE p.status = 'pendente')::int AS pendentes,
             count(*) FILTER (WHERE p.status = 'importada')::int AS importadas,
             avg(${dias}) FILTER (WHERE p.status = 'importada')::text AS media
      FROM app.importacao_pendente p ${onde}`,
    opcoesComuns(),
  ]);
  const media = tot?.media === null || tot?.media === undefined ? null : Number(tot.media);

  return {
    resumo: [
      { rotulo: 'Pendências', valor: tot?.total ?? 0, tipo: 'inteiro', nota: `${(tot?.importadas ?? 0).toLocaleString('pt-BR')} importadas` },
      { rotulo: 'Aguardando importação', valor: tot?.pendentes ?? 0, tipo: 'inteiro' },
      {
        rotulo: 'Tempo médio até importar',
        valor: media === null ? null : Math.round(media * 10) / 10,
        tipo: 'inteiro',
        nota: media === null ? 'nenhuma importada' : 'dias',
      },
    ],
    colunas: [
      { titulo: 'Cadastro', tipo: 'data', largura: 12 },
      { titulo: 'Cliente', tipo: 'texto', largura: 34 },
      { titulo: 'CPF / CNPJ', tipo: 'documento', largura: 20 },
      { titulo: 'Telefone', tipo: 'telefone', largura: 16 },
      { titulo: 'Tipo', tipo: 'texto', largura: 13 },
      { titulo: 'Ramo', tipo: 'texto', largura: 14 },
      { titulo: 'Grupo', tipo: 'texto', largura: 20 },
      { titulo: 'Loja / PA', tipo: 'texto', largura: 24 },
      { titulo: 'Produtor', tipo: 'texto', largura: 24 },
      { titulo: 'Cadastrado por', tipo: 'texto', largura: 20 },
      { titulo: 'Situação', tipo: 'texto', largura: 20 },
      { titulo: 'Dias', tipo: 'inteiro', largura: 7 },
      { titulo: 'Apólice', tipo: 'texto', largura: 18 },
      { titulo: 'Seguradora', tipo: 'texto', largura: 18 },
      { titulo: 'Resolvida em', tipo: 'data', largura: 12 },
      { titulo: 'Resolvida por', tipo: 'texto', largura: 20 },
      { titulo: 'Observação', tipo: 'texto', largura: 40 },
    ],
    linhas: linhas.map((l) => [
      l.cadastro,
      l.cliente,
      l.documento,
      l.telefone,
      l.tipo,
      l.ramo,
      l.grupo,
      l.local,
      l.produtor,
      l.cadastrador,
      STATUS_PENDENCIA[l.status] ?? l.status,
      l.dias,
      l.apolice,
      l.seguradora,
      l.resolvido_em,
      l.status === 'importada' && l.resolvido_em && !l.resolvido_por ? 'Automático (importação)' : l.resolvido_por,
      l.observacao,
    ]),
    nomeArquivo: 'relatorio-pendencias',
    opcoes: {
      grupos: opcoes.grupos,
      status: Object.entries(STATUS_PENDENCIA).map(([valor, rotulo]) => ({ valor, rotulo })),
    },
    filtros: {},
  };
}

/* ------------------------------------------------------------------ PARCELAS PENDENTES (Financeiro) */

const AGRUPAR_PENDENTES: Record<string, { titulo: string; rotulo: Prisma.Sql; ordem: Prisma.Sql }> = {
  seguradora: { titulo: 'Seguradora', rotulo: Prisma.sql`c.seguradora`, ordem: Prisma.sql`sum(c.valor) DESC` },
  mes: { titulo: 'Previsão de pagamento', rotulo: Prisma.sql`coalesce(to_char(c.previsao_pagamento, 'YYYY-MM'), '(sem data)')`, ordem: Prisma.sql`1` },
  ramo: { titulo: 'Ramo', rotulo: Prisma.sql`coalesce(r.nome::text, c.produto, '(sem ramo)')`, ordem: Prisma.sql`sum(c.valor) DESC` },
  produtor: { titulo: 'Grupo de produção (Quiver)', rotulo: Prisma.sql`coalesce(c.grupo_producao, '(sem grupo)')`, ordem: Prisma.sql`sum(c.valor) DESC` },
  segurado: { titulo: 'Segurado', rotulo: Prisma.sql`coalesce(c.segurado, '(sem nome)')`, ordem: Prisma.sql`sum(c.valor) DESC` },
};

/**
 * Parcelas de comissão PENDENTES (app.comissao_pendente = último RptComissaoPend enviado; usuário,
 * 13/11/2026: "Financeiro pode colocar a de parcelas pendentes"). Vencida = previsão de pagamento antes
 * de hoje. Filtros: seguradora, ramo, situação (vencidas / a vencer), previsão de/até; tela agrupada,
 * planilha parcela a parcela.
 */
async function relatorioPendentes(q: Q, limite: number): Promise<Relatorio> {
  const de = dataValida(q.de);
  const ate = dataValida(q.ate);
  const ramo = inteiro(q.ramo);
  const seguradora = (q.seguradora ?? '').trim();
  const agrupar = AGRUPAR_PENDENTES[q.agrupar ?? ''] ? q.agrupar! : 'seguradora';
  const g = AGRUPAR_PENDENTES[agrupar]!;
  const filtros: Prisma.Sql[] = [Prisma.sql`true`];
  if (de) filtros.push(Prisma.sql`c.previsao_pagamento >= ${de}::date`);
  if (ate) filtros.push(Prisma.sql`c.previsao_pagamento <= ${ate}::date`);
  if (ramo) filtros.push(Prisma.sql`c.ramo_id = ${ramo}`);
  if (seguradora) filtros.push(Prisma.sql`c.seguradora = ${seguradora}`);
  if (q.situacao === 'vencidas') filtros.push(Prisma.sql`c.previsao_pagamento < current_date`);
  if (q.situacao === 'avencer') filtros.push(Prisma.sql`(c.previsao_pagamento >= current_date OR c.previsao_pagamento IS NULL)`);
  if (q.situacao === 'inadimplente') filtros.push(Prisma.sql`c.inadimplente`);
  const onde = Prisma.sql`WHERE ${Prisma.join(filtros, ' AND ')}`;
  const vencida = Prisma.sql`c.previsao_pagamento < current_date`;

  const [grupos, [tot], detalhe, segs, carga, opcoes] = await Promise.all([
    prisma.$queryRaw<{ rotulo: string; parcelas: number; valor: string | null; vencido: string | null }[]>`
      SELECT ${g.rotulo} AS rotulo, count(*)::int AS parcelas, sum(c.valor)::text AS valor, sum(c.valor) FILTER (WHERE ${vencida})::text AS vencido
      FROM app.comissao_pendente c LEFT JOIN app.ramo r ON r.id = c.ramo_id
      ${onde}
      GROUP BY 1 ORDER BY ${g.ordem}
      LIMIT ${LIMITE_TELA}`,
    prisma.$queryRaw<{ parcelas: number; valor: string | null; vencido: string | null; n_vencidas: number; grupos: number }[]>`
      SELECT count(*)::int AS parcelas, sum(c.valor)::text AS valor, sum(c.valor) FILTER (WHERE ${vencida})::text AS vencido,
             count(*) FILTER (WHERE ${vencida})::int AS n_vencidas, count(DISTINCT ${g.rotulo})::int AS grupos
      FROM app.comissao_pendente c LEFT JOIN app.ramo r ON r.id = c.ramo_id ${onde}`,
    limite > LIMITE_TELA
      ? prisma.$queryRaw<
          {
            previsao: Date | null;
            vencimento: Date | null;
            seguradora: string;
            segurado: string | null;
            apolice: string | null;
            endosso: string | null;
            proposta: string | null;
            documento: string | null;
            ramo: string | null;
            produto: string | null;
            parcela: string | null;
            tipo: string | null;
            valor: string;
            grupo: string | null;
            negocio: string | null;
            inadimplente: boolean;
            cancelamento: Date | null;
            motivo: string | null;
          }[]
        >`
          SELECT c.previsao_pagamento AS previsao, c.vencimento, c.seguradora, c.segurado, c.apolice, c.endosso, c.proposta,
                 c.documento::text AS documento, r.nome::text AS ramo, c.produto, c.parcela, c.tipo_parcela AS tipo, c.valor::text AS valor,
                 c.grupo_producao AS grupo, c.tipo_negocio AS negocio, c.inadimplente, c.data_cancelamento AS cancelamento, c.motivo_cancelamento AS motivo
          FROM app.comissao_pendente c LEFT JOIN app.ramo r ON r.id = c.ramo_id
          ${onde}
          ORDER BY c.previsao_pagamento NULLS LAST, c.seguradora, c.segurado
          LIMIT ${limite}`
      : Promise.resolve([]),
    prisma.$queryRaw<{ seguradora: string }[]>`SELECT DISTINCT seguradora FROM app.comissao_pendente ORDER BY 1`,
    prisma.$queryRaw<{ em: Date | null; arquivo: string | null }[]>`
      SELECT max(importado_em) AS em, max(arquivo) AS arquivo FROM app.comissao_pendente`,
    opcoesComuns(),
  ]);
  const total = num(tot?.valor);
  const vencido = num(tot?.vencido);
  const mesAno = (s: string) => (/^\d{4}-\d{2}$/.test(s) ? `${s.slice(5, 7)}/${s.slice(0, 4)}` : s);
  const em = carga[0]?.em ?? null;

  return {
    resumo: [
      {
        rotulo: 'Comissão pendente',
        valor: total,
        tipo: 'moeda',
        nota: `${(tot?.parcelas ?? 0).toLocaleString('pt-BR')} parcelas`,
      },
      {
        rotulo: 'Vencida (previsão já passou)',
        valor: vencido,
        tipo: 'moeda',
        nota: `${(tot?.n_vencidas ?? 0).toLocaleString('pt-BR')} parcelas`,
      },
      {
        rotulo: 'A vencer',
        valor: Math.round((total - vencido) * 100) / 100,
        tipo: 'moeda',
        nota: em
          ? `relatório enviado em ${em.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}`
          : 'nenhum relatório enviado',
      },
    ],
    colunas: [
      { titulo: g.titulo, tipo: 'texto', largura: 30 },
      { titulo: 'Parcelas', tipo: 'inteiro', largura: 10 },
      { titulo: 'Pendente', tipo: 'moeda', largura: 16 },
      { titulo: 'Vencido', tipo: 'moeda', largura: 16 },
      { titulo: '% do total', tipo: 'percentual', largura: 10 },
    ],
    linhas: grupos.map((x) => [
      agrupar === 'mes' ? mesAno(x.rotulo) : x.rotulo,
      x.parcelas,
      num(x.valor),
      x.vencido === null ? null : num(x.vencido),
      total ? num(x.valor) / total : null,
    ]),
    totalLinhas: tot?.grupos ?? grupos.length,
    planilha: {
      colunas: [
        { titulo: 'Previsão de pagamento', tipo: 'data', largura: 13 },
        { titulo: 'Vencimento', tipo: 'data', largura: 12 },
        { titulo: 'Seguradora', tipo: 'texto', largura: 22 },
        { titulo: 'Segurado', tipo: 'texto', largura: 38 },
        { titulo: 'Apólice', tipo: 'texto', largura: 20 },
        { titulo: 'Endosso', tipo: 'texto', largura: 10 },
        { titulo: 'Proposta', tipo: 'texto', largura: 12 },
        { titulo: 'Documento Quiver', tipo: 'texto', largura: 12 },
        { titulo: 'Ramo', tipo: 'texto', largura: 18 },
        { titulo: 'Produto', tipo: 'texto', largura: 24 },
        { titulo: 'Parcela', tipo: 'texto', largura: 8 },
        { titulo: 'Tipo de parcela', tipo: 'texto', largura: 14 },
        { titulo: 'Valor', tipo: 'moeda', largura: 14 },
        { titulo: 'Situação', tipo: 'texto', largura: 10 },
        { titulo: 'Grupo de produção (Quiver)', tipo: 'texto', largura: 26 },
        { titulo: 'Tipo de negócio', tipo: 'texto', largura: 24 },
        { titulo: 'Inadimplente', tipo: 'texto', largura: 11 },
        { titulo: 'Cancelamento', tipo: 'data', largura: 12 },
        { titulo: 'Motivo do cancelamento', tipo: 'texto', largura: 26 },
      ],
      linhas: detalhe.map((d) => [
        d.previsao,
        d.vencimento,
        d.seguradora,
        d.segurado,
        d.apolice,
        d.endosso,
        d.proposta,
        d.documento,
        d.ramo,
        d.produto,
        d.parcela,
        d.tipo,
        num(d.valor),
        d.previsao && d.previsao.toISOString().slice(0, 10) < hoje() ? 'Vencida' : 'A vencer',
        d.grupo,
        d.negocio,
        d.inadimplente ? 'Sim' : 'Não',
        d.cancelamento,
        d.motivo,
      ]),
    },
    nomeArquivo: 'parcelas-pendentes',
    opcoes: {
      ramos: opcoes.ramos,
      seguradorasQuiver: segs.map((s) => ({ valor: s.seguradora, rotulo: s.seguradora })),
      situacoes: [
        { valor: 'vencidas', rotulo: 'Vencidas' },
        { valor: 'avencer', rotulo: 'A vencer' },
        { valor: 'inadimplente', rotulo: 'Inadimplentes' },
      ],
      agrupar: Object.entries(AGRUPAR_PENDENTES).map(([valor, x]) => ({ valor, rotulo: x.titulo })),
    },
    filtros: { agrupar },
  };
}

/* ------------------------------------------------------------------ ROTAS */

const RELATORIOS: Record<string, { tela: string; aba: string; gerar: (req: FastifyRequest, q: Q, limite: number) => Promise<Relatorio> }> = {
  clientes: { tela: 'relatorio_clientes', aba: 'Clientes', gerar: (_r, q, l) => relatorioClientes(q, l) },
  comissao: { tela: 'relatorio_comissao', aba: 'Comissão recebida', gerar: (_r, q, l) => relatorioComissao(q, l) },
  pendencias: { tela: 'relatorio_pendencias', aba: 'Pendências', gerar: relatorioPendencias },
  // Financeiro › Parcelas pendentes (/financeiro/parcelas-pendentes): parcelas de comissão pendentes.
  pendentes: { tela: 'parcelas_pendentes', aba: 'Parcelas pendentes', gerar: (_r, q, l) => relatorioPendentes(q, l) },
};

/** Valor da célula na planilha: documento e telefone formatados, data como Date. */
function celulaPlanilha(v: Celula, tipo: Tipo): Celula {
  if (v === null || v === undefined) return null;
  if (tipo === 'documento' && typeof v === 'string') {
    const s = v.replace(/\D/g, '');
    if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  if (tipo === 'telefone' && typeof v === 'string') {
    const d = v.replace(/\D/g, '');
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  if (tipo === 'percentual' && typeof v === 'number') return Math.round(v * 1000) / 10;
  return v;
}

export async function rotasRelatorios(app: FastifyInstance) {
  /**
   * Financeiro › enviar o relatório de comissões PENDENTES do Quiver (RptComissaoPend, CSV ou XLSX).
   * Corpo: { arquivo: { nome, conteudo (base64) }, simular? }. Substitui a carga anterior inteira.
   */
  app.post('/api/financeiro/pendentes/importar', { preHandler: exigirPermissao('parcelas_pendentes', 'incluir'), bodyLimit: 60 * 1024 * 1024 }, async (request) => {
    const corpo = request.body as { arquivo?: { nome?: unknown; conteudo?: unknown }; simular?: unknown } | null;
    const a = corpo?.arquivo;
    if (!a || typeof a.nome !== 'string' || typeof a.conteudo !== 'string') throw Object.assign(new Error('Arquivo inválido.'), { statusCode: 400 });
    return importarPendentes(Buffer.from(a.conteudo, 'base64'), a.nome, request.sessao!.user.id, corpo?.simular === true);
  });

  for (const [chave, r] of Object.entries(RELATORIOS)) {
    app.get(`/api/relatorios/${chave}`, { preHandler: exigirPermissao(r.tela, 'visualizar') }, async (request) => {
      const q = request.query as Q;
      const rel = await r.gerar(request, q, LIMITE_TELA);
      // Quantas linhas há sem o limite da tela (agrupados: o que o relatório disser; senão, o 1º número).
      const total = rel.planilha ? (rel.totalLinhas ?? rel.linhas.length) : (rel.resumo[0]!.valor ?? 0);
      return {
        resumo: rel.resumo,
        colunas: rel.colunas,
        // Datas como "AAAA-MM-DD" (a tela formata).
        linhas: rel.linhas.map((l) => l.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c))),
        total,
        opcoes: rel.opcoes,
        filtros: rel.filtros,
        /** A planilha traz mais detalhe que a tela (comissão: parcela a parcela). */
        planilhaDetalhada: !!rel.planilha,
      };
    });

    app.get(`/api/relatorios/${chave}/exportar`, { preHandler: exigirPermissao(r.tela, 'visualizar') }, async (request, reply: FastifyReply) => {
      const rel = await r.gerar(request, request.query as Q, LIMITE_PLANILHA);
      const p = rel.planilha ?? { colunas: rel.colunas, linhas: rel.linhas };
      const arquivo = gerarXlsx(
        r.aba,
        p.colunas.map((c) => ({ titulo: c.titulo + (c.tipo === 'percentual' ? ' (%)' : ''), largura: c.largura })),
        p.linhas.map((l) => l.map((v, i) => celulaPlanilha(v, p.colunas[i]!.tipo))),
      );
      return reply
        .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('content-disposition', `attachment; filename="${rel.nomeArquivo}${/\d{4}-\d{2}-\d{2}$/.test(rel.nomeArquivo) ? '' : `-${hoje()}`}.xlsx"`)
        .header('cache-control', 'no-store')
        .send(arquivo);
    });
  }
}
