/**
 * Propostas que SUMIRAM do relatório do Quiver (usuário, 08/12/2026): quando a proposta é refeita no Quiver ela ganha
 * outro "Código do Documento" e a antiga some; a importação nunca apaga, e a antiga contava em dobro com a nova.
 * Regra: o relatório ENVIADO de um mês, cobrindo o mês todo, traz todas as apólices com início de vigência nele;
 * a do Quiver gravada naquele mês que não veio é marcada (excluida_quiver_em) e sai dos números; se o código voltar
 * num relatório, desmarca. Nada é apagado.
 */
import { Prisma } from '../../generated/prisma/client';
import { dataBr, type Linha } from '../../util/planilhas';

type Banco = Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>;

/** Linhas do Quiver que são apólice (não endosso/fatura) com início de vigência no mês "AAAA-MM". */
export const apolicesQuiverDoMes = (linhas: Linha[], mes: string): Linha[] =>
  linhas.filter((r) => r['Tipo documento'] === 'APÓLICE' && r['Início de Vigência']?.slice(3) === `${mes.slice(5)}/${mes.slice(0, 4)}`);

/** O relatório cobre o mês todo? (tem início de vigência nos 3 primeiros e nos 3 últimos dias do mês) */
export function cobreOMes(linhasDoMes: Linha[], mes: string): boolean {
  const dias = linhasDoMes.map((r) => Number((dataBr(r['Início de Vigência']) ?? '').slice(8, 10))).filter((d) => d > 0);
  if (!dias.length) return false;
  const ultimo = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
  return Math.min(...dias) <= 3 && Math.max(...dias) >= ultimo - 2;
}

/**
 * Dá para usar este relatório para marcar as que sumiram do mês? Só se for o relatório DO MÊS (pelo menos 80% das
 * apólices com vigência nele: o relatório grande de vários meses não serve, ele não traz todas) e cobrir o mês todo.
 */
export function relatorioDoMes(todasAsLinhas: Linha[], mes: string): { ok: boolean; motivo: string } {
  const apolices = todasAsLinhas.filter((r) => r['Tipo documento'] === 'APÓLICE');
  const doMes = apolicesQuiverDoMes(todasAsLinhas, mes);
  if (!apolices.length || doMes.length < apolices.length * 0.8)
    return { ok: false, motivo: `não é um relatório só do mês (${doMes.length} de ${apolices.length} apólices com vigência nele)` };
  if (!cobreOMes(doMes, mes)) return { ok: false, motivo: 'não cobre o mês todo' };
  return { ok: true, motivo: '' };
}

/** Trava: se sumir mais que isto das do Quiver do mês, não marca nada (relatório filtrado ou incompleto). */
const LIMITE_SUMIDAS = 0.05;

const proximoMes = (mes: string) => {
  const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 1));
  return d.toISOString().slice(0, 10);
};

/**
 * Marca as do Quiver do mês cujo código não aparece em NENHUMA linha do relatório (qualquer tipo ou mês: se a
 * vigência mudou de mês, continua lá) e desmarca as que voltaram. simular = só conta.
 */
export async function marcarExcluidasQuiver(db: Banco, mes: string, todasAsLinhas: Linha[], simular = false) {
  const ids = [...new Set(todasAsLinhas.map((r) => (r['Código do Documento'] ?? '').trim()).filter((x) => /^\d+$/.test(x)))];
  const de = `${mes}-01`;
  const ate = proximoMes(mes);
  const fora = Prisma.sql`a.origem = 'quiver_relatorio' AND a.inicio_vigencia >= ${de}::date AND a.inicio_vigencia < ${ate}::date
    AND NOT (a.id_origem::text = ANY(${ids}::text[]))`;
  const volta = Prisma.sql`a.origem = 'quiver_relatorio' AND a.excluida_quiver_em IS NOT NULL AND a.id_origem::text = ANY(${ids}::text[])`;
  const [x] = await db.$queryRaw<{ excluidas: number; voltaram: number; sumidas: number; total: number }[]>(Prisma.sql`
    SELECT (SELECT count(*)::int FROM app.apolice a WHERE ${fora} AND a.excluida_quiver_em IS NULL) AS excluidas,
           (SELECT count(*)::int FROM app.apolice a WHERE ${volta}) AS voltaram,
           (SELECT count(*)::int FROM app.apolice a WHERE ${fora}) AS sumidas,
           (SELECT count(*)::int FROM app.apolice a WHERE a.origem = 'quiver_relatorio'
               AND a.inicio_vigencia >= ${de}::date AND a.inicio_vigencia < ${ate}::date) AS total`);
  if (x!.sumidas > x!.total * LIMITE_SUMIDAS)
    return { excluidas: 0, voltaram: 0, aviso: `sumiram ${x!.sumidas} de ${x!.total} (mais de 5%): nada marcado, confira o relatório` };
  if (simular) return { excluidas: x!.excluidas, voltaram: x!.voltaram, aviso: '' };
  const excluidas = await db.$executeRaw(Prisma.sql`UPDATE app.apolice a SET excluida_quiver_em = now() WHERE ${fora} AND a.excluida_quiver_em IS NULL`);
  const voltaram = await db.$executeRaw(Prisma.sql`UPDATE app.apolice a SET excluida_quiver_em = NULL WHERE ${volta}`);
  return { excluidas, voltaram, aviso: '' };
}
