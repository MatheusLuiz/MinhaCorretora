/**
 * Carga das COMISSÕES RECEBIDAS do Quiver (relatório RptComissaoReceb, detalhado) em app.comissao_recebida
 * (usuário, 12/11/2026: gráfico "Comissão recebida por mês" do dashboard Comparativo).
 * Uma linha por parcela recebida. Substitui o período de recebimento do arquivo (do 1º ao último dia
 * com recebimento): pode rodar de novo com um relatório atualizado.
 *
 *   npm run importar:comissoes-recebidas -w backend -- "C:\...\RptComissaoReceb.CSV" [--simular]
 */
import '../src/config/env';
import { existsSync } from 'node:fs';
import { prisma } from '../src/config/prisma';
import type { Prisma } from '../src/generated/prisma/client';
import { chave, comCabecalho, dataBr, lerCsv, numeroBr } from '../src/util/planilhas';
import { ramoDoQuiver } from '../src/services/importacao-producao';
import { corrigirComissaoRecebida } from '../src/services/correcao-comissao';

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
  console.error('Uso: npm run importar:comissoes-recebidas -w backend -- "<RptComissaoReceb.CSV>" [--simular]');
  process.exit(1);
}

const data = (s: string | undefined) => {
  const d = dataBr(s);
  return d ? new Date(`${d}T00:00:00Z`) : null;
};
const texto = (s: string | undefined) => (s && s.trim() ? s.trim() : null);

(async () => {
  // Ramo do cadastro pelo mesmo de-para da produção (filtro de ramo do Comparativo).
  const idDoRamo = new Map((await prisma.ramo.findMany({ select: { id: true, nome: true } })).map((r) => [chave(r.nome), r.id]));
  const ramoId = (ramo: string | undefined, produto?: string) => idDoRamo.get(chave(ramoDoQuiver(ramo, produto) ?? '')) ?? null;
  const linhas = comCabecalho(lerCsv(arquivo), 'Data recebimento');
  const registros: (Prisma.comissao_recebidaCreateManyInput & { data_recebimento: Date; valor: number })[] = [];
  let semData = 0;
  for (const r of linhas) {
    const recebimento = data(r['Data recebimento']);
    const valor = numeroBr(r['Comissão']);
    if (!recebimento || valor === null) {
      semData++;
      continue;
    }
    const doc = (r['CPF/CNPJ'] ?? '').replace(/\D/g, '');
    // Valor errado no Quiver (nº da apólice no campo, vírgula): corrigido; o original fica em valor_quiver.
    const premio = numeroBr(r['Prêmio']);
    const percentual = numeroBr(r['Percentual de comissão']);
    const corr = corrigirComissaoRecebida(valor, premio, percentual);
    registros.push({
      data_recebimento: recebimento,
      data_vencimento: data(r['Data de vencimento']),
      data_recibo: data(r['Data do recibo']),
      seguradora: texto(r['Seguradora']) ?? '(sem seguradora)',
      cliente: texto(r['Cliente']),
      cliente_documento: doc.length === 11 || doc.length === 14 ? doc : null,
      apolice: texto(r['Apólice']),
      endosso: texto(r['Endosso']),
      proposta: texto(r['Proposta']),
      produto: texto(r['Nome Produto'] || r['Produto']),
      ramo: texto(r['NomeRamo']),
      parcela: texto(r['Parcelas']),
      tipo_parcela: texto(r['Descrição tipo de parcela']),
      tipo_documento: texto(r['Tipo documento']),
      recibo: texto(r['Nº Recibo '] ?? r['Nº Recibo']),
      premio,
      percentual,
      ramo_id: ramoId(r['NomeRamo'], r['Produto']),
      valor: corr.valor ?? valor,
      valor_quiver: corr.original,
      correcao: corr.correcao,
    });
  }
  if (!registros.length) throw new Error('Nenhuma linha com data de recebimento e comissão.');
  const datas = registros.map((r) => r.data_recebimento.getTime());
  const de = new Date(Math.min(...datas));
  const ate = new Date(Math.max(...datas));
  const total = registros.reduce((s, r) => s + r.valor, 0);
  console.log(
    `${arquivo}: ${registros.length} parcelas (${semData} linhas sem data/valor puladas), de ${de.toISOString().slice(0, 10)} a ${ate.toISOString().slice(0, 10)}, total R$ ${total.toFixed(2)}`,
  );
  if (simular) return console.log('SIMULAÇÃO: nada gravado.');

  const r = await prisma.$transaction(
    async (tx) => {
      const apagadas = await tx.comissao_recebida.deleteMany({ where: { origem: 'baixa', data_recebimento: { gte: de, lte: ate } } });
      let gravadas = 0;
      for (let i = 0; i < registros.length; i += 2000) gravadas += (await tx.comissao_recebida.createMany({ data: registros.slice(i, i + 2000) })).count;
      // seguradora com extrato importado (ex.: Sancor): no período do extrato vale o extrato, não a baixa do Quiver
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT app.fn_comissao_remover_cobertas_por_extrato() AS n`;
      return { apagadas: apagadas.count, gravadas, cobertas: Number(n) };
    },
    { timeout: 600_000 },
  );
  console.log(
    `Período substituído: ${r.apagadas} parcelas antigas apagadas, ${r.gravadas} gravadas; ${r.cobertas} já cobertas pelo extrato da seguradora (removidas).`,
  );
})()
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
