import { Prisma } from '../generated/prisma/client';

/**
 * Critérios da PRODUÇÃO usados pelos dashboards (produção, vendas, projeção, comparativo) e pela lista
 * de clientes vinda do dashboard: agrupamentos "Ver por", período, canceladas, cartões e o recorte do card.
 * Só fragmentos SQL e datas: as consultas ficam em cada serviço.
 */

/**
 * Agrupamentos do dashboard ("Ver por"): rótulo e chave a partir de a (apólice), p (pessoa).
 * chave = o valor que o clique na linha manda para a lista (ver condicaoDrill).
 */
export const AGRUPAMENTOS: Record<string, { titulo: string; rotulo: Prisma.Sql; chave: Prisma.Sql; join: Prisma.Sql }> = {
  seguradora: {
    titulo: 'Seguradora',
    rotulo: Prisma.sql`s.nome::text`,
    chave: Prisma.sql`s.id::text`,
    join: Prisma.sql`JOIN app.seguradora s ON s.id = a.seguradora_id`,
  },
  ramo: { titulo: 'Ramo', rotulo: Prisma.sql`r.nome::text`, chave: Prisma.sql`r.id::text`, join: Prisma.sql`JOIN app.ramo r ON r.id = a.ramo_id` },
  grupo: {
    titulo: 'Grupo de produção',
    rotulo: Prisma.sql`g.nome::text`,
    chave: Prisma.sql`g.id::text`,
    join: Prisma.sql`JOIN app.grupo_producao g ON g.id = a.grupo_producao_id`,
  },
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
/**
 * Data que define o período da produção (usuário, 07/12/2026): "vigencia" = início de vigência (padrão; propostas
 * vigentes) ou "emissao" = data em que a proposta foi gerada (apolice.proposta_em; 08/12/2026: a seguradora pode
 * levar ~15 dias para mandar o nº, então a emissão da apólice não serve). Sem a data da proposta, usa a emissão da apólice.
 */
export type DataProducao = 'vigencia' | 'emissao';
export const dataValida = (d: unknown): DataProducao => (d === 'emissao' ? 'emissao' : 'vigencia');

export type Periodo = { de: string; ate: string; texto: string; campo: DataProducao };

export function periodoValido(p: unknown, data?: unknown): Periodo | null {
  const r = periodoBase(p);
  return r && { ...r, campo: dataValida(data) };
}

function periodoBase(p: unknown): { de: string; ate: string; texto: string } | null {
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
    const ano = Number(m[1]),
      mes = Number(m[2]);
    if (mes < 1 || mes > 12) return null;
    const prox = mes === 12 ? `${ano + 1}-01-01` : `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
    return { de: `${s}-01`, ate: prox, texto: s };
  }
  m = /^(\d{4})$/.exec(s);
  if (m) return { de: `${s}-01-01`, ate: `${Number(s) + 1}-01-01`, texto: s };
  // ciclo da corretora (usuário, 12/11/2026: período do dashboard de produção): "c2026" = dez/2025 a nov/2026.
  m = /^c(\d{4})$/.exec(s);
  if (m) return { de: `${Number(m[1]) - 1}-12-01`, ate: `${m[1]}-12-01`, texto: s };
  return null;
}

/**
 * O mesmo período UM ANO ANTES, para o "Ano passado" dos cards (usuário, 12/11/2026). Período em
 * andamento (termina depois de hoje) compara até o MESMO DIA: o atual vai até hoje e o anterior até
 * o mesmo dia do ano passado. Devolve os dois já cortados.
 */
export function comAnoAnterior<T extends { de: string; ate: string }>(p: T): { atual: T; anterior: T } {
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const amanha = new Date(Date.parse(`${hoje}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const ate = p.ate > amanha ? amanha : p.ate;
  const menos1 = (iso: string) => {
    const d = `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
    return d.endsWith('02-29') ? d.replace('02-29', '03-01') : d;
  };
  return { atual: { ...p, ate }, anterior: { ...p, de: menos1(p.de), ate: menos1(ate) } };
}
/**
 * Fora de todos os números: a apólice criada pelo EXTRATO da seguradora (origem 'extrato', 04/12/2026: só liga a
 * comissão ao cliente; vigência estimada e sem prêmio/vendedor) e a que SUMIU do relatório do Quiver
 * (excluida_quiver_em, 08/12/2026: refeita com código novo ou excluída lá; contava em dobro).
 */
export const NAO_EXTRATO = Prisma.sql`a.origem <> 'extrato' AND a.excluida_quiver_em IS NULL`;

/** Data que põe a apólice no período: emissão = quando a PROPOSTA foi gerada (usuário, 08/12/2026), não a emissão da
 *  apólice pela seguradora; vigência = início de vigência. Proposta DEPOIS do início da vigência (lançada atrasada no
 *  Quiver/Teleport) vale o início da vigência (usuário, 09/12/2026: aba "Mês diferente"). */
const colunaData = (p: { campo?: DataProducao }) =>
  Prisma.raw(p.campo === 'emissao' ? 'least(coalesce(a.proposta_em, a.emitida_em), a.inicio_vigencia)' : 'a.inicio_vigencia');

export const noPeriodo = (p: { de: string; ate: string; campo?: DataProducao }) => {
  const col = colunaData(p);
  return Prisma.sql`${col} >= ${p.de}::date AND ${col} < ${p.ate}::date AND ${NAO_EXTRATO}`;
};

/** Apólice cancelada: status cujo nome começa com "Cancel" (não há efeito próprio de cancelada). */
/**
 * Filtro "Produto" da dashboard de produção (usuário, 09/12/2026): Seguros (padrão) = a produção de sempre (ramos que
 * contam na produção; o card Cartão continua); Consórcio = só o ramo Consórcio, que antes era só um card.
 */
export type Produto = 'seguros' | 'consorcio';
export const produtoValido = (v: unknown): Produto => (v === 'consorcio' ? 'consorcio' : 'seguros');
export const CONSORCIO = Prisma.sql`EXISTS (SELECT 1 FROM app.ramo rc WHERE rc.id = a.ramo_id AND public.unaccent(rc.nome::text) ILIKE 'consorcio%')`;

/** Filtro "Ramo" da dashboard de produção (usuário, 09/12/2026): id do ramo ou null (todos). */
export const ramoValido = (v: unknown): number | null => (/^\d+$/.test(String(v ?? '')) ? Number(v) : null);

export const CANCELADA = Prisma.sql`a.status_apolice_id IN (SELECT sx.id FROM app.status_apolice sx WHERE sx.nome::text ILIKE 'cancel%')`;

/**
 * Canceladas (usuário, 08/12/2026), com a data que põe a apólice no período (vigência ou proposta) = mês da produção:
 *  - cancelada NO MESMO mês da produção (ou antes, ou sem data): igual à gestora, NÃO é produção e é cancelada daquele mês;
 *  - cancelada num mês DEPOIS: continua na produção do seu mês (o mês fechado não muda) e é cancelada no mês do
 *    cancelamento ("produzi em dezembro de 2025 e cancelei em março: dezembro não altera, em março aparece a cancelada").
 */
const canceladaNoMes = (col: Prisma.Sql) =>
  Prisma.sql`(${CANCELADA} AND (a.cancelada_em IS NULL OR a.cancelada_em < date_trunc('month', ${col}) + interval '1 month'))`;

/** Produção válida pela data col: fora as canceladas no próprio mês da produção. */
export const naoCanceladaNoMes = (col: Prisma.Sql = Prisma.sql`a.inicio_vigencia`) => Prisma.sql`NOT ${canceladaNoMes(col)}`;

/** Cancelada NO PERÍODO: pelo mês do cancelamento, ou pelo da produção se foi cancelada nele (ou antes, ou sem data). */
export const canceladaNoPeriodo = (p: { de: string; ate: string; campo?: DataProducao }) => {
  const col = Prisma.sql`greatest(a.cancelada_em, ${colunaData(p)})`;
  return Prisma.sql`${CANCELADA} AND ${col} >= ${p.de}::date AND ${col} < ${p.ate}::date AND ${NAO_EXTRATO}`;
};

/**
 * Recortes válidos do card clicado: "" = card principal, "a" = toda a produção (a tabela sem card marcado); os dois
 * são iguais desde 08/12/2026 (o Teleport voltou a somar), "t<id>" = tipo de seguro, "c" = canceladas, "k" = tudo fora da produção,
 * "k<id>" = um ramo fora da produção (Cartão, Consórcio: um card cada, usuário 04/12/2026).
 */
export const recorteValido = (r: unknown): string => {
  const s = String(r ?? '');
  return /^[tk]\d+$/.test(s) || s === 'c' || s === 'k' || s === 'a' ? s : '';
};

/**
 * Apólices da PRODUÇÃO do período no recorte do card: a produção conta o que foi FEITO no período, mesmo que tenha
 * sido cancelado num mês depois (o mês fechado não muda); cancelada no próprio mês não é produção (ver canceladaNoMes). Cartões e consórcios (ramos "Conta na produção = não") ficam só nos seus cards. Sem recorte ou "a" = toda a produção, com todos os grupos, inclusive o Teleport, em
 * Vigência e em Emissão (usuário, 08/12/2026); "t<id>" = produção daquele tipo de seguro; "c" = canceladas NO período,
 * pelo mês do cancelamento (fora os cartões); "k" = cartões não cancelados.
 */
export function apolicesDoRecorte(
  p: { de: string; ate: string; campo?: DataProducao },
  r: unknown,
  produto: Produto = 'seguros',
  ramo: number | null = null,
): Prisma.Sql {
  const base = recorteSemRamo(p, r, produto);
  // Ramo filtrado (09/12/2026): só aquele ramo; os cards "fora da produção" (Cartão) ficam em 0.
  if (ramo === null) return base;
  return recorteValido(r).startsWith('k') ? Prisma.sql`false` : Prisma.sql`${base} AND a.ramo_id = ${ramo}`;
}

function recorteSemRamo(p: { de: string; ate: string; campo?: DataProducao }, r: unknown, produto: Produto): Prisma.Sql {
  const s = recorteValido(r);
  // Consórcio (filtro "Produto"): a mesma regra da produção, só com as cotas de consórcio; sem cards "fora da produção".
  const doProduto = produto === 'consorcio' ? CONSORCIO : CONTA_PRODUCAO;
  if (s === 'c') return Prisma.sql`${canceladaNoPeriodo(p)} AND ${doProduto}`;
  if (s.startsWith('k') && produto === 'consorcio') return Prisma.sql`false`;
  if (s === 'k') return Prisma.sql`${noPeriodo(p)} AND NOT ${CONTA_PRODUCAO} AND NOT ${CONSORCIO} AND NOT ${CANCELADA}`;
  if (s.startsWith('k')) return Prisma.sql`${noPeriodo(p)} AND NOT ${CONTA_PRODUCAO} AND NOT ${CANCELADA} AND a.ramo_id = ${Number(s.slice(1))}`;
  const tudo = Prisma.sql`${noPeriodo(p)} AND ${doProduto} AND ${naoCanceladaNoMes(colunaData(p))}`;
  return s.startsWith('t') ? Prisma.sql`${tudo} AND a.tipo_seguro_id = ${Number(s.slice(1))}` : tudo;
}
