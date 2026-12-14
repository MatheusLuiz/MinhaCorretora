/** Extrato de comissão da Sancor. */
import { chave, lerXlsx } from '../../util/planilhas';
import { type LinhaExtrato, dia, num, texto } from './comum';

/** Sub-ramo do extrato da Sancor → ramo do cadastro. */
export const RAMO_SANCOR: Record<string, string> = {
  AUTOMOVEL: 'Auto',
  'CARTA VERDE': 'Carta Verde',
  'COMPREENSIVO EMPRESARIAL': 'Empresarial',
  PRESTAMISTA: 'Prestamista (Exceto Habitacional e Rural)',
  'VIDA EM GRUPO': 'Vida em grupo',
  'VIDA INDIVIDUAL': 'Vida',
  GARANTIA: 'Garantia',
  'RD EQUIPAMENTOS': 'Riscos diversos',
  'SEGURO GARANTIA - SETOR PUBLICO': 'Garantia Segurado - Setor Público',
};

/** Extrato do portal da Sancor: .xlsx, aba "Commissions", uma linha por pagamento. */
export function lerSancor(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const linhas = lerXlsx(conteudo);
  const i = linhas.findIndex((l) => l.includes('Data de Pagamento') && l.includes('Valor Bruto (R$)'));
  if (i < 0) throw new Error(`${nome}: não é o extrato de comissões da Sancor (sem "Data de Pagamento" / "Valor Bruto (R$)").`);
  const cab = linhas[i]!;
  const col = (r: string[], c: string) => r[cab.indexOf(c)];
  const saida: LinhaExtrato[] = [];
  for (const r of linhas.slice(i + 1)) {
    if (r.every((v) => !v.trim())) continue;
    // linha de TOTAIS no fim do extrato: só os valores, sem apólice nem data
    if (!texto(col(r, 'Apólice')) && !texto(col(r, 'Data de Pagamento'))) continue;
    const pagamento = dia(col(r, 'Data de Pagamento'));
    const valor = num(col(r, 'Valor Bruto (R$)'));
    if (!pagamento || valor === null) throw new Error(`${nome}: linha sem data de pagamento ou valor bruto (${r.join(' | ').slice(0, 120)}).`);
    const doc = (col(r, 'CPF/CNPJ Segurado') ?? '').replace(/\D/g, '');
    const subRamo = texto(col(r, 'Sub-Ramo'));
    saida.push({
      data_recebimento: pagamento,
      data_recibo: dia(col(r, 'Criado em')),
      cliente: texto(col(r, 'Segurado')),
      cliente_documento: doc.length === 11 || doc.length === 14 ? doc : null,
      apolice: texto(col(r, 'Apólice')),
      endosso: texto(col(r, 'Endosso')),
      parcela: texto(col(r, 'Parcela')),
      produto: subRamo,
      ramo: texto(col(r, 'Ramo')),
      tipo_parcela: texto(col(r, 'Tipo de Pagamento')),
      premio: num(col(r, 'Prêmio Tarifário (R$)')),
      percentual: num(col(r, 'Comissão (%)')),
      valor,
      valor_liquido: num(col(r, 'Valor Líquido (R$)')),
      ramoCadastro: RAMO_SANCOR[chave(subRamo ?? '')] ?? null,
      assinatura: r.join('\u0001'),
    });
  }
  return saida;
}
