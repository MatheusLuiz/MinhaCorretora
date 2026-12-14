import { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { gerarXlsx } from '../util/xlsx';

/**
 * Dashboard COMISSÃO SEM VÍNCULO (usuário, 03/12/2026: "preciso de uma dashboard que me mostre as comissões pagas sem
 * vínculos"). Comissão dos extratos das seguradoras (comissao_recebida, origem 'extrato') que NÃO casou com apólice do
 * sistema (apolice_id nulo), no ciclo dez–nov. Três situações:
 *  - "Cliente cadastrado, falta a apólice": o segurado do extrato existe no sistema (mesmo nome sem acento, ou CPF/CNPJ),
 *    mas a apólice daquele nº não (renovação/endosso/outro produto ainda não importado do Quiver, ou nº diferente);
 *  - "Cliente não cadastrado": nem o segurado está no sistema;
 *  - "Sem nº de apólice": ajuste, bônus, campanha ou pagamento em bloco (Zurich 9999999, Porto "0/0", BRF) — não há
 *    apólice para ligar.
 * A apólice SEM número do mesmo segurado já é ligada na importação (app.fn_comissao_casar_pelo_cliente, 03/12/2026).
 * A seguradora é a do ARQUIVO do extrato (a marca da linha pode ser Azul/Itaú no grupo Porto).
 */

/** Ciclo de uma data "AAAA-MM-DD": dezembro já é do ciclo do ano seguinte. */
const cicloDe = (iso: string) => Number(iso.slice(0, 4)) + (iso.slice(5, 7) === '12' ? 1 : 0);

export const SITUACOES = {
  cliente: 'Cliente cadastrado, falta a apólice',
  semCliente: 'Cliente não cadastrado',
  semNumero: 'Sem nº de apólice',
} as const;

export type FiltrosSemVinculo = { ciclo?: string; seguradora?: string };

async function filtros(q: FiltrosSemVinculo) {
  const lim = await prisma.$queryRaw<{ ciclos: string[] | null }[]>`
    SELECT array_agg(DISTINCT to_char(data_recebimento + interval '1 month', 'YYYY')) AS ciclos
      FROM app.comissao_recebida WHERE origem = 'extrato'`;
  const ciclos = (lim[0]?.ciclos ?? []).map(Number).sort((a, b) => b - a);
  // padrão: o ciclo do mês passado (no começo de dezembro o ciclo novo ainda está vazio)
  const hoje = new Date();
  const mesPassado = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  const pedido = Number(q.ciclo);
  const ciclo = ciclos.includes(pedido) ? pedido : ciclos.includes(cicloDe(mesPassado)) ? cicloDe(mesPassado) : (ciclos[0] ?? cicloDe(mesPassado));
  const seguradora = Number(q.seguradora) > 0 ? Number(q.seguradora) : null;
  const doCiclo = Prisma.sql`c.origem = 'extrato' AND c.data_recebimento >= ${`${ciclo - 1}-12-01`}::date
    AND c.data_recebimento < ${`${ciclo}-12-01`}::date`;
  const onde = Prisma.sql`${doCiclo} ${seguradora ? Prisma.sql`AND f.seguradora_id = ${seguradora}` : Prisma.empty}`;
  return { ciclo, ciclos, seguradora, doCiclo, onde };
}

/**
 * Bônus de comissão (usuário com a Deny, 10/12/2026): tipo de linha que a tabela app.comissao_tipo_bonus marca para a
 * seguradora do arquivo (Tokio "GANHE MAIS"/"CAMPANHA", Yelum "Comissao Adicional", Allianz "Sem detalhamento"). Não é
 * de apólice: fica FORA desta dashboard e soma no card "Bônus de comissão" do Comparativo. Precisa do "f" (arquivo).
 */
// origem 'bonus' (10/12/2026): bônus informado só por e-mail (Sancor), lançado sem arquivo.
export const BONUS = Prisma.sql`(c.origem = 'bonus' OR EXISTS (SELECT 1 FROM app.comissao_tipo_bonus tb WHERE tb.seguradora_id = f.seguradora_id AND tb.tipo_parcela = c.tipo_parcela))`;

/** Linha sem nº de apólice (ajuste, bônus, campanha, bloco). */
const SEM_NUMERO = Prisma.sql`(c.apolice IS NULL OR btrim(c.apolice) IN ('', '0/0') OR c.apolice ~ '^9{7}$')`;

/**
 * Linhas sem vínculo do filtro, já com a situação (CTE "sv": seguradora_id, seguradora, situacao, apolice, conhecido, …).
 * A situação é do Nº DA APÓLICE, não da linha (usuário, 03/12/2026: a Zurich escreveu o nome de um jeito e depois
 * "FULANA DE TAL" na mesma apólice, que aparecia duas vezes): se algum nome/CPF daquele nº é de cliente
 * cadastrado, a apólice inteira é "Cliente cadastrado, falta a apólice".
 */
const comSituacao = (onde: Prisma.Sql) => Prisma.sql`
  WITH nomes AS MATERIALIZED (SELECT DISTINCT upper(public.unaccent(btrim(nome))) AS n FROM app.pessoa),
  sv0 AS (
    SELECT f.seguradora_id, s.nome::text AS seguradora,
           (nm.n IS NOT NULL OR doc.id IS NOT NULL) AS conhecido,
           CASE WHEN ${SEM_NUMERO} THEN NULL ELSE c.apolice END AS apolice,
           c.tipo_parcela, c.cliente, r.nome::text AS ramo_nome, c.produto, c.ramo, c.data_recebimento, c.valor
      FROM app.comissao_recebida c
      JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
      JOIN app.seguradora s ON s.id = f.seguradora_id
      LEFT JOIN app.ramo r ON r.id = c.ramo_id
      LEFT JOIN nomes nm ON nm.n = upper(public.unaccent(btrim(c.cliente)))
      LEFT JOIN app.pessoa doc ON nullif(c.cliente_documento, '') IS NOT NULL AND doc.cpf_cnpj = c.cliente_documento
     WHERE ${onde} AND c.apolice_id IS NULL AND NOT ${BONUS}),
  sv AS (
    SELECT sv0.*,
           CASE WHEN apolice IS NULL THEN ${SITUACOES.semNumero}
                WHEN bool_or(conhecido) OVER (PARTITION BY seguradora_id, apolice) THEN ${SITUACOES.cliente}
                ELSE ${SITUACOES.semCliente} END AS situacao
      FROM sv0)`;

type LinhaApolice = {
  seguradora: string;
  situacao: string;
  apolice: string | null;
  cliente: string | null;
  ramo: string | null;
  de: string;
  ate: string;
  linhas: number;
  valor: number;
};

async function apolicesSemVinculo(onde: Prisma.Sql, limite: number): Promise<LinhaApolice[]> {
  const r = await prisma.$queryRaw<(Omit<LinhaApolice, 'valor'> & { valor: string })[]>`
    ${comSituacao(onde)}
    SELECT seguradora, situacao, apolice,
           CASE WHEN apolice IS NULL THEN coalesce(min(tipo_parcela), 'Ajuste')
                ELSE coalesce(min(cliente) FILTER (WHERE conhecido), min(cliente)) END AS cliente,
           CASE WHEN apolice IS NULL THEN NULL ELSE coalesce(min(ramo_nome), min(produto), min(ramo)) END AS ramo,
           to_char(min(data_recebimento), 'YYYY-MM-DD') AS de, to_char(max(data_recebimento), 'YYYY-MM-DD') AS ate,
           count(*)::int AS linhas, sum(valor)::text AS valor
      FROM sv
     GROUP BY seguradora, situacao, apolice
     ORDER BY sum(valor) DESC
     LIMIT ${limite}`;
  return r.map((x) => ({ ...x, valor: Number(x.valor) }));
}

/** A tela: cards, por seguradora, por mês e as apólices (as 300 de maior valor). */
export async function semVinculo(q: FiltrosSemVinculo) {
  const { ciclo, ciclos, seguradora, doCiclo, onde } = await filtros(q);
  const n = (s: string | null | undefined) => Number(s ?? 0);
  const [tot] = await prisma.$queryRaw<{ recebido: string | null; ultimo: string | null }[]>`
    SELECT sum(c.valor)::text AS recebido, to_char(max(c.data_recebimento), 'YYYY-MM-DD') AS ultimo
      FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
     WHERE ${onde}`;
  const porSituacao = await prisma.$queryRaw<{ situacao: string; valor: string; apolices: number }[]>`
    ${comSituacao(onde)}
    SELECT situacao, sum(valor)::text AS valor, count(DISTINCT (seguradora_id, apolice))::int AS apolices FROM sv GROUP BY 1`;
  const sit = (k: string) => porSituacao.find((x) => x.situacao === k);
  const porSeguradora = await prisma.$queryRaw<{ id: number; nome: string; recebido: string; sem: string; apolices: number }[]>`
    SELECT s.id, s.nome::text AS nome, sum(c.valor)::text AS recebido,
           coalesce(sum(c.valor) FILTER (WHERE c.apolice_id IS NULL AND NOT ${BONUS}), 0)::text AS sem,
           count(DISTINCT c.apolice) FILTER (WHERE c.apolice_id IS NULL AND NOT ${BONUS} AND NOT ${SEM_NUMERO})::int AS apolices
      FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id JOIN app.seguradora s ON s.id = f.seguradora_id
     WHERE ${doCiclo}
     GROUP BY 1, 2
     ORDER BY coalesce(sum(c.valor) FILTER (WHERE c.apolice_id IS NULL AND NOT ${BONUS}), 0) DESC, sum(c.valor) DESC`;
  const porMes = await prisma.$queryRaw<{ mes: string; recebido: string; sem: string }[]>`
    SELECT to_char(c.data_recebimento, 'YYYY-MM') AS mes, sum(c.valor)::text AS recebido,
           coalesce(sum(c.valor) FILTER (WHERE c.apolice_id IS NULL AND NOT ${BONUS}), 0)::text AS sem
      FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
     WHERE ${onde}
     GROUP BY 1 ORDER BY 1`;
  const cliente = { valor: n(sit(SITUACOES.cliente)?.valor), apolices: sit(SITUACOES.cliente)?.apolices ?? 0 };
  const semCliente = { valor: n(sit(SITUACOES.semCliente)?.valor), apolices: sit(SITUACOES.semCliente)?.apolices ?? 0 };
  const semNumero = { valor: n(sit(SITUACOES.semNumero)?.valor) };
  return {
    ciclo,
    ciclos,
    seguradora,
    numeros: {
      recebido: n(tot?.recebido),
      ultimo: tot?.ultimo ?? null,
      semVinculo: cliente.valor + semCliente.valor + semNumero.valor,
      cliente,
      semCliente,
      semNumero,
    },
    porSeguradora: porSeguradora.map((s) => ({ id: s.id, nome: s.nome, recebido: n(s.recebido), semVinculo: n(s.sem), apolices: s.apolices })),
    porMes: porMes.map((m) => ({ mes: m.mes, recebido: n(m.recebido), semVinculo: n(m.sem) })),
    apolices: await apolicesSemVinculo(onde, 300),
  };
}

/** Excel com TODAS as apólices sem vínculo do filtro (para o time cadastrar/corrigir no Quiver). */
export async function planilhaSemVinculo(q: FiltrosSemVinculo): Promise<{ arquivo: Buffer; nome: string }> {
  const { ciclo, onde } = await filtros(q);
  const linhas = await apolicesSemVinculo(onde, 100_000);
  const data = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const arquivo = gerarXlsx(
    'Sem vínculo',
    [
      { titulo: 'Seguradora', largura: 18 },
      { titulo: 'Situação', largura: 32 },
      { titulo: 'Nº da apólice (extrato)', largura: 26 },
      { titulo: 'Cliente (extrato)', largura: 40 },
      { titulo: 'Ramo / produto', largura: 22 },
      { titulo: 'Primeiro pagamento', largura: 12 },
      { titulo: 'Último pagamento', largura: 12 },
      { titulo: 'Lançamentos', largura: 10, formato: 'inteiro' },
      { titulo: 'Comissão (R$)', largura: 14, formato: 'moeda' },
    ],
    linhas.map((l) => [l.seguradora, l.situacao, l.apolice, l.cliente, l.ramo, data(l.de), data(l.ate), l.linhas, l.valor]),
  );
  return { arquivo, nome: `comissao-sem-vinculo-${ciclo - 1}-${ciclo}.xlsx` };
}

/** Só o total sem vínculo do ciclo padrão e quantas apólices (com nº) faltam, para o cartão da tela Início. */
export async function totalSemVinculo() {
  const { ciclo, onde } = await filtros({});
  const [t] = await prisma.$queryRaw<{ valor: string | null; apolices: number }[]>`
    SELECT sum(c.valor)::text AS valor,
           count(DISTINCT (f.seguradora_id, btrim(c.apolice))) FILTER (WHERE NOT ${SEM_NUMERO})::int AS apolices
      FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
     WHERE ${onde} AND c.apolice_id IS NULL AND NOT ${BONUS}`;
  return { ciclo, valor: Number(t?.valor ?? 0), apolices: t?.apolices ?? 0 };
}
