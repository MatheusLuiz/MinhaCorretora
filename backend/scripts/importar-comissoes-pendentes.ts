/**
 * Carga das PARCELAS DE COMISSÃO PENDENTES (RptComissaoPend do Quiver, CSV ou XLSX) em
 * app.comissao_pendente (usuário, 13/11/2026). Substitui a carga anterior inteira. A tela Financeiro
 * faz o mesmo pelo botão "Enviar relatório de pendentes".
 *
 *   npm run importar:comissoes-pendentes -w backend -- "C:\...\RptComissaoPend.CSV" [--simular]
 */
import '../src/config/env';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { prisma } from '../src/config/prisma';
import { importarPendentes } from '../src/services/comissao-pendente';

const args = process.argv.slice(2);
const arquivo = args.find((a) => !a.startsWith('--'));
const simular = args.includes('--simular');
if (!arquivo || !existsSync(arquivo)) {
  console.error('Uso: npm run importar:comissoes-pendentes -w backend -- "<RptComissaoPend.CSV>" [--simular]');
  process.exit(1);
}

importarPendentes(readFileSync(arquivo), basename(arquivo), null, simular)
  .then((r) =>
    console.log(
      `${simular ? 'SIMULAÇÃO: ' : ''}${r.parcelas} parcelas, R$ ${r.total.toFixed(2)}; ligadas a apólice: ${r.ligadasApolice}; sem previsão: ${r.semData}`,
    ),
  )
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
