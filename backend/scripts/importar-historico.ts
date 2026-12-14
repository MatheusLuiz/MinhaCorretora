/**
 * Carga de HISTÓRICO de vários meses a partir de UM relatório de produção do Quiver (RptAnaliseProducao
 * de um período longo), mês a mês, com a mesma lógica da importação mensal (usuário, 12/11/2026:
 * "carregar de dezembro de 2024 a novembro de 2025" para o dashboard Comparativo).
 * Apólice que já existe (origem + id de origem) é pulada; o Teleport do mês entra se houver a pasta.
 *
 *   npm run importar:historico -w backend -- --arquivo "C:\...\RptAnaliseProducao.CSV" --de 2024-12 --ate 2025-11 [--simular] [--detalhe]
 */
import '../src/config/env';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { prisma } from '../src/config/prisma';
import { fontesFixas, importarProducao, NOMES_MES } from '../src/services/importacao-producao';

const args = process.argv.slice(2);
const arg = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const arquivo = arg('--arquivo');
const de = arg('--de');
const ate = arg('--ate');
const simular = args.includes('--simular');
if (!arquivo || !existsSync(arquivo) || !/^\d{4}-\d{2}$/.test(de ?? '') || !/^\d{4}-\d{2}$/.test(ate ?? '')) {
  console.error('Uso: --arquivo <RptAnaliseProducao.CSV> --de AAAA-MM --ate AAAA-MM [--simular]');
  process.exit(1);
}

const DIR = process.env.RELATORIOS_DIR ?? join(homedir(), 'Documents', 'Seguradoras', 'Relatorios');
/** Teleport do mês, se existir a pasta "3 - Teleport\<ano>\<m - Mês>". */
function teleportDoMes(mes: string): string[] {
  const [ano, mm] = mes.split('-');
  const pasta = join(DIR, '3 - Teleport', ano!, `${Number(mm)} - ${NOMES_MES[Number(mm) - 1]}`);
  return existsSync(pasta)
    ? readdirSync(pasta)
        .filter((f) => /\.csv$/i.test(f))
        .map((f) => join(pasta, f))
    : [];
}

const meses: string[] = [];
for (let [a, m] = de!.split('-').map(Number) as [number, number]; `${a}-${String(m).padStart(2, '0')}` <= ate!; m === 12 ? ((a += 1), (m = 1)) : (m += 1)) {
  meses.push(`${a}-${String(m).padStart(2, '0')}`);
}

(async () => {
  const fixas = fontesFixas();
  const resumo: string[] = [];
  for (const mes of meses) {
    const teleport = teleportDoMes(mes);
    const r = await importarProducao({ mes, fontes: { quiver: arquivo!, teleport, ...fixas }, simular, eco: args.includes('--detalhe') });
    resumo.push(`${mes}: ${r.numeros.apolices} apólices no relatório (Teleport: ${teleport.length} arquivo(s)) → gravado ${JSON.stringify(r.gravado ?? {})}`);
    console.log(resumo.at(-1));
  }
})()
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
