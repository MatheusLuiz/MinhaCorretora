/**
 * Junta a MESMA venda gravada duas vezes: uma vinda do Teleport e outra do relatório do Quiver (usuário, 07 e
 * 08/12/2026). Usado pela importação (todo mês, sozinho) e pelo script juntar-teleport-duplicadas.
 *
 * Par = apólice 'teleport' + apólice 'quiver_relatorio' do MESMO cliente, início a até 31 dias, e: número idêntico com
 * 6+ dígitos (a seguradora pode diferir, ex. Porto × Azul); ou mesmo chassi com um dos dois sem número e nenhum
 * cancelado (2 números diferentes = 2 apólices); ou, com a mesma seguradora, um número terminando
 * no outro (mín. 6 dígitos) ou, sem número, mesmo início e prêmio a menos de R$ 2. Cada apólice entra em um par só.
 *
 * Fica a do QUIVER; ela recebe o que estiver vazio na do Teleport (número, emissão, chassi, placa, zero km, vendedor),
 * passa a "via Teleport" e herda o cancelamento; tudo o que apontava para a do Teleport passa para ela; a do Teleport
 * é apagada.
 */
import { Prisma } from '../../generated/prisma/client';

type Banco = Pick<Prisma.TransactionClient, '$executeRawUnsafe' | '$queryRawUnsafe'>;

export interface Par {
  tid: number;
  qid: number;
  tnum: string | null;
  qnum: string | null;
  tini: string;
  qini: string;
  criterio: string;
  nome?: string;
  dias: number;
}

