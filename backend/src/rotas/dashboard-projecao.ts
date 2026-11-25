import type { FastifyInstance } from 'fastify';
import { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { exigirPermissao } from '../lib/permissao';
import { gerarXlsx } from '../lib/xlsx';
import { AGRUPAMENTOS, CANCELADA, CONTA_PRODUCAO, documentoFormatado, telefoneFormatado } from './clientes-consulta';

/**
 * Dashboard de PROJEÇÃO DE RENOVAÇÃO (usuário, 12/11/2026).
 *
 * Ciclo da corretora = dezembro a novembro ("os fechamentos da corretora sempre se encerram em novembro");
 * ciclo N = dez/(N-1) a nov/N. TUDO o que foi produzido no ciclo anterior (seguro novo, prospecção e
 * renovação; sem canceladas e sem cartões, o mesmo critério do dashboard de produção) vira 100%
 * PROJEÇÃO DE RENOVAÇÃO no ciclo N, no mesmo mês do início de vigência + 1 ano.
 * RENOVADO = apólice do ciclo N cujo TIPO é Renovação (o tipo vem do Quiver: "Tipo de Negócio" e o
 * grupo de produção), sem canceladas e sem cartões, pelo mês do início de vigência.
 * 3 números (projeção, renovado, % atingido até o mês atual) e UMA tabela "Ver por" (Mês ou agrupamentos).
 */

// "Corretor (fechamento)" saiu do Ver por (usuário, 12/11/2026).
const VER_POR = ['mes', 'grupo', 'seguradora', 'ramo'] as const;
const RENOVACAO = Prisma.sql`a.tipo_seguro_id IN (SELECT tx.id FROM app.tipo_seguro tx WHERE tx.exige_apolice_anterior AND tx.nome::text ILIKE 'renova%')`;

/** Ciclo N: de dez/(N-1) até dez/N (exclusivo). */
const limites = (n: number) => ({ de: `${n - 1}-12-01`, ate: `${n}-12-01` });

/** Ciclo de uma data "AAAA-MM-DD": dezembro já é do ciclo do ano seguinte. */
const cicloDe = (iso: string) => Number(iso.slice(0, 4)) + (iso.slice(5, 7) === '12' ? 1 : 0);

const hojeSP = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/**
 * Apólices do ciclo: "p" = projetadas (produção do ciclo anterior, ref = início + 1 ano) e
 * "r" = renovadas (renovações do ciclo, ref = início). a = apólice, para os joins do "Ver por".
 */
function baseDoCiclo(n: number): Prisma.Sql {
  const atual = limites(n);
  const anterior = limites(n - 1);
  return Prisma.sql`
    SELECT 'p'::text AS k, (a.inicio_vigencia + interval '1 year')::date AS ref, a.*
    FROM app.apolice a
    WHERE a.inicio_vigencia >= ${anterior.de}::date AND a.inicio_vigencia < ${anterior.ate}::date
      AND ${CONTA_PRODUCAO} AND NOT ${CANCELADA}
    UNION ALL
    SELECT 'r'::text, a.inicio_vigencia, a.*
    FROM app.apolice a
    WHERE a.inicio_vigencia >= ${atual.de}::date AND a.inicio_vigencia < ${atual.ate}::date
      AND ${RENOVACAO} AND ${CONTA_PRODUCAO} AND NOT ${CANCELADA}`;
}

/** Chave / rótulo / join de um "Ver por" (Mês = mês de referência "AAAA-MM"). */
function agrupamento(verPor: string) {
  if (verPor === 'mes') return { titulo: 'Mês', chave: Prisma.sql`to_char(a.ref, 'YYYY-MM')`, rotulo: Prisma.sql`to_char(a.ref, 'YYYY-MM')`, join: Prisma.empty };
  return AGRUPAMENTOS[verPor]!;
}

export async function rotasDashboardProjecao(app: FastifyInstance) {
  app.get('/api/dashboard/projecao', { preHandler: exigirPermissao('dashboard', 'visualizar') }, async (request) => {
    const q = request.query as { ciclo?: string; verPor?: string };
    const hoje = hojeSP();
    const cicloAtual = cicloDe(hoje);

    // Ciclos com produção no ciclo anterior (base da projeção), até o próximo ciclo.
    const [{ min }] = await prisma.$queryRaw<{ min: string | null }[]>`SELECT to_char(min(inicio_vigencia), 'YYYY-MM-DD') AS min FROM app.apolice`;
    const primeiro = min ? cicloDe(min) + 1 : cicloAtual;
    const ciclos: number[] = [];
    for (let c = cicloAtual + 1; c >= primeiro; c--) ciclos.push(c);
    const pedido = Number(q.ciclo);
    // Padrão: o próximo ciclo (a projeção do ano seguinte).
    const ciclo = ciclos.includes(pedido) ? pedido : cicloAtual + 1;

    const verPor = (VER_POR as readonly string[]).includes(q.verPor ?? '') ? q.verPor! : 'mes';
    const ag = agrupamento(verPor);
    const base = baseDoCiclo(ciclo);
    // Até onde comparar o renovado com o projetado: fim do mês atual (ciclo passado = inteiro).
    const mesAtual = hoje.slice(0, 7);

    const [numeros, linhas] = await Promise.all([
      prisma.$queryRaw<{ projetado: number; renovado: number; projetado_ate: number; premio_projetado: string | null; premio_renovado: string | null }[]>`
        SELECT count(*) FILTER (WHERE a.k = 'p')::int AS projetado,
               count(*) FILTER (WHERE a.k = 'r')::int AS renovado,
               count(*) FILTER (WHERE a.k = 'p' AND to_char(a.ref, 'YYYY-MM') <= ${mesAtual})::int AS projetado_ate,
               sum(a.premio_liquido) FILTER (WHERE a.k = 'p')::text AS premio_projetado,
               sum(a.premio_liquido) FILTER (WHERE a.k = 'r')::text AS premio_renovado
        FROM (${base}) a`,
      prisma.$queryRaw<{ chave: string; rotulo: string; projetado: number; renovado: number; premio_projetado: string | null; premio_renovado: string | null }[]>`
        SELECT ${ag.chave} AS chave, ${ag.rotulo} AS rotulo,
               count(*) FILTER (WHERE a.k = 'p')::int AS projetado,
               count(*) FILTER (WHERE a.k = 'r')::int AS renovado,
               sum(a.premio_liquido) FILTER (WHERE a.k = 'p')::text AS premio_projetado,
               sum(a.premio_liquido) FILTER (WHERE a.k = 'r')::text AS premio_renovado
        FROM (${base}) a
        JOIN app.pessoa p ON p.id = a.pessoa_id
        ${ag.join}
        GROUP BY 1, 2
        ORDER BY ${verPor === 'mes' ? Prisma.sql`1` : Prisma.sql`3 DESC, 2`}`,
    ]);

    const n = numeros[0]!;
    return {
      ciclo,
      ciclos,
      mesAtual,
      numeros: {
        projetado: n.projetado,
        renovado: n.renovado,
        projetadoAte: n.projetado_ate,
        premioProjetado: Number(n.premio_projetado ?? 0),
        premioRenovado: Number(n.premio_renovado ?? 0),
      },
      verPor,
      opcoesVerPor: VER_POR.map((v) => ({ valor: v, rotulo: agrupamento(v).titulo })),
      linhas: linhas.map((l) => ({
        chave: l.chave,
        rotulo: l.rotulo,
        projetado: l.projetado,
        renovado: l.renovado,
        premioProjetado: Number(l.premio_projetado ?? 0),
        premioRenovado: Number(l.premio_renovado ?? 0),
      })),
    };
  });

  /**
   * Excel das apólices A RENOVAR (projetadas) do ciclo; com verPor + valor, só as da linha clicada
   * (ex.: o mês de março) — a lista para a equipe trabalhar as renovações.
   */
  app.get('/api/dashboard/projecao/exportar', { preHandler: exigirPermissao('dashboard', 'visualizar') }, async (request, reply) => {
    const q = request.query as { ciclo?: string; verPor?: string; valor?: string };
    const ciclo = Number(q.ciclo);
    if (!Number.isInteger(ciclo) || ciclo < 2000 || ciclo > 2100) return reply.code(400).send({ erro: 'Ciclo inválido.' });
    const verPor = (VER_POR as readonly string[]).includes(q.verPor ?? '') ? q.verPor! : null;
    const ag = verPor ? agrupamento(verPor) : null;
    const filtroLinha = ag && q.valor !== undefined ? Prisma.sql`AND ${ag.chave} = ${q.valor}` : Prisma.empty;

    const linhas = await prisma.$queryRaw<
      {
        ref: string; numero: string | null; cliente: string; documento: string | null; telefone: string | null; email: string | null;
        seguradora: string; ramo: string; tipo: string; grupo: string; corretor: string; fim: Date | null; premio: string | null;
      }[]
    >`
      SELECT to_char(a.ref, 'YYYY-MM') AS ref, a.numero, p.nome AS cliente, p.cpf_cnpj AS documento,
             (SELECT t.numero FROM app.pessoa_telefone t WHERE t.pessoa_id = p.id ORDER BY t.principal DESC, t.id LIMIT 1) AS telefone,
             (SELECT e.email::text FROM app.pessoa_email e WHERE e.pessoa_id = p.id ORDER BY e.principal DESC, e.id LIMIT 1) AS email,
             sx.nome::text AS seguradora, rx.nome::text AS ramo, tx.nome::text AS tipo, gx.nome::text AS grupo,
             coalesce(fx.nome, flx.nome || ' (loja)', a.corretor_origem, 'Sem produtor') AS corretor,
             a.fim_vigencia AS fim, a.premio_liquido::text AS premio
      FROM (${baseDoCiclo(ciclo)}) a
      JOIN app.pessoa p ON p.id = a.pessoa_id
      JOIN app.seguradora sx ON sx.id = a.seguradora_id
      JOIN app.ramo rx ON rx.id = a.ramo_id
      JOIN app.tipo_seguro tx ON tx.id = a.tipo_seguro_id
      JOIN app.grupo_producao gx ON gx.id = a.grupo_producao_id
      LEFT JOIN app.funcionario fx ON fx.id = a.funcionario_id
      LEFT JOIN app.produtor_loja flx ON flx.id = a.produtor_loja_id
      ${ag?.join ?? Prisma.empty}
      WHERE a.k = 'p' ${filtroLinha}
      ORDER BY a.ref, p.nome`;

    const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const arquivo = gerarXlsx(
      'A renovar',
      [
        { titulo: 'Mês da renovação', largura: 12 },
        { titulo: 'Fim da vigência', largura: 12 },
        { titulo: 'Cliente', largura: 40 },
        { titulo: 'CPF / CNPJ', largura: 20 },
        { titulo: 'Telefone', largura: 17 },
        { titulo: 'E-mail', largura: 32 },
        { titulo: 'Nº da apólice', largura: 22 },
        { titulo: 'Seguradora', largura: 18 },
        { titulo: 'Ramo', largura: 16 },
        { titulo: 'Tipo (no ciclo anterior)', largura: 14 },
        { titulo: 'Grupo de produção', largura: 20 },
        { titulo: 'Produtor', largura: 30 },
        { titulo: 'Prêmio líquido', largura: 14 },
      ],
      linhas.map((l) => [
        `${MESES[Number(l.ref.slice(5, 7)) - 1]}/${l.ref.slice(0, 4)}`,
        l.fim,
        l.cliente,
        l.documento ? documentoFormatado(l.documento) : null,
        telefoneFormatado(l.telefone),
        l.email,
        l.numero,
        l.seguradora,
        l.ramo,
        l.tipo,
        l.grupo,
        l.corretor,
        l.premio === null ? null : Number(l.premio),
      ]),
    );

    const sufixo = String(q.valor ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="a-renovar-ciclo-${ciclo}${verPor && sufixo ? `-${verPor}-${sufixo}` : ''}-${hojeSP()}.xlsx"`)
      .header('cache-control', 'no-store')
      .send(arquivo);
  });
}
