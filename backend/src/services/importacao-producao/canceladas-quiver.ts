/**
 * Cancelamento de apólices de QUALQUER mês que vier no arquivo do Quiver (usuário, 08/12/2026: um cliente,
 * vigência 30/09, cancelada no Quiver em 27/10 e Vigente no sistema; ~106 assim em 2026). A importação só monta as
 * apólices com início no mês importado; o cancelamento chega depois, num arquivo de outro mês, e era ignorado.
 * Aqui só ATUALIZA o que já existe (situação e data do cancelamento); não cria apólice.
 */
import { Prisma } from '../../generated/prisma/client';
import { dataBr, type Linha } from '../../util/planilhas';

type Banco = Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>;

export interface CanceladaQuiver {
  id: number;
  codigo: string;
  cliente: string;
  inicio: string;
  data: string;
}

/** Apólices do Quiver canceladas no arquivo e ainda não canceladas no sistema (ou sem a data). simular: só lista. */
export async function atualizarCanceladasQuiver(db: Banco, linhas: Linha[], simular = false): Promise<CanceladaQuiver[]> {
  const porCodigo = new Map<string, string>();
  for (const r of linhas) {
    const cod = (r['Código do Documento'] ?? '').trim();
    const data = dataBr(r['Data Cancelamento']);
    if (r['Tipo documento'] === 'APÓLICE' && r['Situação'] === 'Cancelada' && /^\d+$/.test(cod) && data) porCodigo.set(cod, data);
  }
  if (!porCodigo.size) return [];
  const valores = Prisma.join([...porCodigo].map(([c, d]) => Prisma.sql`(${BigInt(c)}::bigint, ${d}::date)`));
  const lista = await db.$queryRaw<CanceladaQuiver[]>`
    SELECT a.id, a.id_origem::text AS codigo, p.nome AS cliente, to_char(a.inicio_vigencia, 'YYYY-MM-DD') AS inicio,
           to_char(v.data, 'YYYY-MM-DD') AS data
      FROM (VALUES ${valores}) v(cod, data)
      JOIN app.apolice a ON a.origem = 'quiver_relatorio' AND a.id_origem = v.cod
      JOIN app.pessoa p ON p.id = a.pessoa_id
      JOIN app.status_apolice s ON s.id = a.status_apolice_id
     WHERE s.nome::text <> 'Cancelada' OR a.cancelada_em IS NULL
     ORDER BY a.inicio_vigencia, a.id`;
  if (simular || !lista.length) return lista;
  await db.$executeRaw`
    UPDATE app.apolice a
       SET status_apolice_id = (SELECT id FROM app.status_apolice WHERE nome = 'Cancelada'),
           cancelada_em = coalesce(a.cancelada_em, v.data),
           atualizado_em = now()
      FROM (VALUES ${valores}) v(cod, data)
     WHERE a.id IN (${Prisma.join(lista.map((x) => x.id))}) AND a.id_origem = v.cod`;
  return lista;
}