/** Pares a juntar. mes (AAAA-MM): só com a do Quiver começando nesse mês. par: "<certificado>:<código>" conferido à mão. */
export async function paresTeleportQuiver(db: Banco, op: { mes?: string; par?: string } = {}): Promise<Par[]> {
  const { mes: MES, par: PAR } = op;
  if (MES && !/^\d{4}-\d{2}$/.test(MES)) throw new Error('mes=AAAA-MM');
  if (PAR) {
    const [cert, cod] = PAR.split(':');
    if (!/^\d+$/.test(cert ?? '') || !/^\d+$/.test(cod ?? '')) throw new Error('--par=<certificado>:<código>');
    return db.$queryRawUnsafe<Par[]>(`
      SELECT t.id AS tid, q.id AS qid, t.numero AS tnum, q.numero AS qnum,
             to_char(t.inicio_vigencia, 'YYYY-MM-DD') AS tini, to_char(q.inicio_vigencia, 'YYYY-MM-DD') AS qini,
             abs(q.inicio_vigencia - t.inicio_vigencia)::int AS dias, 'conferido à mão' AS criterio,
             (SELECT nome FROM app.pessoa WHERE id = t.pessoa_id) AS nome
        FROM app.apolice t JOIN app.apolice q ON q.pessoa_id = t.pessoa_id
       WHERE t.origem = 'teleport' AND t.id_origem = ${cert} AND q.origem = 'quiver_relatorio' AND q.id_origem = ${cod}`);
  }
  const brutos = await db.$queryRawUnsafe<Par[]>(`
    WITH t AS (
      SELECT a.*, ltrim(regexp_replace(coalesce(a.numero, ''), '[^0-9]', '', 'g'), '0') AS dig,
             upper(regexp_replace(coalesce(a.chassi, ''), '[^A-Za-z0-9]', '', 'g')) AS ch
        FROM app.apolice a WHERE a.origem = 'teleport'
    ), q AS (
      SELECT a.*, ltrim(regexp_replace(coalesce(a.numero, ''), '[^0-9]', '', 'g'), '0') AS dig,
             upper(regexp_replace(coalesce(a.chassi, ''), '[^A-Za-z0-9]', '', 'g')) AS ch
        FROM app.apolice a WHERE a.origem = 'quiver_relatorio'${MES ? ` AND to_char(a.inicio_vigencia, 'YYYY-MM') = '${MES}'` : ''}
    )
    SELECT t.id AS tid, q.id AS qid, t.numero AS tnum, q.numero AS qnum,
           to_char(t.inicio_vigencia, 'YYYY-MM-DD') AS tini, to_char(q.inicio_vigencia, 'YYYY-MM-DD') AS qini,
           abs(q.inicio_vigencia - t.inicio_vigencia)::int AS dias,
           CASE WHEN t.dig <> '' AND t.dig = q.dig THEN 'número igual'
                WHEN t.dig <> '' AND q.dig <> '' THEN 'número com prefixo'
                WHEN q.seguradora_id = t.seguradora_id AND q.inicio_vigencia = t.inicio_vigencia
                     AND abs(coalesce(q.premio_liquido, 0) - coalesce(t.premio_liquido, 0)) < 2 THEN 'sem número: início e prêmio'
                ELSE 'mesmo chassi' END AS criterio,
           (SELECT nome FROM app.pessoa WHERE id = t.pessoa_id) AS nome
      FROM t JOIN q ON q.pessoa_id = t.pessoa_id AND abs(q.inicio_vigencia - t.inicio_vigencia) <= 31
     WHERE -- número idêntico (6+ dígitos): a mesma apólice, mesmo com a seguradora gravada diferente em cada origem
           -- (Teleport "Porto Seguro" × Quiver "Azul", Mapfre × Aliro; 07/12/2026)
           (length(t.dig) >= 6 AND t.dig = q.dig)
        -- mesmo chassi (usuário, 08/12/2026: Teleport 19/11 × Quiver 24/11,
        -- seguradora Yelum × Porto): só se um dos dois está sem número (2 números diferentes = 2 apólices, ex.
) e nenhum cancelado (Teleport cancelado + Quiver ativo = refeita; já não conta em dobro)
        OR (length(t.ch) >= 11 AND t.ch = q.ch AND (t.dig = '' OR q.dig = '')
            AND t.cancelada_em IS NULL AND q.cancelada_em IS NULL)
        OR (q.seguradora_id = t.seguradora_id AND (
             (t.dig <> '' AND q.dig <> '' AND (
                t.dig = q.dig
                OR (length(q.dig) >= 6 AND t.dig LIKE '%' || q.dig)
                OR (length(t.dig) >= 6 AND q.dig LIKE '%' || t.dig)))
          OR ((t.dig = '' OR q.dig = '') AND q.inicio_vigencia = t.inicio_vigencia
              AND abs(coalesce(q.premio_liquido, 0) - coalesce(t.premio_liquido, 0)) < 2)))`);
  // Um par por apólice: primeiro número igual, depois prefixo, depois sem número; entre iguais, o início mais perto.
  const ordem = { 'número igual': 0, 'número com prefixo': 1, 'sem número: início e prêmio': 2, 'mesmo chassi': 3 } as Record<string, number>;
  brutos.sort((a, b) => ordem[a.criterio]! - ordem[b.criterio]! || a.dias - b.dias || a.tid - b.tid);
  const usadasT = new Set<number>();
  const usadasQ = new Set<number>();
  const escolhidos: Par[] = [];
  for (const p of brutos) {
    if (usadasT.has(p.tid) || usadasQ.has(p.qid)) continue;
    usadasT.add(p.tid);
    usadasQ.add(p.qid);
    escolhidos.push(p);
  }
  return escolhidos;
}

/** Tabelas que apontam para a apólice (coluna com o id). */
const VINCULOS: [string, string][] = [
  ['app.apolice', 'apolice_anterior_id'],
  ['app.atendimento', 'apolice_id'],
  ['app.comissao_pendente', 'apolice_id'],
  ['app.comissao_recebida', 'apolice_id'],
  ['app.cotacao', 'apolice_renovada_id'],
  ['app.importacao_pendente', 'apolice_id'],
  ['app.pendencia_documento', 'apolice_id'],
  ['app.pendencia_pagamento', 'apolice_id'],
  ['app.pessoa_ocorrencia', 'apolice_id'],
];

