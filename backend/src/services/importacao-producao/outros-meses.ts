/**
 * Apólices do Quiver de OUTROS meses que vieram no arquivo e não estão no sistema (usuário, 08/12/2026:
 * Alimentos, vigência 26/10, só no relatório de 26/11, importado como novembro: ficou de fora). A importação do mês
 * escolhido também cadastra essas, cada uma no mês da vigência dela, com as mesmas regras. Só meses que já tiveram
 * importação do Quiver (não abre mês novo) e só códigos que o sistema não tem (nada é refeito).
 */
import { prisma } from '../../config/prisma';
import { comCabecalho, lerCsv } from '../../util/planilhas';

/** mês "AAAA-MM" → códigos que faltam, fora dos meses `ignorar` (os que já estão sendo importados). */
export async function codigosDeOutrosMeses(quiver: Buffer, ignorar: string[]): Promise<Map<string, string[]>> {
  const porMes = new Map<string, string[]>();
  for (const r of comCabecalho(lerCsv(quiver), 'Código do Documento')) {
    const cod = (r['Código do Documento'] ?? '').trim();
    const [, m, a] = (r['Início de Vigência'] ?? '').split('/');
    const mes = a && m ? `${a.slice(0, 4)}-${m}` : '';
    // Sem CPF/CNPJ: proposta velha sem cliente (ex.: Noessa 626793, a venda é a 627060), não é apólice que falta.
    if (!(r['CPF/CNPJ'] ?? '').replace(/\D/g, '')) continue;
    if (r['Tipo documento'] !== 'APÓLICE' || !/^\d+$/.test(cod) || !/^\d{4}-\d{2}$/.test(mes) || ignorar.includes(mes)) continue;
    porMes.set(mes, [...(porMes.get(mes) ?? []), cod]);
  }
  if (!porMes.size) return porMes;
  const importados = new Set(
    (
      await prisma.$queryRaw<{ m: string }[]>`SELECT DISTINCT to_char(mes, 'YYYY-MM') AS m FROM app.importacao_arquivo WHERE sistema = 'quiver'`
    ).map((x) => x.m),
  );
  const todos = [...porMes.values()].flat().map((c) => BigInt(c));
  const existem = new Set(
    (
      await prisma.$queryRaw<{ c: string }[]>`
        SELECT id_origem::text AS c FROM app.apolice WHERE origem = 'quiver_relatorio' AND id_origem = ANY(${todos}::bigint[])`
    ).map((x) => x.c),
  );
  const faltam = new Map<string, string[]>();
  for (const [mes, cods] of porMes) {
    if (!importados.has(mes)) continue;
    const f = [...new Set(cods.filter((c) => !existem.has(c)))];
    if (f.length) faltam.set(mes, f);
  }
  return faltam;
}
