/**
 * Preenche app.comissao_recebida.ramo_id das linhas que estão sem ramo, a partir do ramo e do produto
 * já gravados (NomeRamo/Produto do Quiver), com o mesmo de-para da produção (usuário, 12/11/2026: filtro
 * de ramo no Comparativo). Não precisa do relatório original. Pode rodar de novo.
 *
 *   npm run classificar:ramo-comissoes -w backend [-- --simular]
 */
import '../src/config/env';
import { prisma } from '../src/config/prisma';
import { chave } from '../src/util/planilhas';
import { ramoDoQuiver } from '../src/services/importacao-producao';

const simular = process.argv.includes('--simular');

(async () => {
  const idDoRamo = new Map((await prisma.ramo.findMany({ select: { id: true, nome: true } })).map((r) => [chave(r.nome), r.id]));
  const grupos = await prisma.$queryRaw<{ ramo: string | null; produto: string | null; linhas: number }[]>`
    SELECT ramo, produto, count(*)::int AS linhas FROM app.comissao_recebida WHERE ramo_id IS NULL GROUP BY 1, 2`;
  let total = 0;
  const semRamo: Record<string, number> = {};
  for (const g of grupos) {
    // O produto gravado é o nome completo: "IMOBILIÁRIA" no nome também vira o ramo Imobiliária.
    const nome = chave(g.produto ?? '').includes('IMOBILIARIA') ? 'Imobiliária' : ramoDoQuiver(g.ramo ?? undefined, g.produto ?? undefined);
    const id = nome ? idDoRamo.get(chave(nome)) : undefined;
    if (!id) {
      semRamo[g.ramo ?? '(vazio)'] = (semRamo[g.ramo ?? '(vazio)'] ?? 0) + g.linhas;
      continue;
    }
    total += g.linhas;
    if (!simular)
      await prisma.$executeRaw`
        UPDATE app.comissao_recebida SET ramo_id = ${id}
        WHERE ramo_id IS NULL AND ramo IS NOT DISTINCT FROM ${g.ramo} AND produto IS NOT DISTINCT FROM ${g.produto}`;
  }
  console.log(`${simular ? 'SIMULAÇÃO: ' : ''}${total} linhas com ramo; continuam sem ramo (não existe na produção): ${JSON.stringify(semRamo)}`);
})()
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
