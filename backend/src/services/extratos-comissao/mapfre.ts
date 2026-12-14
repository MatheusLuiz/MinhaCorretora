/** Extrato de comissão da Mapfre ("ExtratoComissoes_Consolidado_<data>.xlsx"). */
import { lerXlsx } from '../../util/planilhas';
import { type LinhaExtrato, num, texto } from './comum';

/**
 * MAPFRE (usuário, 09/12/2026): o portal baixa um .xlsx consolidado do período (aba "CommissionPayments"), uma linha por
 * parcela paga, vários extratos (pagamentos) no mesmo arquivo. Colunas: Empresa (MSG = seguros, PRE = previdência),
 * Extrato (nº do pagamento), Ramo, Produto, Apolice ("1470002230831" = sucursal 1470 + o nº do Quiver "002230831"),
 * Endosso, Segurado (cortado em 30 letras, sem CPF/CNPJ), Parcela, Data de Pagamento (nº de série do Excel), Premio,
 * % Comissao (fração: 0.8 = 80%), Comissao (da linha), Comissao Liquida e Total Comissao (do extrato, repetidos em cada
 * linha), Debitos. Cada extrato tem uma linha "SALDO DEMONSTRATIVO ANTERIOR" sem apólice: é o débito que veio do
 * extrato anterior (já importado lá) e NÃO vira linha; entra só na conferência: soma das linhas + saldo = Total Comissao.
 */
export function lerMapfre(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const m = lerXlsx(conteudo).map((r) => r.map((c) => (c ?? '').trim()));
  const iCab = m.findIndex((r) => r.includes('Extrato') && r.includes('Apolice') && r.includes('Total Comissao'));
  if (iCab < 0) throw new Error(`${nome}: não é o extrato de comissões consolidado da Mapfre (.xlsx do portal).`);
  const cab = m[iCab]!;
  const col = (r: string[], c: string) => r[cab.indexOf(c)] ?? '';
  const data = (s: string) => {
    const n = Number(s);
    return Number.isFinite(n) && n > 40000 ? new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5) : null;
  };
  const linhas = m.slice(iCab + 1).filter((r) => /^\d+$/.test(col(r, 'Extrato').replace(/\.0$/, '')));
  const extratos = new Map<string, { total: number; liquido: number; saldo: number; soma: number }>();
  const saida: LinhaExtrato[] = [];
  for (const r of linhas) {
    const extrato = col(r, 'Extrato').replace(/\.0$/, '');
    const total = num(col(r, 'Total Comissao'));
    const liquido = num(col(r, 'Comissao Liquida'));
    const valor = num(col(r, 'Comissao'));
    if (total === null || valor === null) throw new Error(`${nome}: extrato ${extrato} sem valor de comissão (${r.join(' | ').slice(0, 120)}).`);
    const e = extratos.get(extrato) ?? extratos.set(extrato, { total, liquido: liquido ?? total, saldo: 0, soma: 0 }).get(extrato)!;
    if (!col(r, 'Apolice')) {
      // "SALDO DEMONSTRATIVO ANTERIOR": débito trazido do extrato anterior
      e.saldo += valor;
      continue;
    }
    e.soma += valor;
    const pagamento = data(col(r, 'Data de Pagamento')) ?? data(col(r, 'Data Credito'));
    if (!pagamento) throw new Error(`${nome}: extrato ${extrato} sem data de pagamento.`);
    const pct = num(col(r, '% Comissao'));
    const premio = num(col(r, 'Premio'));
    const empresa = col(r, 'Empresa');
    const lote = `Extrato ${extrato}`;
    saida.push({
      data_recebimento: pagamento,
      cliente: texto(col(r, 'Segurado').replace(/\s+/g, ' ')),
      apolice: texto(col(r, 'Apolice').replace(/\.0$/, '')),
      endosso: texto(col(r, 'Endosso').replace(/\.0$/, '')),
      ramo: texto(col(r, 'Ramo').replace(/\.0$/, '')),
      produto: texto(col(r, 'Produto').replace(/\.0$/, '')),
      parcela: texto(col(r, 'Parcela').replace(/\.0$/, '')),
      tipo_parcela: empresa === 'PRE' ? 'Previdência' : 'Comissão',
      tipo_documento: `${lote} · ${empresa}`,
      recibo: lote,
      premio: premio || null,
      percentual: pct === null ? null : Math.round(pct * 1e6) / 1e4,
      valor,
      valor_liquido: liquido !== null && total ? Math.round(((valor * liquido) / total) * 100) / 100 : null,
      ramoCadastro: null,
      lote,
      assinatura: [lote, ...r].join('\u0001'),
    });
  }
  if (!extratos.size) throw new Error(`${nome}: nenhum extrato no arquivo.`);
  for (const [extrato, e] of extratos) {
    const conta = Math.round((e.soma + e.saldo) * 100) / 100;
    if (Math.abs(conta - e.total) > 0.05)
      throw new Error(`${nome}: extrato ${extrato} — linhas (${e.soma.toFixed(2)}) + saldo anterior (${e.saldo.toFixed(2)}) não batem com o total (${e.total.toFixed(2)}).`);
  }
  return saida;
}
