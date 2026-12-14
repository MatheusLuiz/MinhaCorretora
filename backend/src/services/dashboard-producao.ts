import { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { gerarXlsx } from '../util/xlsx';
import { documentoFormatado } from '../util/formatos';
import {
  AGRUPAMENTOS,
  apolicesDoRecorte,
  CANCELADA,
  canceladaNoPeriodo,
  comAnoAnterior,
  CONSORCIO,
  noPeriodo,
  periodoValido,
  produtoValido,
  ramoValido,
  recorteValido,
} from './producao';

/**
 * Dashboard de PRODUÇÃO (tela "dashboard") e o Excel dele. Critérios de produção em services/producao.ts.
 */

const LIMITE_EXPORTACAO = 50000;

/**
 * Relatório do dashboard de produção em Excel (usuário, 11/11/2026): uma linha por apólice do
 * período e do card marcado (o mesmo recorte da tabela), com os dados de cada "Ver por".
 * null = período inválido.
 */
export async function planilhaProducao(q: {
  periodo?: string;
  recorte?: string;
  data?: string;
  produto?: string;
  ramo?: string;
}): Promise<{ arquivo: Buffer; nome: string } | null> {
  const periodo = periodoValido(q.periodo, q.data);
  if (!periodo) return null;
  const linhas = await prisma.$queryRaw<
    {
      numero: string | null;
      cliente: string;
      documento: string | null;
      seguradora: string;
      ramo: string;
      tipo: string;
      status: string;
      grupo: string;
      origem: string | null;
      corretor: string;
      emitida_em: Date | null;
      proposta_em: Date | null;
      inicio: Date | null;
      fim: Date | null;
      premio_liquido: string | null;
      premio_total: string | null;
    }[]
  >`
    SELECT a.numero, p.nome AS cliente, p.cpf_cnpj AS documento, s.nome::text AS seguradora, r.nome::text AS ramo,
           t.nome::text AS tipo, st.nome::text AS status, g.nome::text AS grupo, og.nome::text AS origem,
           coalesce(f.nome, fl.nome || ' (loja)', a.corretor_origem, 'Sem produtor') AS corretor,
           a.proposta_em, a.emitida_em, a.inicio_vigencia AS inicio, a.fim_vigencia AS fim,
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
    WHERE ${apolicesDoRecorte(periodo, q.recorte, produtoValido(q.produto), ramoValido(q.ramo))}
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
      { titulo: 'Data da proposta', largura: 12 },
      { titulo: 'Emissão da apólice', largura: 12 },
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
      l.proposta_em,
      l.emitida_em,
      l.inicio,
      l.fim,
      l.premio_liquido === null ? null : Number(l.premio_liquido),
      l.premio_total === null ? null : Number(l.premio_total),
    ]),
  );

  // producao-<periodo>[-efetivadas|-canceladas|-cartoes|-tipo<id>]-AAAA-MM-DD.xlsx ("a" = tudo, com o Teleport)
  const r = recorteValido(q.recorte);
  const nomeRecorte =
    r === 'a'
      ? ''
      : r === ''
        ? '-efetivadas'
        : r === 'c'
          ? '-canceladas'
          : r === 'k'
            ? '-fora-da-producao'
            : r.startsWith('k')
              ? `-ramo${r.slice(1)}`
              : `-tipo${r.slice(1)}`;
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  return {
    arquivo,
    nome: `producao-${produtoValido(q.produto) === 'consorcio' ? 'consorcio-' : ''}${periodo.campo === 'emissao' ? 'emissao-' : ''}${periodo.texto}${nomeRecorte}${ramoValido(q.ramo) ? `-ramo${ramoValido(q.ramo)}` : ''}-${hoje}.xlsx`,
  };
}

/**
 * Dashboard de PRODUÇÃO (usuário, 11/11/2026: era "de clientes"; filtro de mês e ano acima dos cards).
 * Produção do período = apólices com início de vigência no período (como o relatório de produção
 * do Quiver), menos os ramos fora da produção (cartões). 3 números (apólices, prêmio líquido,
 * clientes) e UMA tabela "Ver por". Sem período: o último mês com produção até hoje.
 * Cada linha leva a chave para abrir a lista de clientes filtrada (com o período).
 */
export async function dashboardProducao(q: { verPor?: string; periodo?: string; recorte?: string; data?: string; produto?: string; ramo?: string }) {
  const produto = produtoValido(q.produto);
  const ramo = ramoValido(q.ramo);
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
  const periodo = periodoValido(q.periodo, q.data) ?? periodoValido(padrao, q.data)!;
  const anos = [...new Set([...meses.map((m) => m.mes.slice(0, 4)), esteMes.slice(0, 4)])].sort().reverse();
  // Produção = sem canceladas e sem cartões (usuário, 11/11/2026: igual à conta da gestora).
  const filtro = apolicesDoRecorte(periodo, '', produto, ramo);

  const [numeros, linhas, tipos] = await Promise.all([
    prisma.$queryRaw<{ apolices: number; vigentes: number; canceladas: number; cartoes: number; clientes: number; premio: string | null }[]>`
      SELECT count(*) FILTER (WHERE ${filtro})::int AS apolices,
             count(*) FILTER (WHERE ${filtro} AND st.efeito = 'vigente')::int AS vigentes,
             -- Cards no fim (fora da produção): canceladas do período e cartões não cancelados.
             count(*) FILTER (WHERE ${apolicesDoRecorte(periodo, 'c', produto, ramo)})::int AS canceladas,
             count(*) FILTER (WHERE ${apolicesDoRecorte(periodo, 'k', produto, ramo)})::int AS cartoes,
             count(DISTINCT a.pessoa_id) FILTER (WHERE ${filtro})::int AS clientes,
             sum(a.premio_liquido) FILTER (WHERE ${filtro})::text AS premio
      FROM app.apolice a JOIN app.status_apolice st ON st.id = a.status_apolice_id
      WHERE ${noPeriodo(periodo)} OR ${canceladaNoPeriodo(periodo)}`,
    prisma.$queryRaw<{ chave: string; rotulo: string; clientes: number; apolices: number; premio: string | null }[]>`
      SELECT ${ag.chave} AS chave, ${ag.rotulo} AS rotulo, count(DISTINCT a.pessoa_id)::int AS clientes, count(*)::int AS apolices, sum(a.premio_liquido)::text AS premio
      FROM app.apolice a
      JOIN app.pessoa p ON p.id = a.pessoa_id
      ${ag.join}
      WHERE ${apolicesDoRecorte(periodo, q.recorte, produto, ramo)}
      GROUP BY 1, 2
      -- Teleport - Loja primeiro e Teleport - Escritório em seguida; depois os outros, como antes (usuário, 09/12/2026)
      ORDER BY CASE ${ag.rotulo} WHEN 'Teleport - Loja' THEN 1 WHEN 'Teleport - Escritório' THEN 2 ELSE 3 END, apolices DESC, rotulo`,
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
  const filtroAnt = apolicesDoRecorte(pAnt, '', produto, ramo);
  const [numAnt, tiposAnt] = await Promise.all([
    prisma.$queryRaw<{ apolices: number; canceladas: number; cartoes: number; clientes: number; premio: string | null }[]>`
      SELECT count(*) FILTER (WHERE ${filtroAnt})::int AS apolices,
             count(*) FILTER (WHERE ${apolicesDoRecorte(pAnt, 'c', produto, ramo)})::int AS canceladas,
             count(*) FILTER (WHERE ${apolicesDoRecorte(pAnt, 'k', produto, ramo)})::int AS cartoes,
             count(DISTINCT a.pessoa_id) FILTER (WHERE ${filtroAnt})::int AS clientes,
             sum(a.premio_liquido) FILTER (WHERE ${filtroAnt})::text AS premio
      FROM app.apolice a WHERE ${noPeriodo(pAnt)} OR ${canceladaNoPeriodo(pAnt)}`,
    prisma.$queryRaw<{ id: number; apolices: number }[]>`
      SELECT a.tipo_seguro_id AS id, count(*)::int AS apolices FROM app.apolice a WHERE ${filtroAnt} GROUP BY 1`,
  ]);
  // Fora da produção POR RAMO (usuário, 04/12/2026: o card "Cartões" somava os consórcios; a gestora separa).
  // Um card por ramo com "Conta na produção = não", com o mesmo período do ano passado.
  const foraProducao = await prisma.$queryRaw<{ id: number; nome: string; apolices: number; anterior: number }[]>`
    SELECT r.id, r.nome::text AS nome,
           count(a.id) FILTER (WHERE ${noPeriodo(periodo)})::int AS apolices,
           count(a.id) FILTER (WHERE ${noPeriodo(pAnt)})::int AS anterior
      FROM app.ramo r
      LEFT JOIN app.apolice a ON a.ramo_id = r.id AND NOT ${CANCELADA}
     WHERE NOT r.conta_producao
       -- Consórcio virou o filtro "Produto" (09/12/2026): sai dos cards; com Consórcio escolhido, nenhum card.
       AND ${produto === 'consorcio' ? Prisma.sql`false` : Prisma.sql`public.unaccent(r.nome::text) NOT ILIKE 'consorcio%'`}
     GROUP BY r.id, r.nome, r.ativo
    HAVING r.ativo OR count(a.id) FILTER (WHERE ${noPeriodo(periodo)} OR ${noPeriodo(pAnt)}) > 0
     ORDER BY r.nome`;
  // Filtro Ramo (09/12/2026): os ramos que contam na produção do Produto escolhido, com produção em algum período.
  const ramos = await prisma.$queryRaw<{ id: number; nome: string }[]>`
    SELECT r.id, r.nome::text AS nome FROM app.ramo r
     WHERE ${produto === 'consorcio' ? Prisma.sql`public.unaccent(r.nome::text) ILIKE 'consorcio%'` : Prisma.sql`r.conta_producao`}
       AND EXISTS (SELECT 1 FROM app.apolice a WHERE a.ramo_id = r.id)
     ORDER BY r.nome`;
  const na = numAnt[0]!;
  // Ciclos (dez–nov) com produção, para o seletor de período: do atual até o Ciclo 2026 (dez/2025–nov/2026);
  // os anteriores saíram do seletor (usuário, 08/12/2026).
  const cicloDe = (aaaamm: string) => Number(aaaamm.slice(0, 4)) + (aaaamm.slice(5, 7) === '12' ? 1 : 0);
  const mesesAteHoje = meses.map((m) => m.mes).filter((m) => m <= esteMes);
  const ciclos: number[] = [];
  if (mesesAteHoje.length) for (let c = cicloDe(mesesAteHoje[0]!); c >= Math.max(2026, cicloDe(mesesAteHoje.at(-1)!)); c--) ciclos.push(c);

  const n = numeros[0]!;
  return {
    periodo: periodo.texto,
    /** Data do período: início de vigência ou emissão (07/12/2026). */
    data: periodo.campo,
    /** Filtro "Produto": seguros (padrão) ou consorcio (09/12/2026). */
    produto,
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
    // Com um ramo filtrado, sem os cards "fora da produção" (Cartão).
    foraProducao: ramo === null ? foraProducao : [],
    ramo,
    ramos,
    verPor: chave,
    opcoesVerPor: Object.entries(AGRUPAMENTOS)
      .filter(([valor]) => !FORA_DO_VER_POR.has(valor))
      .map(([valor, a]) => ({ valor, rotulo: a.titulo })),
    linhas: linhas.map((l) => ({ chave: l.chave, rotulo: l.rotulo, clientes: l.clientes, apolices: l.apolices, premio: Number(l.premio ?? 0) })),
  };
}
