/**
 * Preenche app.apolice.comissao das apólices do Quiver que já estão no banco (usuário, 12/11/2026:
 * dashboard Comparativo), lendo a coluna "Comissão" dos relatórios de produção (RptAnaliseProducao.CSV).
 * Casa pelo "Código do Documento" (= id_origem das apólices de origem quiver_relatorio). Só linhas APÓLICE.
 * Sem argumentos lê todos os RptAnaliseProducao.CSV das pastas de RELATORIOS_DIR; ou passe arquivos.
 *
 *   npm run preencher:comissao -w backend [-- "C:\...\RptAnaliseProducao.CSV" ...] [--simular]
 */
import '../src/config/env';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { prisma } from '../src/config/prisma';
import { comUsuario } from '../src/util/auditoria';
import { comCabecalho, lerCsv, numeroBr } from '../src/util/planilhas';

const args = process.argv.slice(2);
const simular = args.includes('--simular');
// Desativado (usuário, 24/11/2026: "zere os dados de comissões importados do quiver"): a comissão da
// apólice vem do % do extrato da seguradora. Só com --forcar.
if (!args.includes('--forcar')) {
  console.error('Comissão do Quiver desativada: a comissão da apólice vem do extrato da seguradora (Importar dados → seguradora → Comissão).');
  process.exit(1);
}
const DIR = process.env.RELATORIOS_DIR ?? join(homedir(), 'Documents', 'Seguradoras', 'Relatorios');

function procurar(pasta: string): string[] {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).flatMap((n) => {
    const p = join(pasta, n);
    return statSync(p).isDirectory() ? procurar(p) : /^RptAnaliseProducao\.csv$/i.test(n) ? [p] : [];
  });
}

const arquivos = args.filter((a) => !a.startsWith('--'));
const fontes = arquivos.length ? arquivos : procurar(DIR);

(async () => {
  const comissao = new Map<string, number>();
  for (const f of fontes) {
    let n = 0;
    for (const r of comCabecalho(lerCsv(f), 'Código do Documento')) {
      if (r['Tipo documento'] !== 'APÓLICE' || !r['Código do Documento']) continue;
      const v = numeroBr(r['Comissão']);
      if (v === null) continue;
      comissao.set(r['Código do Documento'], v);
      n++;
    }
    console.log(`${f}: ${n} apólices com comissão`);
  }
  const ids = [...comissao.keys()];
  const valores = ids.map((k) => comissao.get(k)!);
  console.log(`Total: ${ids.length} códigos de documento`);
  if (simular) {
    const [{ casam }] = await prisma.$queryRaw<{ casam: number }[]>`
      SELECT count(*)::int AS casam FROM app.apolice WHERE origem = 'quiver_relatorio' AND id_origem::text = ANY(${ids})`;
    console.log(`SIMULAÇÃO: ${casam} apólices do banco seriam preenchidas.`);
    return;
  }
  // Usuário da auditoria: o 1º Administrador (como a importação).
  const adm = await prisma.user.findFirst({ where: { perfil: { nome: 'Administrador' }, ativo: true }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (!adm) throw new Error('Nenhum Administrador para a auditoria.');
  const atualizadas = await comUsuario(
    { usuarioId: adm.id },
    (tx) =>
      // Mesma correção da importação (services/correcao-comissao.ts): comissão maior que o prêmio que, ÷100,
      // dá até 40% do prêmio = vírgula fora do lugar; o valor do Quiver fica em comissao_quiver.
      tx.$executeRaw`
      WITH v AS (
        SELECT a.id, v.comissao AS quiver,
               (v.comissao > greatest(coalesce(a.premio_liquido, 0), coalesce(a.premio_total, 0))
                AND v.comissao / 100 <= 0.4 * greatest(coalesce(a.premio_liquido, 0), coalesce(a.premio_total, 0))) AS virgula
        FROM unnest(${ids}::text[], ${valores}::numeric[]) AS v(id, comissao)
        JOIN app.apolice a ON a.origem = 'quiver_relatorio' AND a.id_origem::text = v.id
      )
      UPDATE app.apolice a
      SET comissao = CASE WHEN v.virgula THEN round(v.quiver / 100, 2) ELSE v.quiver END,
          comissao_quiver = CASE WHEN v.virgula THEN v.quiver END,
          comissao_correcao = CASE WHEN v.virgula THEN 'vírgula (÷100)' END
      FROM v
      WHERE a.id = v.id
        -- correção manual (migration 20261113020000) fica enquanto o Quiver mantiver o mesmo valor errado
        AND NOT (coalesce(a.comissao_correcao, '') LIKE 'manual%' AND a.comissao_quiver = v.quiver)
        AND (a.comissao IS DISTINCT FROM CASE WHEN v.virgula THEN round(v.quiver / 100, 2) ELSE v.quiver END
          OR a.comissao_quiver IS DISTINCT FROM CASE WHEN v.virgula THEN v.quiver END)`,
    { timeout: 600_000 },
  );
  console.log(`Apólices preenchidas: ${atualizadas}`);
  const [{ sem }] = await prisma.$queryRaw<{ sem: number }[]>`
    SELECT count(*)::int AS sem FROM app.apolice WHERE origem = 'quiver_relatorio' AND comissao IS NULL`;
  console.log(`Apólices do Quiver ainda sem comissão: ${sem}`);
})()
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
