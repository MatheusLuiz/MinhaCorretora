/**
 * Carga dos CRÉDITOS DE COMISSÃO que o Quiver não conseguiu baixar (relatório de ocorrências da baixa de
 * comissão, RptRecComOcorrenciasDet) em app.comissao_recebida com origem = 'ocorrencia' (usuário,
 * 12/11/2026). É dinheiro que entrou (Valor recebido, Data do crédito) e entra no gráfico "Comissão
 * recebida por mês". Ocorrências que seriam contadas duas vezes ficam de fora (PARCELA JÁ BAIXADA,
 * BAIXA PARA DOCUMENTO COM COMISSÃO QUITADA). Substitui o período de crédito do arquivo.
 *
 *   npm run importar:comissoes-ocorrencias -w backend -- "C:\...\RptRecComOcorrenciasDet.CSV" [--simular]
 */
import '../src/config/env';
import { existsSync } from 'node:fs';
import { prisma } from '../src/config/prisma';
import type { Prisma } from '../src/generated/prisma/client';
import { chave, comCabecalho, dataBr, lerCsv, numeroBr } from '../src/util/planilhas';
import { ramoDoQuiver } from '../src/services/importacao-producao';
import { corrigirOcorrencias } from '../src/services/correcao-comissao';

const args = process.argv.slice(2);
const arquivo = args.find((a) => !a.startsWith('--'));
const simular = args.includes('--simular');
// Desativado (usuário, 24/11/2026: "zere os dados de comissões importados do quiver"): a comissão recebida
// vem dos extratos das seguradoras (npm run importar:comissao-extrato / tela Importar dados). Só com --forcar.
if (!args.includes('--forcar')) {
  console.error('Comissão do Quiver desativada: use os extratos das seguradoras (Importar dados → seguradora → Comissão).');
  process.exit(1);
}
if (!arquivo || !existsSync(arquivo)) {
  console.error('Uso: npm run importar:comissoes-ocorrencias -w backend -- "<RptRecComOcorrenciasDet.CSV>" [--simular]');
  process.exit(1);
}

/** Ocorrências em que o valor já está (ou estaria) numa baixa: não somam de novo. */
const DUPLICADAS = new Set(['PARCELA JÁ BAIXADA', 'BAIXA PARA DOCUMENTO COM COMISSÃO QUITADA']);

const data = (s: string | undefined) => {
  const d = dataBr(s);
  return d ? new Date(`${d}T00:00:00Z`) : null;
};
const texto = (s: string | undefined) => {
  const t = (s ?? '').replace(/^="?|"$/g, '').trim(); // o Quiver exporta a apólice como ="84999"
  return t ? t : null;
};

(async () => {
  // Ramo do cadastro pelo mesmo de-para da produção (filtro de ramo do Comparativo).
  const idDoRamo = new Map((await prisma.ramo.findMany({ select: { id: true, nome: true } })).map((r) => [chave(r.nome), r.id]));
  const ramoId = (ramo: string | undefined, produto?: string) => idDoRamo.get(chave(ramoDoQuiver(ramo, produto) ?? '')) ?? null;
  const linhas = comCabecalho(lerCsv(arquivo), 'Ocorrência');
  const registros: (Prisma.comissao_recebidaCreateManyInput & { data_recebimento: Date; valor: number })[] = [];
  const fora: Record<string, number> = {};
  for (const r of linhas) {
    const credito = data(r['Data do crédito']);
    const valor = numeroBr(r['Valor recebido']);
    const ocorrencia = texto(r['Ocorrência']) ?? '(sem ocorrência)';
    if (!credito || valor === null) continue;
    if (DUPLICADAS.has(ocorrencia)) {
      fora[ocorrencia] = (fora[ocorrencia] ?? 0) + 1;
      continue;
    }
    const doc = (r['CPF/CNPJ'] ?? '').replace(/\D/g, '');
    const proposta = texto(r['Proposta']);
    registros.push({
      origem: 'ocorrencia',
      ocorrencia,
      data_recebimento: credito,
      data_recibo: data(r['Data do recibo']),
      seguradora: texto(r['Seguradora']) ?? '(sem seguradora)',
      cliente: texto(r['Cliente']),
      cliente_documento: doc.length === 11 || doc.length === 14 ? doc : null,
      apolice: texto(r['Apólice']),
      endosso: texto(r['Endosso']),
      proposta: proposta && proposta !== '0' ? proposta : null,
      ramo: texto(r['Ramo']),
      parcela: texto(r['Parcela']),
      tipo_parcela: texto(r['Tipo de parcela']),
      recibo: texto(r['Recibo']),
      percentual: numeroBr(r['Percentual de comissão']),
      ramo_id: ramoId(r['Ramo']),
      valor,
    });
  }
  if (!registros.length) throw new Error('Nenhuma ocorrência com data do crédito e valor.');
  // Lote com os valores multiplicados por 100 (vírgula fora do lugar): corrigido, original em valor_quiver.
  const corrigidas = corrigirOcorrencias(
    registros.map((r) => ({ data: r.data_recebimento.toISOString().slice(0, 10), seguradora: r.seguradora, valor: r.valor })),
  );
  for (const [i, c] of corrigidas) Object.assign(registros[i]!, { valor: c.valor!, valor_quiver: c.original, correcao: c.correcao });
  if (corrigidas.size) console.log(`Vírgula fora do lugar (÷100): ${corrigidas.size} créditos.`);
  const datas = registros.map((r) => r.data_recebimento.getTime());
  const de = new Date(Math.min(...datas));
  const ate = new Date(Math.max(...datas));
  const total = registros.reduce((s, r) => s + r.valor, 0);
  console.log(
    `${arquivo}: ${registros.length} créditos sem baixa, de ${de.toISOString().slice(0, 10)} a ${ate.toISOString().slice(0, 10)}, total R$ ${total.toFixed(2)}; fora (já contadas numa baixa): ${JSON.stringify(fora)}`,
  );
  if (simular) return console.log('SIMULAÇÃO: nada gravado.');

  const r = await prisma.$transaction(
    async (tx) => {
      const apagadas = await tx.comissao_recebida.deleteMany({ where: { origem: 'ocorrencia', data_recebimento: { gte: de, lte: ate } } });
      let gravadas = 0;
      for (let i = 0; i < registros.length; i += 2000) gravadas += (await tx.comissao_recebida.createMany({ data: registros.slice(i, i + 2000) })).count;
      // seguradora com extrato importado (ex.: Sancor): no período do extrato vale o extrato
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT app.fn_comissao_remover_cobertas_por_extrato() AS n`;
      return { apagadas: apagadas.count, gravadas, cobertas: Number(n) };
    },
    { timeout: 600_000 },
  );
  console.log(
    `Período substituído: ${r.apagadas} ocorrências antigas apagadas, ${r.gravadas} gravadas; ${r.cobertas} já cobertas pelo extrato da seguradora (removidas).`,
  );
})()
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
