/**
 * Carga das PARCELAS DE COMISSÃO PENDENTES (relatório RptComissaoPend do Quiver; usuário, 13/11/2026:
 * "Financeiro pode colocar a de parcelas pendentes") em app.comissao_pendente. O relatório é a
 * fotografia do que está em aberto: cada carga SUBSTITUI a anterior inteira.
 *
 * Usada pela tela Financeiro (enviar o arquivo) e pelo script importar:comissoes-pendentes.
 * Aceita o CSV (";", Latin-1) ou o XLSX exportado do Quiver.
 */
import { prisma } from '../config/prisma';
import type { Prisma } from '../generated/prisma/client';
import { chave, comCabecalho, dataBr, dataExcel, lerCsv, lerXlsx, numeroBr, type Fonte } from '../util/planilhas';
import { ramoDoQuiver } from './importacao-producao';
import { ErroNegocio } from '../util/erros';

/** Colunas que o arquivo precisa ter para ser o relatório de pendentes. */
export const COLUNAS_PENDENTES = ['Prev Pagto', 'Seguradora', 'Valor', 'Documento'];

export interface ResultadoPendentes {
  parcelas: number;
  total: number;
  ligadasApolice: number;
  semData: number;
}

const texto = (s: string | undefined) => {
  const t = (s ?? '').replace(/^="?|"$/g, '').trim();
  return t ? t : null;
};

export async function importarPendentes(fonte: Fonte, nomeArquivo: string, usuarioId: string | null, simular = false): Promise<ResultadoPendentes> {
  const xlsx = /\.xlsx$/i.test(nomeArquivo);
  const linhas = comCabecalho(xlsx ? lerXlsx(fonte) : lerCsv(fonte), 'Prev Pagto');
  const faltam = COLUNAS_PENDENTES.filter((c) => !(linhas[0] && c in linhas[0]));
  if (!linhas.length || faltam.length) {
    throw new ErroNegocio(`Não parece o relatório de comissões pendentes do Quiver (faltam as colunas: ${faltam.join(', ') || 'linhas'}).`);
  }
  // No XLSX a data vem como número serial; no CSV, "dd/mm/aaaa hh:mm:ss".
  const data = (s: string | undefined) => {
    const iso = /^\d+(\.\d+)?$/.test(s ?? '') ? dataExcel(s!) : dataBr(s);
    return iso ? new Date(`${iso}T00:00:00Z`) : null;
  };

  // Liga cada parcela à apólice pelo Documento (id_origem) e pega o ramo dela; sem apólice, o de-para pelo produto.
  const docs = [...new Set(linhas.map((r) => Number((r['Documento'] ?? '').replace(/\D/g, ''))).filter((n) => n > 0))];
  const apolices = docs.length
    ? await prisma.apolice.findMany({
        where: { origem: 'quiver_relatorio', id_origem: { in: docs.map(BigInt) } },
        select: { id: true, id_origem: true, ramo_id: true },
      })
    : [];
  const daApolice = new Map(apolices.map((a) => [Number(a.id_origem), a]));
  const idDoRamo = new Map((await prisma.ramo.findMany({ select: { id: true, nome: true } })).map((r) => [chave(r.nome), r.id]));

  const registros: Prisma.comissao_pendenteCreateManyInput[] = [];
  let total = 0;
  let semData = 0;
  for (const r of linhas) {
    const valor = numeroBr(r['Valor']);
    if (valor === null) continue;
    const doc = Number((r['Documento'] ?? '').replace(/\D/g, '')) || null;
    const ap = doc ? daApolice.get(doc) : undefined;
    const produto = texto(r['Produto']);
    const prev = data(r['Prev Pagto']);
    if (!prev) semData++;
    total += valor;
    registros.push({
      documento: doc ? BigInt(doc) : null,
      apolice_id: ap?.id ?? null,
      ramo_id: ap?.ramo_id ?? idDoRamo.get(chave(ramoDoQuiver(produto ?? undefined, produto ?? undefined) ?? '')) ?? null,
      seguradora: texto(r['Seguradora']) ?? '(sem seguradora)',
      segurado: texto(r['Segurado']),
      apolice: texto(r['Apólice']),
      endosso: texto(r['Endosso']),
      proposta: texto(r['Proposta']),
      produto,
      parcela: texto(r['Parcelas']) ?? texto(r['Parcela']),
      tipo_parcela: texto(r['Descrição tipo de parcela']),
      vencimento: data(r['Vencimento']),
      previsao_pagamento: prev,
      valor: Math.round(valor * 100) / 100,
      grupo_producao: texto(r['Grupo de produção']),
      tipo_negocio: texto(r['Tipo de Negócio']),
      inadimplente: chave(r['Inadimplente']) === 'SIM',
      data_cancelamento: data(r['Data do cancelamento']),
      motivo_cancelamento: texto(r['Motivo do cancelamento']),
      data_emissao: data(r['Data de emissão']),
      arquivo: nomeArquivo.slice(0, 200),
      importado_por: usuarioId,
    });
  }
  const resultado = {
    parcelas: registros.length,
    total: Math.round(total * 100) / 100,
    ligadasApolice: registros.filter((x) => x.apolice_id).length,
    semData,
  };
  if (simular || !registros.length) return resultado;

  await prisma.$transaction(
    async (tx) => {
      await tx.comissao_pendente.deleteMany({});
      for (let i = 0; i < registros.length; i += 2000) await tx.comissao_pendente.createMany({ data: registros.slice(i, i + 2000) });
    },
    { timeout: 600_000 },
  );
  return resultado;
}