/** Junta os pares (dentro da transação de quem chama). */
export async function juntarPares(tx: Banco, lista: Par[]): Promise<Record<string, number>> {
  if (!lista.length) return { apagadas: 0 };
  const ids = lista.map((p) => p.tid);
  const mapa = lista.map((p) => `(${p.tid}, ${p.qid})`).join(', ');
  const r: Record<string, number> = {};
  await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS par_tq`);
  await tx.$executeRawUnsafe(`CREATE TEMP TABLE par_tq (tid int PRIMARY KEY, qid int NOT NULL) ON COMMIT DROP`);
  await tx.$executeRawUnsafe(`INSERT INTO par_tq VALUES ${mapa}`);
  // 1) a do Quiver recebe o que está vazio nela e o cancelamento/emissão da do Teleport
  r.completadas = await tx.$executeRawUnsafe(`
    UPDATE app.apolice q SET
      numero = coalesce(q.numero, t.numero),
      emitida_em = coalesce(q.emitida_em, t.emitida_em),
      proposta_em = coalesce(q.proposta_em, t.proposta_em),
      premio_liquido = coalesce(q.premio_liquido, t.premio_liquido),
      premio_total = coalesce(q.premio_total, t.premio_total),
      chassi = coalesce(q.chassi, t.chassi),
      placa = coalesce(q.placa, t.placa),
      veiculo_zero_km = coalesce(q.veiculo_zero_km, t.veiculo_zero_km),
      funcionario_id = CASE WHEN q.funcionario_id IS NULL AND q.produtor_loja_id IS NULL THEN t.funcionario_id ELSE q.funcionario_id END,
      produtor_loja_id = CASE WHEN q.funcionario_id IS NULL AND q.produtor_loja_id IS NULL THEN t.produtor_loja_id ELSE q.produtor_loja_id END,
      via_teleport = true,
      status_apolice_id = CASE
        WHEN ts.nome::text ILIKE 'cancel%' THEN t.status_apolice_id
        WHEN qs.nome::text ILIKE 'pendente' AND q.numero IS NULL AND t.numero IS NOT NULL THEN t.status_apolice_id
        ELSE q.status_apolice_id END,
      atualizado_em = now()
      FROM par_tq p
      JOIN app.apolice t ON t.id = p.tid
      JOIN app.status_apolice ts ON ts.id = t.status_apolice_id
      JOIN app.apolice q2 ON q2.id = p.qid
      JOIN app.status_apolice qs ON qs.id = q2.status_apolice_id
     WHERE q.id = p.qid`);
  // 2) pendências únicas por apólice: se a do Quiver já tem, a da do Teleport sai
  r.pendDocApagadas = await tx.$executeRawUnsafe(`
    DELETE FROM app.pendencia_documento d USING par_tq p
     WHERE d.apolice_id = p.tid AND d.origem = 'automatica'
       AND EXISTS (SELECT 1 FROM app.pendencia_documento x WHERE x.apolice_id = p.qid AND x.tipo = d.tipo AND x.origem = 'automatica')`);
  r.pendPagApagadas = await tx.$executeRawUnsafe(`
    DELETE FROM app.pendencia_pagamento d USING par_tq p
     WHERE d.apolice_id = p.tid AND EXISTS (SELECT 1 FROM app.pendencia_pagamento x WHERE x.apolice_id = p.qid)`);
  // 3) tudo o que apontava para a do Teleport passa para a do Quiver
  for (const [tabela, coluna] of VINCULOS) {
    r[`${tabela}.${coluna}`] = await tx.$executeRawUnsafe(`UPDATE ${tabela} x SET ${coluna} = p.qid FROM par_tq p WHERE x.${coluna} = p.tid`);
  }
  // 4) a do Teleport sai
  r.apagadas = await tx.$executeRawUnsafe(`DELETE FROM app.apolice WHERE id IN (${ids.join(', ')})`);
  return r;
}
