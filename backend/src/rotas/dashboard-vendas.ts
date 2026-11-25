import type { FastifyInstance } from 'fastify';
import { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { exigirPermissao } from '../lib/permissao';
import { periodoValido } from './clientes-consulta';

/**
 * Dashboard VENDAS DE CARROS × SEGUROS (usuário, 11/11/2026). Vendas = app.venda_veiculo (cópia do
 * DTWH, npm run importar:vendas). Uma venda tem SEGURO quando o comprador (CPF/CNPJ) tem apólice de
 * ramo com veículo (Auto, Caminhão…), não cancelada, com início de vigência de 7 dias antes a 45 dias
 * depois da nota. Devoluções (sinal -1) descontam das vendas. Período pela data da nota.
 */

const JANELA_ANTES = 7;
const JANELA_DEPOIS = 45;

const AGRUPAMENTOS: Record<string, { titulo: string; rotulo: Prisma.Sql; chave: Prisma.Sql }> = {
  loja: { titulo: 'Loja', rotulo: Prisma.sql`coalesce(l.nome::text, v.loja_origem)`, chave: Prisma.sql`coalesce(l.id::text, v.loja_origem)` },
  bandeira: { titulo: 'Bandeira', rotulo: Prisma.sql`coalesce(b.nome::text, 'Sem bandeira')`, chave: Prisma.sql`coalesce(b.id::text, 'n')` },
  vendedor: {
    titulo: 'Vendedor',
    rotulo: Prisma.sql`coalesce(fl.nome, v.vendedor_nome, 'Sem vendedor') || coalesce(' · ' || l.nome::text, '')`,
    chave: Prisma.sql`coalesce(fl.id::text, v.vendedor_nome, 'n')`,
  },
  tipo: {
    titulo: 'Tipo de venda',
    rotulo: Prisma.sql`CASE v.tipo_venda WHEN 'VN' THEN 'Novos' WHEN 'VU' THEN 'Usados' ELSE 'Venda direta' END`,
    chave: Prisma.sql`v.tipo_venda`,
  },
};

/**
 * Card clicado: tipo de venda (VN/VU/VD). "s" (Com seguro) não filtra as notas — senão a conversão
 * daria 100% em toda linha: mostra só as linhas que têm seguro, ordenadas por quantos.
 */
function recorte(r: unknown): Prisma.Sql {
  const s = String(r ?? '');
  if (s === 'VN' || s === 'VU' || s === 'VD') return Prisma.sql`v.tipo_venda = ${s}`;
  return Prisma.sql`true`;
}

export async function rotasDashboardVendas(app: FastifyInstance) {
  app.get('/api/dashboard/vendas', { preHandler: exigirPermissao('dashboard', 'visualizar') }, async (request) => {
    const q = request.query as { verPor?: string; periodo?: string; recorte?: string };
    const chave = q.verPor && AGRUPAMENTOS[q.verPor] ? q.verPor : 'loja';
    const ag = AGRUPAMENTOS[chave]!;

    const meses = await prisma.$queryRaw<{ mes: string }[]>`SELECT DISTINCT to_char(data, 'YYYY-MM') AS mes FROM app.venda_veiculo ORDER BY 1 DESC`;
    const esteMes = new Date().toISOString().slice(0, 7);
    const padrao = meses.find((m) => m.mes <= esteMes)?.mes ?? meses[0]?.mes ?? esteMes;
    const periodo = periodoValido(q.periodo) ?? periodoValido(padrao)!;
    const anos = [...new Set([...meses.map((m) => m.mes.slice(0, 4)), esteMes.slice(0, 4)])].sort().reverse();

    // Cada nota do período + se tem seguro (apólice de veículo do comprador na janela) e o prêmio dela.
    const base = Prisma.sql`
      FROM app.venda_veiculo v
      LEFT JOIN app.loja l ON l.id = v.loja_id
      LEFT JOIN app.bandeira b ON b.id = l.bandeira_id
      LEFT JOIN app.funcionario_loja fl ON fl.id = v.funcionario_loja_id
      LEFT JOIN LATERAL (
        SELECT count(*) > 0 AS seguro, min(a.id) AS apolice_id
        FROM app.pessoa p
        JOIN app.apolice a ON a.pessoa_id = p.id
        JOIN app.ramo r ON r.id = a.ramo_id AND r.dados_veiculo
        JOIN app.status_apolice s ON s.id = a.status_apolice_id AND s.nome::text NOT ILIKE 'cancel%'
        WHERE v.sinal = 1 AND p.cpf_cnpj = v.cliente_documento
          AND a.inicio_vigencia BETWEEN v.data - ${JANELA_ANTES}::int AND v.data + ${JANELA_DEPOIS}::int
      ) x ON true
      WHERE v.data >= ${periodo.de}::date AND v.data < ${periodo.ate}::date`;

    const [numeros, linhas] = await Promise.all([
      prisma.$queryRaw<{ vendas: number; devolucoes: number; novos: number; usados: number; diretas: number; com_seguro: number; apolices: number; premio: string | null }[]>`
        SELECT sum(v.sinal)::int AS vendas,
               count(*) FILTER (WHERE v.sinal = -1)::int AS devolucoes,
               coalesce(sum(v.sinal) FILTER (WHERE v.tipo_venda = 'VN'), 0)::int AS novos,
               coalesce(sum(v.sinal) FILTER (WHERE v.tipo_venda = 'VU'), 0)::int AS usados,
               coalesce(sum(v.sinal) FILTER (WHERE v.tipo_venda = 'VD'), 0)::int AS diretas,
               count(*) FILTER (WHERE x.seguro)::int AS com_seguro,
               count(DISTINCT x.apolice_id)::int AS apolices,
               (SELECT sum(ap.premio_liquido) FROM app.apolice ap WHERE ap.id = ANY (array_agg(x.apolice_id)))::text AS premio
        ${base}`,
      prisma.$queryRaw<{ chave: string; rotulo: string; vendas: number; com_seguro: number; apolices: number }[]>`
        SELECT ${ag.chave} AS chave, ${ag.rotulo} AS rotulo,
               sum(v.sinal)::int AS vendas,
               count(*) FILTER (WHERE x.seguro)::int AS com_seguro,
               count(DISTINCT x.apolice_id)::int AS apolices
        ${base} AND ${recorte(q.recorte)}
        GROUP BY 1, 2
        ${q.recorte === 's' ? Prisma.sql`HAVING count(*) FILTER (WHERE x.seguro) > 0 ORDER BY com_seguro DESC, vendas DESC, rotulo` : Prisma.sql`ORDER BY vendas DESC, rotulo`}`,
    ]);

    const n = numeros[0]!;
    return {
      periodo: periodo.texto,
      anos,
      recorte: ['VN', 'VU', 'VD', 's'].includes(String(q.recorte)) ? String(q.recorte) : '',
      numeros: {
        vendas: n.vendas ?? 0,
        devolucoes: n.devolucoes,
        novos: n.novos,
        usados: n.usados,
        diretas: n.diretas,
        comSeguro: n.com_seguro,
        apolices: n.apolices,
        premio: Number(n.premio ?? 0),
      },
      janela: { antes: JANELA_ANTES, depois: JANELA_DEPOIS },
      verPor: chave,
      opcoesVerPor: Object.entries(AGRUPAMENTOS).map(([valor, a]) => ({ valor, rotulo: a.titulo })),
      linhas: linhas.map((l) => ({ chave: l.chave, rotulo: l.rotulo, vendas: l.vendas, comSeguro: l.com_seguro, apolices: l.apolices })),
    };
  });
}
