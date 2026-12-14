/**
 * Importação de um MÊS de produção pelas pastas de RELATORIOS_DIR. A lógica fica em
 * src/services/importacao-producao.ts (a mesma da tela Configurações › Importação).
 *
 *   npm run importar:producao -w backend                       (outubro/2026, banco do DATABASE_URL)
 *   npm run importar:producao -w backend -- --simular          (só mostra, não grava)
 *   npm run importar:producao -w backend -- --mes 2026-11      (outro mês)
 *   npm run importar:producao -w backend -- --grupos           (refaz grupo de origem e marca Especial de quem já existe)
 */
import '../src/config/env';
import { prisma } from '../src/config/prisma';
import { caminhosDoMes, importarProducao } from '../src/services/importacao-producao';

const args = process.argv.slice(2);
const arg = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const mes = arg('--mes') ?? '2026-10';

importarProducao({ mes, fontes: caminhosDoMes(mes), simular: args.includes('--simular'), refazerGrupos: args.includes('--grupos'), eco: true })
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
