import { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { gerarXlsx, gerarXlsxAbas } from '../util/xlsx';
import { CANCELADA, CONTA_PRODUCAO, NAO_EXTRATO, naoCanceladaNoMes } from '../services/producao';
import { documentoFormatado } from '../util/formatos';
import { BONUS } from './dashboard-sem-vinculo';

/**
 * Dashboard COMPARATIVO (usuário, 12/11/2026, a partir do desenho do chefe): um ciclo da corretora
 * (dezembro a novembro) contra o anterior. Tabela de indicadores (propostas efetivadas, segurados,
 * prêmio total, prêmio líquido, comissão, custo médio do seguro Auto) e três gráficos por mês
 * (propostas efetivadas, prêmio líquido, comissão), uma linha por ciclo.
 *
 * Produção = o mesmo critério do dashboard de produção: pelo início de vigência, com as canceladas num mês depois e sem
 * cartões. Ciclo em andamento: os DOIS ciclos só até o último mês com produção do atual (comparar
 * dez–out com dez–out, não com o ano inteiro).
 */

// Conta o que foi FEITO, mesmo cancelado num mês depois; cancelada no próprio mês não conta (usuário, 08/12/2026).
const PRODUCAO = Prisma.sql`${CONTA_PRODUCAO} AND ${naoCanceladaNoMes()} AND ${NAO_EXTRATO}`;

/**
 * Comissão que entra na conta (usuário, 12/11/2026): comissão MAIOR que o prêmio é lançamento errado
 * no Quiver (vírgula fora do lugar, nº da apólice no campo — HDI, Yelum, Zurich em dez/2024–jan/2025)
 * e fica de fora até ser corrigida lá; a tela avisa quantas e quanto.
 * Apólice sem prêmio no Quiver (0) não tem com o que comparar: conta a comissão lançada (usuário,
 * 13/11/2026: "ajuste os valores ... realmente no valor que deveria ser").
 */
const COMISSAO_VALIDA = Prisma.sql`(a.comissao <= greatest(coalesce(a.premio_liquido, 0), coalesce(a.premio_total, 0))
  OR greatest(coalesce(a.premio_liquido, 0), coalesce(a.premio_total, 0)) = 0)`;

/**
 * Apólice SEM comissão lançada (usuário, 12/11/2026: a comissão de 2026 parecia cair, mas faltava
 * lançamento): só no Teleport (o Quiver ainda não tem) ou comissão 0 / vazia no Quiver.
 */
/**
 * Parcela de comissão RECEBIDA com valor errado (maior que o prêmio, acima de R$ 1.000): vírgula ou nº
 * no campo. Já corrigida (correcao preenchida) ou sem prêmio na linha (0 / vazio): conta o valor gravado.
 */
export const RECEBIDA_ERRADA = Prisma.sql`(c.origem = 'baixa' AND c.correcao IS NULL AND c.valor > 1000 AND c.premio > 0 AND c.valor > c.premio)`;

const SEM_COMISSAO = Prisma.sql`coalesce(a.comissao, 0) = 0`;

/**
 * Comissão só conta a partir de 01/12/2025 (usuário, 24/11/2026: a de antes foi zerada para uma métrica
 * nova — migration 68 zerou até jul/2026 e dez/2025–jul/2026 foi restaurado do backup no mesmo dia).
 * No mesmo dia o ciclo 2024/2025 voltou do backup e depois foi apagado de novo (usuário: "pode remover
 * os dados de 2025... creio que eles estão errados"). Antes de 01/12/2025 não há comissão nem estimativa.
 */
const INICIO_COMISSAO = '2025-12-01';
/**
 * Filtro por MÊS e ANO do calendário (usuário, 09/12/2026: "igual à Produção e à Vendas × Seguros"), no lugar do
 * ciclo dez–nov. O primeiro ano do seletor é 2026 (a comissão só conta a partir de dez/2025).
 */
const PRIMEIRO_ANO = 2026;
/** Mês "AAAA-MM" somado de n meses. */
function somarMes(aaaamm: string, n: number): string {
  const d = new Date(Date.UTC(Number(aaaamm.slice(0, 4)), Number(aaaamm.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

interface Totais {
  propostas: number;
  segurados: number;
  premio_total: string | null;
  premio_liquido: string | null;
  comissao: string | null;
  auto_medio: string | null;
  premio_medio: string | null;
  comissao_fora: number;
  comissao_fora_valor: string | null;
  sem_comissao: number;
  sem_comissao_premio: string | null;
}

/**
 * Ano pedido (ou o último com produção) e os períodos comparados: o atual vai de jan/ano até o último mês com
 * produção (até hoje, no máximo dez) e o anterior são os MESMOS meses um ano antes. "periodo" = "AAAA" (ano inteiro)
 * ou "AAAA-MM" (o mês fica para os cards). Usado pelo dashboard e pela exportação, para a planilha bater com os cards.
 */
async function periodosDoAno(periodoPedido: unknown) {
  const hoje = new Date().toLocaleDateString('en-CA', {
    timeZone: 'America/Sao_Paulo',
  });

  const [lim] = await prisma.$queryRaw<{ min: string | null; max: string | null }[]>`
      SELECT to_char(min(a.inicio_vigencia), 'YYYY-MM-DD') AS min, to_char(max(a.inicio_vigencia), 'YYYY-MM-DD') AS max
      FROM app.apolice a WHERE ${PRODUCAO} AND a.inicio_vigencia <= ${hoje}::date`;
  const ultimoAno = Number((lim?.max ?? hoje).slice(0, 4));
  const primeiroAno = Math.min(ultimoAno, Math.max(PRIMEIRO_ANO, lim?.min ? Number(lim.min.slice(0, 4)) : ultimoAno));
  const anos: number[] = [];
  for (let a = ultimoAno; a >= primeiroAno; a--) anos.push(a);
  // ciclos da corretora dez–nov de volta como opção (usuário, 09/12/2026: "acho interessante colocar o ciclo"): "c2026" = dez/2025–nov/2026.
  const cicloDe = (iso: string) => Number(iso.slice(0, 4)) + (iso.slice(5, 7) === '12' ? 1 : 0);
  const ultimoCiclo = cicloDe(lim?.max ?? hoje);
  const ciclos: number[] = [];
  for (let c = ultimoCiclo; c >= Math.min(ultimoCiclo, PRIMEIRO_ANO); c--) ciclos.push(c);
  const texto = typeof periodoPedido === 'string' && /^(c\d{4}|\d{4}(-\d{2})?)$/.test(periodoPedido) ? periodoPedido : '';
  const ciclo = texto.startsWith('c') && ciclos.includes(Number(texto.slice(1))) ? Number(texto.slice(1)) : null;
  // Ciclo: o "ano" é o do fim do ciclo (rótulo dos gráficos: 2026 × 2025).
  const ano = ciclo ?? (anos.includes(Number(texto.slice(0, 4))) ? Number(texto.slice(0, 4)) : ultimoAno);

  // Meses comparados: do início (jan/ano ou dez do ciclo) até o último mês com produção (até hoje), no máximo 12.
  const inicio = ciclo ? `${ciclo - 1}-12` : `${ano}-01`;
  const [ult] = await prisma.$queryRaw<{ mes: string | null }[]>`
      SELECT to_char(max(a.inicio_vigencia), 'YYYY-MM') AS mes FROM app.apolice a
      WHERE ${PRODUCAO} AND a.inicio_vigencia >= ${`${inicio}-01`}::date AND a.inicio_vigencia < ${`${somarMes(inicio, 12)}-01`}::date
        AND a.inicio_vigencia <= ${hoje}::date`;
  const fim = ult?.mes ?? somarMes(inicio, 11);
  const meses: string[] = [];
  for (let m = inicio; m <= fim; m = somarMes(m, 1)) meses.push(m);
  const n = meses.length;
  const periodo = (desloc: number) => ({
    de: `${somarMes(inicio, desloc)}-01`,
    ate: `${somarMes(fim, desloc + 1)}-01`,
  });
  const atual = periodo(0);
  const anterior = periodo(-12);
  // Mês em andamento (usuário, 12/11/2026, carregou nov/2026 no dia 12): os cards comparam até o
  // MESMO DIA do ano anterior (01–12/nov/2026 × 01–12/nov/2025), não o mês inteiro de lá.
  const ateDia = fim === hoje.slice(0, 7) ? hoje : null;
  if (ateDia) {
    atual.ate = diaSeguinte(ateDia);
    anterior.ate = diaSeguinte(anoAntes(ateDia));
  }
  // Mês dos cards: o pedido ("AAAA-MM"); sem período pedido, o último mês com produção (como a Produção); "AAAA" = ano inteiro.
  const mesPedido = texto.length === 7 ? texto : texto ? null : fim;
  return { ano, anos, ciclo, ciclos, inicio, fim, meses, n, atual, anterior, ateDia, mesPedido };
}

/** "AAAA-MM-DD" do dia seguinte. */
function diaSeguinte(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}
/** Mesmo dia um ano antes (29/02 vira 28/02). */
function anoAntes(iso: string): string {
  const d = `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
  return d.endsWith('02-29') ? d.replace('02-29', '02-28') : d;
}

export type FiltrosComparativo = { periodo?: string; ramo?: string; grupo?: string; seguradora?: string };

/** O comparativo da tela: ano × ano anterior (ou um mês × o mesmo mês), com filtros de ramo e grupo de produção. */
export async function comparativo(q: FiltrosComparativo) {
  const { ano, anos, ciclo, ciclos, inicio, fim, meses, n, atual, anterior, ateDia, mesPedido } = await periodosDoAno(q.periodo);
  /** Janelas: a do ano anterior começa 12 meses antes do início; a do ano termina 12 meses depois. */
  const inicioAnterior = `${somarMes(inicio, -12)}-01`;
  const fimJanela = `${somarMes(inicio, 12)}-01`;
  // Filtro de RAMO (usuário, 12/11/2026: "tenho que ter um outro tipo de filtro para ramos"): cards e
  // gráficos só do ramo; a comissão recebida pelo ramo gravado em comissao_recebida.ramo_id.
  const ramosDoCiclo = await prisma.$queryRaw<{ id: number; nome: string }[]>`
    SELECT DISTINCT r.id, r.nome::text AS nome FROM app.apolice a JOIN app.ramo r ON r.id = a.ramo_id
    WHERE ${PRODUCAO} AND a.inicio_vigencia >= ${inicioAnterior}::date AND a.inicio_vigencia < ${atual.ate}::date
    UNION
    -- ramos que só têm comissão recebida (ex.: Prestamista, fora da produção) também entram no filtro
    SELECT DISTINCT r.id, r.nome::text FROM app.comissao_recebida c JOIN app.ramo r ON r.id = c.ramo_id
    WHERE c.data_recebimento >= ${inicioAnterior}::date AND c.data_recebimento < ${fimJanela}::date
    ORDER BY 2`;
  const ramoPedido = Number(q.ramo);
  const ramoId = ramosDoCiclo.some((r) => r.id === ramoPedido) ? ramoPedido : null;
  // Filtro de GRUPO DE PRODUÇÃO (usuário, 24/11/2026: "devemos ter outro filtro por grupo de produção").
  const grupos = await prisma.$queryRaw<{ id: number; nome: string }[]>`
    SELECT DISTINCT g.id, g.nome::text AS nome FROM app.apolice a JOIN app.grupo_producao g ON g.id = a.grupo_producao_id
    WHERE ${PRODUCAO} AND a.inicio_vigencia >= ${inicioAnterior}::date AND a.inicio_vigencia < ${atual.ate}::date
    ORDER BY 2`;
  const grupoPedido = Number(q.grupo);
  const grupoId = grupos.some((g) => g.id === grupoPedido) ? grupoPedido : null;
  // Filtro de SEGURADORA (usuário, 10/12/2026): as com produção ou comissão recebida na janela. A seguradora paga
  // pela outra do MESMO NOME ("Bradesco Auto/RE", "Bradesco Vida e Prev", "Bradesco Saúde e Den" → "Bradesco Seguros",
  // que paga o extrato; usuário, 10/12/2026: "todas elas são uma só") entra junto com ela; Azul/Itaú/Mitsui (Porto)
  // e Aliro/Indiana (Yelum) são outras marcas e ficam separadas.
  const marca = Prisma.sql`(SELECT CASE WHEN p.id IS NOT NULL AND split_part(upper(sm.nome::text), ' ', 1) = split_part(upper(p.nome::text), ' ', 1)
                                  THEN p.id ELSE sm.id END
                              FROM app.seguradora sm LEFT JOIN app.seguradora p ON p.id = sm.comissao_por_id WHERE sm.id = s.id)`;
  const seguradoras = await prisma.$queryRaw<{ id: number; nome: string }[]>`
    SELECT DISTINCT m.id, m.nome::text AS nome FROM (
      SELECT DISTINCT s.id FROM app.apolice a JOIN app.seguradora s ON s.id = a.seguradora_id
      WHERE ${PRODUCAO} AND a.inicio_vigencia >= ${inicioAnterior}::date AND a.inicio_vigencia < ${atual.ate}::date
      UNION
      SELECT DISTINCT f.seguradora_id FROM app.comissao_recebida c JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
      WHERE c.data_recebimento >= ${inicioAnterior}::date AND c.data_recebimento < ${fimJanela}::date) u
    JOIN app.seguradora s ON s.id = u.id JOIN app.seguradora m ON m.id = ${marca}
    ORDER BY 2`;
  const seguradoraPedida = Number(q.seguradora);
  const seguradoraId = seguradoras.some((x) => x.id === seguradoraPedida) ? seguradoraPedida : null;
  /** As seguradoras da marca filtrada (ela e as do mesmo nome pagas por ela). */
  const daMarca = Prisma.sql`(SELECT s.id FROM app.seguradora s WHERE ${marca} = ${seguradoraId})`;
  // Grupo Teleport (Teleport, Teleport - Loja, Teleport - Escritório): a comissão do Teleport não entra,
  // nem a que veio paga no extrato (usuário, 26/11/2026: "comissão recebida não deveria ter nada e ainda
  // tem no teleport escritório"). Filtrado por um desses grupos, a recebida e a "a receber" ficam zeradas;
  // a PREVISTA continua (é o que vai ser cobrado depois).
  const grupoTeleport = /^teleport/i.test(grupos.find((g) => g.id === grupoId)?.nome ?? '');
  const semComissaoDoGrupo = grupoTeleport ? Prisma.sql`AND false` : Prisma.empty;
  // filtro das apólices (ramo e grupo)
  const filtroRamo = Prisma.sql`${ramoId ? Prisma.sql`AND a.ramo_id = ${ramoId}` : Prisma.empty} ${
    grupoId ? Prisma.sql`AND a.grupo_producao_id = ${grupoId}` : Prisma.empty
  } ${seguradoraId ? Prisma.sql`AND a.seguradora_id IN ${daMarca}` : Prisma.empty}`;
  // Recebida não tem grupo: com grupo filtrado, só as parcelas cuja apólice é do grupo — pela apólice com que a
  // linha casou na importação (comissao_recebida.apolice_id; 30/11/2026: antes era só o nº exato e perdia Tokio,
  // HDI, Suhai...).
  const filtroRecebida = Prisma.sql`${ramoId ? Prisma.sql`AND c.ramo_id = ${ramoId}` : Prisma.empty} ${
    grupoId ? Prisma.sql`AND EXISTS (SELECT 1 FROM app.apolice ag WHERE ag.id = c.apolice_id AND ag.grupo_producao_id = ${grupoId})` : Prisma.empty
  } ${semComissaoDoGrupo} ${
    // Seguradora da linha: a da apólice ligada (Azul paga no extrato da Porto conta como Azul); sem apólice, a do
    // arquivo do extrato; sem arquivo (bônus por e-mail), pelo nome.
    seguradoraId
      ? Prisma.sql`AND coalesce((SELECT a2.seguradora_id FROM app.apolice a2 WHERE a2.id = c.apolice_id),
                               (SELECT f2.seguradora_id FROM app.comissao_arquivo f2 WHERE f2.id = c.arquivo_id),
                               (SELECT s2.id FROM app.seguradora s2 WHERE upper(s2.nome::text) = upper(c.seguradora) LIMIT 1)) IN ${daMarca}`
      : Prisma.empty
  }`;
  // Filtro por MÊS (usuário, 12/11/2026: "além do ciclo, a opção por meses do ano"): os cards
  // comparam só aquele mês com o mesmo mês do ano anterior; os gráficos seguem com o ciclo.
  const mes = mesPedido && meses.includes(mesPedido) ? mesPedido : null;
  // Mês escolhido = o mês em andamento: até o mesmo dia nos dois anos (como o ciclo).
  const corteDia = mes && mes === fim && ateDia;
  const atualCard = mes ? { de: `${mes}-01`, ate: corteDia ? atual.ate : `${somarMes(mes, 1)}-01` } : atual;
  const anteriorCard = mes ? { de: `${somarMes(mes, -12)}-01`, ate: corteDia ? anterior.ate : `${somarMes(mes, -11)}-01` } : anterior;

  const totais = (p: { de: string; ate: string }) => prisma.$queryRaw<Totais[]>`
    SELECT count(*)::int AS propostas,
           count(DISTINCT a.pessoa_id)::int AS segurados,
           sum(a.premio_total)::text AS premio_total,
           sum(a.premio_liquido)::text AS premio_liquido,
           sum(a.comissao) FILTER (WHERE ${COMISSAO_VALIDA})::text AS comissao,
           avg(a.premio_total) FILTER (WHERE r.nome::text ILIKE 'auto')::text AS auto_medio,
           avg(a.premio_total)::text AS premio_medio,
           count(*) FILTER (WHERE NOT ${COMISSAO_VALIDA})::int AS comissao_fora,
           sum(a.comissao) FILTER (WHERE NOT ${COMISSAO_VALIDA})::text AS comissao_fora_valor,
           count(*) FILTER (WHERE ${SEM_COMISSAO})::int AS sem_comissao,
           sum(a.premio_liquido) FILTER (WHERE ${SEM_COMISSAO})::text AS sem_comissao_premio
    FROM app.apolice a JOIN app.ramo r ON r.id = a.ramo_id
    WHERE ${PRODUCAO} ${filtroRamo} AND a.inicio_vigencia >= ${p.de}::date AND a.inicio_vigencia < ${p.ate}::date`;

  // Comissão ESTIMADA (usuário, 12/11/2026, opção A): onde há comissão lançada e certa, ela;
  // onde falta (só Teleport, 0 no Quiver) ou está errada (maior que o prêmio), prêmio líquido ×
  // taxa média do RAMO no MESMO ciclo (dez–nov), calculada só sobre os lançamentos certos.
  // Ramo sem nenhuma comissão lançada no ciclo não ganha estimativa. "est" = valor por apólice.
  const cteEstimada = Prisma.sql`
      WITH base AS (
        SELECT a.*, to_char(a.inicio_vigencia, 'YYYY-MM') AS mes,
               CASE WHEN a.inicio_vigencia >= ${`${inicio}-01`}::date THEN 1 ELSE 0 END AS ciclo_a, -- 1 = este ano, 0 = o anterior
               (coalesce(a.comissao, 0) > 0 AND ${COMISSAO_VALIDA}) AS tem
        FROM app.apolice a
        WHERE ${PRODUCAO} ${filtroRamo}
          AND ((a.inicio_vigencia >= ${atual.de}::date AND a.inicio_vigencia < ${atual.ate}::date)
            OR (a.inicio_vigencia >= ${inicioAnterior}::date AND a.inicio_vigencia < ${`${inicio}-01`}::date))
      ),
      -- Taxa por SEGURADORA + ramo (24/11/2026: a comissão só vem do extrato de cada seguradora; seguradora
      -- sem extrato importado não ganha estimativa — a prevista vai enchendo a cada extrato).
      taxa AS (
        SELECT ciclo_a, seguradora_id, ramo_id, sum(comissao) / nullif(sum(premio_liquido), 0) AS t FROM base WHERE tem GROUP BY 1, 2, 3
      ),
      est AS (
        -- Teleport (origem ou grupo) TAMBÉM é estimado: a prevista é o que vai ser cobrado depois (usuário,
        -- 26/11/2026: "a comissão prevista era para aparecer, porque é justamente isso que seria cobrado
        -- depois"). Só a RECEBIDA / a receber do grupo Teleport ficam zeradas (semComissaoDoGrupo).
        SELECT b.*, CASE WHEN b.tem THEN b.comissao
                         WHEN b.inicio_vigencia < ${INICIO_COMISSAO}::date THEN 0
                         ELSE coalesce(b.premio_liquido, 0) * coalesce(tx.t, 0) END AS est
        FROM base b LEFT JOIN taxa tx ON tx.ciclo_a = b.ciclo_a AND tx.seguradora_id = b.seguradora_id AND tx.ramo_id = b.ramo_id
      )`;

  const [tAtual, tAnterior, porMes, estCards] = await Promise.all([
    totais(atualCard),
    totais(anteriorCard),
    prisma.$queryRaw<{ mes: string; propostas: number; premio_liquido: string | null; comissao: string | null; estimada: string | null }[]>`
      ${cteEstimada}
      SELECT mes, count(*)::int AS propostas, sum(premio_liquido)::text AS premio_liquido,
             sum(comissao) FILTER (WHERE tem)::text AS comissao, sum(est)::text AS estimada
      FROM est GROUP BY 1`,
    // Estimada dos CARDS pelas datas exatas (mês em andamento: até o mesmo dia nos dois anos).
    prisma.$queryRaw<{ atual: string | null; anterior: string | null }[]>`
      ${cteEstimada}
      SELECT sum(est) FILTER (WHERE inicio_vigencia >= ${atualCard.de}::date AND inicio_vigencia < ${atualCard.ate}::date)::text AS atual,
             sum(est) FILTER (WHERE inicio_vigencia >= ${anteriorCard.de}::date AND inicio_vigencia < ${anteriorCard.ate}::date)::text AS anterior
      FROM est`,
  ]);

  // Comissão RECEBIDA por mês de recebimento (usuário, 12/11/2026: o gráfico de comissão passa a ser
  // a recebida). Fonte: app.comissao_recebida (relatório RptComissaoReceb do Quiver). Fica de fora a
  // parcela com comissão maior que o prêmio (acima de R$ 1.000): erro de lançamento no Quiver.
  const recebidas = await prisma.$queryRaw<{ mes: string; valor: string | null; sem_baixa: string | null; fora: number; fora_valor: string | null }[]>`
    SELECT to_char(c.data_recebimento, 'YYYY-MM') AS mes,
           sum(c.valor) FILTER (WHERE NOT ${RECEBIDA_ERRADA})::text AS valor,
           -- créditos recebidos que o Quiver não baixou (relatório de ocorrências): também é dinheiro que entrou
           sum(c.valor) FILTER (WHERE c.origem = 'ocorrencia')::text AS sem_baixa,
           count(*) FILTER (WHERE ${RECEBIDA_ERRADA})::int AS fora,
           sum(c.valor) FILTER (WHERE ${RECEBIDA_ERRADA})::text AS fora_valor
    FROM app.comissao_recebida c
    WHERE c.data_recebimento >= ${inicioAnterior}::date AND c.data_recebimento < ${fimJanela}::date ${filtroRecebida}
    GROUP BY 1`;
  // Card "Comissão recebida" (usuário, 24/11/2026: no lugar do custo médio Auto), pelas datas dos cards.
  // Card "Comissão A RECEBER no mês" (usuário, 24/11/2026, desenho do João R$ 1.000 / Ricardo R$ 900:
  // prevista = R$ 1.900, a do mês = R$ 190): o que era para ENTRAR no período = o que já entrou nele
  // (a recebida) + as parcelas PENDENTES (RptComissaoPend) com previsão de pagamento no período, sem as
  // canceladas. NÃO é pelo vencimento da parcela do cliente: muita seguradora adianta a comissão
  // (Prestamista Sancor pago em 15/10/2025 com vencimento em dez/2025 e jan/2026; baixas do Quiver até
  // 10 meses antes do vencimento), e pelo vencimento o dinheiro mudava de mês (out/2025: R$ 363 mil
  // "a receber" contra R$ 728 mil recebidos). Sem pendentes carregadas, a receber = recebida.
  const filtroPendente = Prisma.sql`${ramoId ? Prisma.sql`AND p.ramo_id = ${ramoId}` : Prisma.empty} ${
    grupoId ? Prisma.sql`AND EXISTS (SELECT 1 FROM app.apolice ag WHERE ag.id = p.apolice_id AND ag.grupo_producao_id = ${grupoId})` : Prisma.empty
  } ${semComissaoDoGrupo} ${
    seguradoraId
      ? Prisma.sql`AND coalesce((SELECT a2.seguradora_id FROM app.apolice a2 WHERE a2.id = p.apolice_id),
                               (SELECT s2.id FROM app.seguradora s2 WHERE upper(s2.nome::text) = upper(p.seguradora) LIMIT 1)) IN ${daMarca}`
      : Prisma.empty
  }`;
  const pendentesNo = async (p: { de: string; ate: string }) => {
    const [r] = await prisma.$queryRaw<{ v: string | null }[]>`
      SELECT sum(p.valor)::text AS v FROM app.comissao_pendente p
       WHERE coalesce(p.previsao_pagamento, p.vencimento) >= ${p.de}::date
         AND coalesce(p.previsao_pagamento, p.vencimento) < ${p.ate}::date
         AND p.data_cancelamento IS NULL ${filtroPendente}`;
    return Number(r?.v ?? 0);
  };
  const [pendAtual, pendAnterior, [pend]] = await Promise.all([
    pendentesNo(atualCard),
    pendentesNo(anteriorCard),
    prisma.$queryRaw<
      { n: number; ate: string | null }[]
    >`SELECT count(*)::int AS n, to_char(max(importado_em), 'YYYY-MM-DD') AS ate FROM app.comissao_pendente`,
  ]);
  // Card "Bônus de comissão" (usuário, 10/12/2026: no lugar do "a receber", o último da fila): o que entrou no período
  // em linhas de bônus (app.comissao_tipo_bonus — campanha/bônus sem apólice). Também está dentro da recebida.
  const [recCards] = await prisma.$queryRaw<{ atual: string | null; anterior: string | null; bonus_atual: string | null; bonus_anterior: string | null }[]>`
    SELECT sum(c.valor) FILTER (WHERE c.data_recebimento >= ${atualCard.de}::date AND c.data_recebimento < ${atualCard.ate}::date)::text AS atual,
           sum(c.valor) FILTER (WHERE c.data_recebimento >= ${anteriorCard.de}::date AND c.data_recebimento < ${anteriorCard.ate}::date)::text AS anterior,
           sum(c.valor) FILTER (WHERE ${BONUS} AND c.data_recebimento >= ${atualCard.de}::date AND c.data_recebimento < ${atualCard.ate}::date)::text AS bonus_atual,
           sum(c.valor) FILTER (WHERE ${BONUS} AND c.data_recebimento >= ${anteriorCard.de}::date AND c.data_recebimento < ${anteriorCard.ate}::date)::text AS bonus_anterior
    FROM app.comissao_recebida c LEFT JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
    WHERE NOT ${RECEBIDA_ERRADA} AND c.data_recebimento >= ${anteriorCard.de}::date AND c.data_recebimento < ${atualCard.ate}::date ${filtroRecebida}`;
  const recebidaDoMes = new Map(recebidas.map((r) => [r.mes, r]));

  const num = (v: string | null) => Number(v ?? 0);
  const doMes = new Map(porMes.map((m) => [m.mes, m]));
  /** Comissão estimada dos meses do card (os mesmos meses nos dois ciclos). */
  /** Comissão estimada dos cards (datas exatas dos dois períodos). */
  const estimadaDe = (desloc: number) => num((desloc === 0 ? estCards[0]?.atual : estCards[0]?.anterior) ?? null);
  const resumo = (t: Totais, desloc: number) => ({
    propostas: t.propostas,
    segurados: t.segurados,
    premioTotal: num(t.premio_total),
    premioLiquido: num(t.premio_liquido),
    /** Comissão ESTIMADA (lançada certa + estimativa onde falta); a lançada vem em comissaoLancada. */
    comissao: estimadaDe(desloc),
    comissaoLancada: num(t.comissao),
    /** Comissão recebida no período dos cards (data do recebimento). */
    comissaoRecebida: num((desloc === 0 ? recCards?.atual : recCards?.anterior) ?? null),
    /** Comissão a receber: a recebida no período + as pendentes com previsão de pagamento nele. */
    comissaoAReceber: num((desloc === 0 ? recCards?.atual : recCards?.anterior) ?? null) + (desloc === 0 ? pendAtual : pendAnterior),
    /** Bônus de comissão recebido no período (linhas de app.comissao_tipo_bonus). */
    comissaoBonus: num((desloc === 0 ? recCards?.bonus_atual : recCards?.bonus_anterior) ?? null),
    autoMedio: num(t.auto_medio),
    /** Prêmio total médio por apólice (com filtro de ramo, o card mostra este no lugar do Auto). */
    premioMedio: num(t.premio_medio),
    /** Apólices com comissão maior que o prêmio (fora da conta) e o valor lançado nelas. */
    comissaoFora: {
      apolices: t.comissao_fora,
      valor: num(t.comissao_fora_valor),
    },
    /** Apólices sem comissão lançada (só Teleport ou 0 no Quiver) e o prêmio líquido delas. */
    semComissao: {
      apolices: t.sem_comissao,
      premio: num(t.sem_comissao_premio),
    },
  });
  // Gráficos (usuário, 12/11/2026: "anos anteriores deveriam mostrar novembro já"): o ciclo
  // anterior sempre com os 12 meses (dez–nov); o atual só até o último mês com produção.
  // Os TOTAIS (cards) seguem comparando os mesmos meses, senão a variação fica injusta.
  const dozeMeses: string[] = [];
  for (let i = 0; i < 12; i++) dozeMeses.push(somarMes(inicio, i));
  const serie = (lista: string[], desloc: number) =>
    lista.map((m) => {
      const x = doMes.get(somarMes(m, desloc));
      return {
        mes: somarMes(m, desloc),
        propostas: x?.propostas ?? 0,
        premioLiquido: num(x?.premio_liquido ?? null),
        /** Estimada (o gráfico usa esta, igual ao card); a lançada fica em comissaoLancada. */
        comissao: num(x?.estimada ?? null),
        comissaoLancada: num(x?.comissao ?? null),
        /** Recebida no mês (data de recebimento), sem as parcelas com valor errado. */
        comissaoRecebida: num(recebidaDoMes.get(somarMes(m, desloc))?.valor ?? null),
      };
    });
  // Parcelas recebidas que ficaram de fora do gráfico (valor maior que o prêmio), nos dois ciclos.
  const mesesGrafico = [...meses, ...dozeMeses.map((m) => somarMes(m, -12))];
  const recebidaFora = mesesGrafico.reduce(
    (s, m) => {
      const r = recebidaDoMes.get(m);
      return { parcelas: s.parcelas + (r?.fora ?? 0), valor: s.valor + num(r?.fora_valor ?? null), semBaixa: s.semBaixa + num(r?.sem_baixa ?? null) };
    },
    { parcelas: 0, valor: 0, semBaixa: 0 },
  );
  // Até quando há recebimento importado (o relatório pode ser de antes do último mês de produção).
  const [ultRec] = await prisma.$queryRaw<{ data: string | null }[]>`SELECT to_char(max(data_recebimento), 'YYYY-MM-DD') AS data FROM app.comissao_recebida`;

  return {
    /** Ano do filtro e os anos do seletor (09/12/2026: mês e ano no lugar do ciclo). */
    ano,
    anos,
    /** Ciclo escolhido (dez–nov) ou null, e os ciclos do seletor. */
    ciclo,
    ciclos,
    /** Gráfico de comissão recebida SEM o período anterior quando ele começa antes de dez/2025 (usuário, 09/12/2026:
     *  2025 não aparece na comissão; os outros gráficos e os cards continuam com o ano passado). */
    recebidaAnterior: somarMes(inicio, -12) >= INICIO_COMISSAO.slice(0, 7),
    ramos: ramosDoCiclo,
    /** Ramo filtrado (id) ou null = todos. */
    ramo: ramoId,
    grupos,
    /** Grupo de produção filtrado (id) ou null = todos. */
    grupo: grupoId,
    seguradoras,
    /** Seguradora filtrada (id) ou null = todas. */
    seguradora: seguradoraId,
    /** Meses comparados (n de 12): o ciclo pode estar em andamento. */
    meses: { de: meses[0], ate: meses[n - 1], quantidade: n },
    /** Mês em andamento: os cards vão até este dia ("AAAA-MM-DD") nos dois anos; null = meses inteiros. */
    ateDia,
    /** Mês dos cards ("AAAA-MM") ou null = ano inteiro. */
    mes,
    /** false = não há produção do ciclo anterior no banco (nada a comparar). */
    temAnterior: tAnterior[0]!.propostas > 0,
    atual: resumo(tAtual[0]!, 0),
    anterior: resumo(tAnterior[0]!, -12),
    /** atual: até o último mês com produção; anterior: os 12 meses do ciclo. */
    mensal: { atual: serie(meses, 0), anterior: serie(dozeMeses, -12) },
    /** Comissão recebida: parcelas fora (valor errado) e a data do último recebimento importado. */
    recebida: { fora: recebidaFora, ultimoRecebimento: ultRec?.data ?? null },
    /** Relatório de comissões pendentes (RptComissaoPend): sem ele a "a receber" só tem as já recebidas. */
    pendentes: { carregadas: (pend?.n ?? 0) > 0, importadoEm: pend?.ate ?? null },
  };
}

/**
 * Excel das apólices SEM comissão lançada nos dois períodos dos cards (usuário, 12/11/2026: lista
 * para o financeiro conferir no Quiver). Uma linha por apólice, com o ciclo e o motivo.
 */
export async function planilhaSemComissao(q: { periodo?: string }): Promise<{ arquivo: Buffer; nome: string }> {
  const { ano, atual, anterior } = await periodosDoAno(q.periodo);
  const linhas = await prisma.$queryRaw<
    {
      ciclo: number;
      origem: string;
      id_origem: string | null;
      numero: string | null;
      cliente: string;
      documento: string | null;
      seguradora: string;
      ramo: string;
      tipo: string;
      status: string;
      grupo: string;
      corretor: string;
      inicio: Date;
      emitida: Date | null;
      premio_liquido: string | null;
      premio_total: string | null;
    }[]
  >`
    SELECT CASE WHEN a.inicio_vigencia >= ${atual.de}::date THEN ${ano} ELSE ${ano - 1} END AS ciclo,
           a.origem, a.id_origem::text AS id_origem, a.numero, p.nome AS cliente, p.cpf_cnpj AS documento,
           s.nome::text AS seguradora, r.nome::text AS ramo, t.nome::text AS tipo, st.nome::text AS status, g.nome::text AS grupo,
           coalesce(f.nome, fl.nome || ' (loja)', a.corretor_origem, 'Sem produtor') AS corretor,
           a.inicio_vigencia AS inicio, a.emitida_em AS emitida,
           a.premio_liquido::text AS premio_liquido, a.premio_total::text AS premio_total
    FROM app.apolice a
    JOIN app.pessoa p ON p.id = a.pessoa_id
    JOIN app.seguradora s ON s.id = a.seguradora_id
    JOIN app.ramo r ON r.id = a.ramo_id
    JOIN app.tipo_seguro t ON t.id = a.tipo_seguro_id
    JOIN app.status_apolice st ON st.id = a.status_apolice_id
    JOIN app.grupo_producao g ON g.id = a.grupo_producao_id
    LEFT JOIN app.funcionario f ON f.id = a.funcionario_id
    LEFT JOIN app.produtor_loja fl ON fl.id = a.produtor_loja_id
    WHERE ${PRODUCAO} AND NOT ${CANCELADA} AND ${SEM_COMISSAO}
      AND ((a.inicio_vigencia >= ${atual.de}::date AND a.inicio_vigencia < ${atual.ate}::date)
        OR (a.inicio_vigencia >= ${anterior.de}::date AND a.inicio_vigencia < ${anterior.ate}::date))
    ORDER BY 1 DESC, a.premio_liquido DESC NULLS LAST`;

  const arquivo = gerarXlsx(
    'Sem comissão',
    [
      { titulo: 'Ano', largura: 7 },
      { titulo: 'Motivo', largura: 30 },
      { titulo: 'Nº da apólice', largura: 22 },
      { titulo: 'Documento Quiver', largura: 12 },
      { titulo: 'Cliente', largura: 38 },
      { titulo: 'CPF / CNPJ', largura: 20 },
      { titulo: 'Seguradora', largura: 18 },
      { titulo: 'Ramo', largura: 16 },
      { titulo: 'Tipo de seguro', largura: 13 },
      { titulo: 'Status', largura: 10 },
      { titulo: 'Grupo de produção', largura: 20 },
      { titulo: 'Produtor', largura: 28 },
      { titulo: 'Início da vigência', largura: 12 },
      { titulo: 'Emissão', largura: 12 },
      { titulo: 'Prêmio líquido', largura: 14 },
      { titulo: 'Prêmio total', largura: 14 },
    ],
    linhas.map((l) => [
      l.ciclo,
      l.origem === 'teleport' ? 'Só no Teleport (não está no Quiver)' : 'Comissão 0 / vazia no Quiver',
      l.numero,
      l.origem === 'teleport' ? null : l.id_origem,
      l.cliente,
      l.documento ? documentoFormatado(l.documento) : null,
      l.seguradora,
      l.ramo,
      l.tipo,
      l.status,
      l.grupo,
      l.corretor,
      l.inicio,
      l.emitida,
      l.premio_liquido === null ? null : Number(l.premio_liquido),
      l.premio_total === null ? null : Number(l.premio_total),
    ]),
  );
  const hoje = new Date().toLocaleDateString('en-CA', {
    timeZone: 'America/Sao_Paulo',
  });
  return { arquivo, nome: `apolices-sem-comissao-${ano}-${hoje}.xlsx` };
}

/**
 * Excel do COMPARATIVO como está na tela (usuário, 30/11/2026: "um botão de download que faça sair o relatório
 * do mesmo jeito que está na dashboard"; formato Excel). Mesmos filtros (ciclo, mês, ramo, grupo) e os MESMOS
 * números: usa a mesma função da tela (comparativo). Aba "Resumo" = filtros + cards (este período × ano passado × variação);
 * aba "Mês a mês" = os gráficos (propostas, prêmio líquido, comissão prevista e recebida, nos dois ciclos).
 */
export async function planilhaComparativo(q: Record<string, string | undefined>): Promise<{ arquivo: Buffer; nome: string }> {
  type Res = {
    atual: Record<string, number>;
    anterior: Record<string, number>;
    mensal: { atual: Record<string, number | string>[]; anterior: Record<string, number | string>[] };
    ano: number;
    ciclo: number | null;
    mes: string | null;
    ateDia: string | null;
    temAnterior: boolean;
    ramo: number | null;
    ramos: { id: number; nome: string }[];
    grupo: number | null;
    grupos: { id: number; nome: string }[];
    seguradora: number | null;
    seguradoras: { id: number; nome: string }[];
    recebida: { ultimoRecebimento: string | null };
  };
  const filtrado = Object.fromEntries(Object.entries(q).filter((e): e is [string, string] => !!e[1] && ['periodo', 'ramo', 'grupo', 'seguradora'].includes(e[0])));
  // Mesmo formato que a tela recebe (JSON).
  const d = JSON.parse(JSON.stringify(await comparativo(filtrado))) as Res;
  const NOMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const ABREV = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesAno = (m: string) => `${ABREV[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
  const nomeRamo = d.ramos.find((x) => x.id === d.ramo)?.nome ?? null;
  const nomeGrupo = d.grupos.find((x) => x.id === d.grupo)?.nome ?? null;
  const periodo = d.mes ? `${NOMES[Number(d.mes.slice(5, 7)) - 1]}/${d.mes.slice(0, 4)}` : d.ciclo ? `Dez/${d.ciclo - 1} – Nov/${d.ciclo}` : `Ano ${d.ano}`;
  const periodoAnt = d.mes
    ? `${NOMES[Number(d.mes.slice(5, 7)) - 1]}/${Number(d.mes.slice(0, 4)) - 1}`
    : d.ciclo
      ? `Dez/${d.ciclo - 2} – Nov/${d.ciclo - 1}`
      : `Ano ${d.ano - 1}`;
  const variacao = (a: number, b: number) => (d.temAnterior && b ? { valor: (a - b) / b, formato: 'pct' as const } : null);
  const linha = (rotulo: string, campo: string, formato: 'moeda' | 'inteiro') => [
    rotulo,
    { valor: d.atual[campo] ?? 0, formato },
    d.temAnterior ? { valor: d.anterior[campo] ?? 0, formato } : null,
    variacao(d.atual[campo] ?? 0, d.anterior[campo] ?? 0),
  ];
  const resumo = [
    ['Propostas efetivadas', 'propostas', 'inteiro'],
    ['Segurados (clientes)', 'segurados', 'inteiro'],
    ['Prêmio total', 'premioTotal', 'moeda'],
    ['Prêmio líquido', 'premioLiquido', 'moeda'],
    ['Comissão prevista', 'comissao', 'moeda'],
    ['Comissão recebida', 'comissaoRecebida', 'moeda'],
    [nomeRamo ? `Prêmio médio ${nomeRamo}` : 'Custo médio Auto', nomeRamo ? 'premioMedio' : 'autoMedio', 'moeda'],
    ['Bônus de comissão', 'comissaoBonus', 'moeda'],
  ].map(([rot, campo, f]) => linha(rot!, campo!, f as 'moeda' | 'inteiro'));
  const gerado = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  const filtros = [
    [],
    ['Filtros'],
    d.ciclo ? ['Ciclo', periodo] : ['Ano', String(d.ano)],
    ['Mês', d.mes ? periodo : d.ciclo ? 'Ciclo inteiro' : 'Ano inteiro'],
    ['Grupo de produção', nomeGrupo ?? 'Todos os grupos'],
    ['Seguradora', d.seguradoras.find((x) => x.id === d.seguradora)?.nome ?? 'Todas as seguradoras'],
    ...(d.ateDia ? [['Mês em andamento', `os dois anos até o dia ${d.ateDia.slice(8, 10)}`]] : []),
    ['Comissão recebida até', d.recebida.ultimoRecebimento?.split('-').reverse().join('/') ?? '—'],
    ['Gerado em', gerado],
  ];
  // Mês a mês: os 12 meses do ciclo (eixo dos gráficos); o atual vai até onde há dados.
  const atualPorMes = new Map(d.mensal.atual.map((m) => [String(m.mes), m]));
  const mensal = d.mensal.anterior.map((ant) => {
    const mesAtual = `${Number(String(ant.mes).slice(0, 4)) + 1}${String(ant.mes).slice(4)}`;
    const at = atualPorMes.get(mesAtual);
    const n = (o: Record<string, number | string> | undefined, c: string) => (o ? Number(o[c] ?? 0) : null);
    return [
      mesAno(mesAtual),
      n(at, 'propostas'),
      d.temAnterior ? n(ant, 'propostas') : null,
      n(at, 'premioLiquido'),
      d.temAnterior ? n(ant, 'premioLiquido') : null,
      n(at, 'comissao'),
      d.temAnterior ? n(ant, 'comissao') : null,
      n(at, 'comissaoRecebida'),
      d.temAnterior ? n(ant, 'comissaoRecebida') : null,
    ];
  });
  const a1 = String(d.ano);
  const a0 = String(d.ano - 1);
  const arquivo = gerarXlsxAbas([
    {
      nome: 'Resumo',
      filtro: false,
      colunas: [
        { titulo: 'Comissões', largura: 30 },
        { titulo: periodo, largura: 22 },
        { titulo: `Ano passado (${periodoAnt})`, largura: 26 },
        { titulo: 'Variação', largura: 10 },
      ],
      linhas: [...resumo, ...filtros],
    },
    {
      nome: 'Mês a mês',
      colunas: [
        { titulo: 'Mês', largura: 10 },
        { titulo: `Propostas ${a1}`, largura: 12, formato: 'inteiro' },
        { titulo: `Propostas ${a0}`, largura: 12, formato: 'inteiro' },
        { titulo: `Prêmio líquido ${a1}`, largura: 18, formato: 'moeda' },
        { titulo: `Prêmio líquido ${a0}`, largura: 18, formato: 'moeda' },
        { titulo: `Comissão prevista ${a1}`, largura: 19, formato: 'moeda' },
        { titulo: `Comissão prevista ${a0}`, largura: 19, formato: 'moeda' },
        { titulo: `Comissão recebida ${a1}`, largura: 19, formato: 'moeda' },
        { titulo: `Comissão recebida ${a0}`, largura: 19, formato: 'moeda' },
      ],
      linhas: mensal,
    },
  ]);
  const partes = ['comparativo', d.mes ?? (d.ciclo ? `ciclo-${d.ciclo - 1}-${d.ciclo}` : String(d.ano)), nomeRamo, nomeGrupo].filter(Boolean).map((p) =>
    String(p)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\w-]+/g, '-')
      .toLowerCase(),
  );
  return { arquivo, nome: `${partes.join('_')}.xlsx` };
}
