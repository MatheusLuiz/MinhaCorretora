/**
 * Cancelamento vindo do TELEPORT, de qualquer mês do arquivo (usuário, 08/12/2026: um cliente, as 2 apólices
 * canceladas no Teleport e ativas no sistema; ~95 assim em 2026). Mesma ideia de canceladas-quiver.ts.
 * A apólice (endosso 0) "Cancelada" no Teleport cancela no sistema:
 *  - a de origem Teleport com o mesmo certificado;
 *  - a do Quiver do mesmo cliente com o mesmo número de apólice (6+ dígitos): vale o cancelamento do Teleport
 *    mesmo que o Quiver ainda diga Ativa.
 * Só ATUALIZA (situação e data); não cria nada.
 */
import { Prisma } from '../../generated/prisma/client';
import { dataBr, type Linha } from '../../util/planilhas';

type Banco = Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>;

export interface CanceladaTeleport {
  id: number;
  origem: string;
  codigo: string;
  cliente: string;
  inicio: string;
  data: string;
}

export async function atualizarCanceladasTeleport(db: Banco, linhas: Linha[], simular = false): Promise<CanceladaTeleport[]> {
  const v: Prisma.Sql[] = [];
  const vistos = new Set<string>();
  for (const r of linhas) {
    const cert = (r['Certificado TELEPORT'] ?? '').trim();
    const data = dataBr(r['Cancelamento']);
    if (r['Endosso'] !== '0' || r['Situação'] !== 'Cancelada' || !/^\d+$/.test(cert) || !data || vistos.has(cert)) continue;
    vistos.add(cert);
    const num = (r['Núm. da Apólice'] ?? '').replace(/\D/g, '').replace(/^0+/, '');
    const doc = (r['CPF/CNPJ'] ?? '').replace(/\D/g, '').replace(/^0+/, '');
    v.push(Prisma.sql`(${BigInt(cert)}::bigint, ${num}::text, ${doc}::text, ${data}::date)`);
  }
  if (!v.length) return [];
  const lista = await db.$queryRaw<CanceladaTeleport[]>`
    WITH c(cert, num, doc, data) AS (VALUES ${Prisma.join(v)})
    SELECT DISTINCT ON (a.id) a.id, a.origem, a.id_origem::text AS codigo, p.nome AS cliente,
           to_char(a.inicio_vigencia, 'YYYY-MM-DD') AS inicio, to_char(c.data, 'YYYY-MM-DD') AS data
      FROM c
      JOIN app.apolice a ON (a.origem = 'teleport' AND a.id_origem = c.cert)
                         OR (a.origem = 'quiver_relatorio' AND length(c.num) >= 6
                             AND ltrim(regexp_replace(coalesce(a.numero, ''), '[^0-9]', '', 'g'), '0') = c.num)
      JOIN app.pessoa p ON p.id = a.pessoa_id
      JOIN app.status_apolice s ON s.id = a.status_apolice_id
     WHERE (a.origem = 'teleport' OR ltrim(regexp_replace(p.cpf_cnpj, '[^0-9]', '', 'g'), '0') = c.doc)
       AND (s.nome::text <> 'Cancelada' OR a.cancelada_em IS NULL)
     ORDER BY a.id, c.data`;
  if (simular || !lista.length) return lista;
  const vals = Prisma.join(lista.map((x) => Prisma.sql`(${x.id}::int, ${x.data}::date)`));
  await db.$executeRaw`
    UPDATE app.apolice a
       SET status_apolice_id = (SELECT id FROM app.status_apolice WHERE nome = 'Cancelada'),
           cancelada_em = coalesce(a.cancelada_em, v.data),
           atualizado_em = now()
      FROM (VALUES ${vals}) v(id, data)
     WHERE a.id = v.id`;
  return lista;
}
