/**
 * Liga de novo as linhas dos extratos de comissão ainda sem apólice (03/12/2026). A importação de produção já faz
 * isso no fim; este script é para rodar à mão (ex.: depois de cadastrar apólices por fora).
 *
 *   npx tsx scripts/religar-comissoes.ts          (a partir de backend/)
 */
import { prisma } from '../src/config/prisma';
import { religarComissoes } from '../src/services/importacao-comissao';

religarComissoes()
  .then((r) => console.log(`Linhas de extrato sem apólice: ${r.antes} antes → ${r.depois} depois (${r.antes - r.depois} ligadas).`))
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
