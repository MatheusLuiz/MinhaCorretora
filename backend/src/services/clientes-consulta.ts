import { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { gerarXlsx } from '../util/xlsx';
import { idPositivo } from '../util/validacao';
import { documentoFormatado, telefoneFormatado } from '../util/formatos';
import { CONTA_PRODUCAO, apolicesDoRecorte, periodoValido, produtoValido, ramoValido } from './producao';

/**
 * Consulta de clientes (tela "pessoa", Buscar cliente) e exportação em Excel. Só leitura.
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
 * Filtro vindo do dashboard (verPor + valor = a linha clicada). O cliente
 * precisa ter apólice VIGENTE daquele agrupamento, o mesmo critério da tabela
 * do dashboard, para os números baterem. Devolve a condição sobre a apólice "a".
 */
function condicaoDrill(verPor: string | undefined, valor: string | undefined): Prisma.Sql | null {
  if (!verPor || !valor) return null;
  const id = idPositivo(valor);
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

export interface FiltrosClientes {
  busca?: string;
  situacao?: string;
  verPor?: string;
  valor?: string;
  /** Período da produção (drill do dashboard): conta as apólices do período em vez das vigentes. */
  periodo?: string;
  /** Data do período do drill: "emissao" ou início de vigência (padrão; 07/12/2026). */
  data?: string;
  /** Card clicado no dashboard de produção (ver recorteCard). */
  recorte?: string;
  /** Filtro "Produto" do dashboard de produção: seguros (padrão) ou consorcio. */
  produto?: string;
  /** Filtro "Ramo" do dashboard de produção (id; 09/12/2026). */
  ramo?: string;
}

/** WHERE da lista (e da exportação) + condição das apólices contadas em "vigentes". */
function montarFiltros(q: FiltrosClientes): { onde: Prisma.Sql; condApolice: Prisma.Sql; drill: boolean } {
  const busca = String(q.busca ?? '')
    .trim()
    .slice(0, 100);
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
  const periodo = drill ? periodoValido(q.periodo, q.data) : null;
  // Sem período: apólices VIGENTES do agrupamento (sem cartões). Com período (dashboard de produção):
  // as do período no recorte do card, com a mesma regra do dashboard (apolicesDoRecorte).
  const base = periodo
    ? apolicesDoRecorte(periodo, q.recorte, produtoValido(q.produto), ramoValido(q.ramo))
    : Prisma.sql`s.efeito = 'vigente' AND ${CONTA_PRODUCAO}`;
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

/**
 * Lista de clientes. Busca por nome (sem acento), CPF/CNPJ, telefone, e-mail
 * ou número de apólice. Filtros: situação e a linha clicada no
 * dashboard (verPor + valor). 50 por página. Com o filtro do dashboard,
 * "vigentes" conta só as apólices vigentes daquela linha.
 */
export async function listarClientes(q: FiltrosClientes & { pagina?: string }) {
  const pagina = idPositivo(q.pagina) ?? 1;
  const { onde, condApolice } = montarFiltros(q);

  const [linhas, total] = await Promise.all([
    consultarClientes(onde, condApolice, TAMANHO_PAGINA, (pagina - 1) * TAMANHO_PAGINA),
    prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total
      FROM app.pessoa p JOIN app.vw_pessoa_situacao v ON v.pessoa_id = p.id
      ${onde}`,
  ]);

  return {
    itens: linhas.map((l) => ({
      ...l,
      proximoVencimento: l.proximo_vencimento ? l.proximo_vencimento.toISOString().slice(0, 10) : null,
      proximo_vencimento: undefined,
    })),
    total: total[0]?.total ?? 0,
    pagina,
    tamanhoPagina: TAMANHO_PAGINA,
  };
}

/** Os clientes da lista atual (mesmos filtros, todas as páginas) em Excel (.xlsx), com o nome do arquivo. */
export async function planilhaClientes(q: FiltrosClientes & { nome?: string }): Promise<{ arquivo: Buffer; nome: string }> {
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
  return { arquivo, nome: `clientes${sufixo ? `-${sufixo}` : ''}-${hoje}.xlsx` };
}
