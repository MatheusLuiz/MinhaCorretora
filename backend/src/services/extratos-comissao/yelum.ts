/** Extrato de comissão da Yelum ("DetalheDemonstrativo" CSV, e o demonstrativo adicional). */
import { chave, lerCsv } from '../../util/planilhas';
import { type LinhaExtrato, dia, texto, numBr } from './comum';

/**
 * Extrato da YELUM (usuário, 26/11/2026: pasta "11 - Yelum\comissoes"; "foi difícil mas acho que consegui achar"):
 * o portal baixa um CSV por DEMONSTRATIVO ("DetalheDemonstrativo_<n>.csv", UTF-8, ";"): cabeçalho com Filial,
 * Corretor, "DOC nr.;Nr. Demonstrativo;Data de Pagto", Totalizador (Total Bruto, Desc. de Adiantamento, IR, ISS,
 * INSS, Valor Liquido Pago) e as linhas: Marca (YELUM / ALIRO — a Aliro vem no demonstrativo da Yelum), Segurado,
 * Apolice (o nº do Quiver, "310020261183889"), Endosso / Fatura, Parcela ("'01/10"), Lancamento (PAGAMENTO,
 * ANTECIPACAO, RECUP/CANCELAMENTO), Premio (da parcela), % Comissao (a taxa de verdade) e Valor Comissao.
 * O nº do demonstrativo repete entre filiais: o lote é "filial nº". Confere: a soma das linhas = Total Bruto.
 * O "Demonstrativo de Comissão.xlsx" (lista dos demonstrativos, sem apólice) NÃO serve.
 */
export function lerYelum(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const m = lerCsv(conteudo, 'utf8').map((r) => r.map((c) => c.trim()));
  const achar = (rotulo: string) => m.findIndex((r) => r[0] === rotulo);
  const iDoc = achar('DOC nr.');
  const iTot = achar('Totalizador');
  if (/^Demonstrativo de Comiss[aã]o Adicional/i.test(m[0]?.[0] ?? '')) return lerYelumAdicional(m, nome, iDoc, iTot);
  const iLin = m.findIndex((r) => r[0] === 'Marca' && r.includes('Valor Comissao'));
  if (!/^Demonstrativo de Corretagem/.test(m[0]?.[0] ?? '') || iDoc < 0 || iTot < 0 || iLin < 0)
    throw new Error(`${nome}: não é o "DetalheDemonstrativo" da Yelum (o "Demonstrativo de Comissão.xlsx" é só a lista, sem apólices).`);
  const filial = m.find((r) => r[0] === 'Filial:')?.[1] ?? '';
  const [docNr, nr, dataPagto] = m[iDoc + 1] ?? [];
  const pagamento = dia(dataPagto);
  const cTot = m[iTot + 1]!;
  const vTot = m[iTot + 2]!;
  const tot = (c: string) => numBr(vTot[cTot.findIndex((x) => x.startsWith(c))]);
  const bruto = tot('Total Bruto');
  const pago = tot('Valor Liquido Pago');
  if (!pagamento || !nr || bruto === null) throw new Error(`${nome}: demonstrativo sem número, data de pagamento ou total bruto.`);
  const cab = m[iLin]!;
  const col = (r: string[], c: string) => r[cab.indexOf(c)] ?? '';
  const lote = `${filial} ${nr}`;
  const saida: LinhaExtrato[] = m
    .slice(iLin + 1)
    .filter((r) => r.length >= cab.length && col(r, 'Apolice'))
    .map((r) => {
      const valor = numBr(col(r, 'Valor Comissao'));
      if (valor === null) throw new Error(`${nome}: comissão inválida (${r.join(';').slice(0, 120)}).`);
      return {
        data_recebimento: pagamento,
        cliente: texto(col(r, 'Segurado')),
        apolice: texto(col(r, 'Apolice')),
        endosso: col(r, 'Endosso / Fatura') && col(r, 'Endosso / Fatura') !== '0' ? col(r, 'Endosso / Fatura') : null,
        parcela: texto(col(r, 'Parcela').replace(/^'/, '')),
        produto: texto(col(r, 'Marca')),
        tipo_parcela: texto(col(r, 'Lancamento')),
        tipo_documento: `Demonstrativo ${lote} · DOC ${docNr ?? ''}`.trim(),
        recibo: lote,
        premio: numBr(col(r, 'Premio')),
        percentual: numBr(col(r, '% Comissao')),
        valor,
        valor_liquido: pago !== null && bruto ? Math.round(((valor * pago) / bruto) * 100) / 100 : null,
        ramoCadastro: null,
        seguradoraLinha: chave(col(r, 'Marca')) || undefined,
        lote,
        assinatura: [lote, ...r].join('\u0001'),
      };
    });
  const soma = Math.round(saida.reduce((s, l) => s + l.valor, 0) * 100) / 100;
  if (Math.abs(soma - bruto) > 0.05)
    throw new Error(`${nome}: demonstrativo ${lote} — a soma das linhas (${soma.toFixed(2)}) não bate com o Total Bruto (${bruto.toFixed(2)}).`);
  return saida;
}

/**
 * YELUM — "Demonstrativo de Comissao Adicional" (usuário, 30/11/2026, pasta de jan/2026): mesmo cabeçalho do
 * DetalheDemonstrativo (Filial, DOC nr., Nr. Demonstrativo = 0, Data de Pagto, Totalizador), mas as linhas são
 * "Tipo de Pagamento;Descricao;Total em Reais" (ex.: ADICIONAL DO ACORDO 289537 - PRODUTO:11043 YELUM AFFINITY
 * RESIDENCIA), SEM apólice. Não aparece na lista "Demonstrativo de Comissão.xlsx". É dinheiro recebido: entra sem
 * apólice. O lote é "filial adicional DOC" (o nº do demonstrativo vem 0).
 */
export function lerYelumAdicional(m: string[][], nome: string, iDoc: number, iTot: number): LinhaExtrato[] {
  const iLin = m.findIndex((r) => r[0] === 'Tipo de Pagamento' && r.includes('Total em Reais'));
  if (iDoc < 0 || iTot < 0 || iLin < 0) throw new Error(`${nome}: demonstrativo adicional da Yelum fora do formato esperado.`);
  const filial = m.find((r) => r[0] === 'Filial:')?.[1] ?? '';
  const [docNr, , dataPagto] = m[iDoc + 1] ?? [];
  const pagamento = dia(dataPagto);
  const cTot = m[iTot + 1]!;
  const vTot = m[iTot + 2]!;
  const tot = (c: string) => numBr(vTot[cTot.findIndex((x) => x.startsWith(c))]);
  const bruto = tot('Total Bruto');
  const pago = tot('Valor Liquido Pago');
  if (!pagamento || !docNr || bruto === null) throw new Error(`${nome}: demonstrativo adicional sem DOC, data de pagamento ou total bruto.`);
  const lote = `${filial} adicional ${docNr}`;
  const cab = m[iLin]!;
  const col = (r: string[], c: string) => r[cab.indexOf(c)] ?? '';
  const saida: LinhaExtrato[] = m
    .slice(iLin + 1)
    .filter((r) => col(r, 'Tipo de Pagamento') && col(r, 'Total em Reais'))
    .map((r) => {
      const valor = numBr(col(r, 'Total em Reais'));
      if (valor === null) throw new Error(`${nome}: valor inválido (${r.join(';').slice(0, 120)}).`);
      return {
        data_recebimento: pagamento,
        apolice: null,
        produto: texto(col(r, 'Descricao').replace(/\s+/g, ' ')),
        tipo_parcela: texto(col(r, 'Tipo de Pagamento')),
        tipo_documento: `Demonstrativo adicional · ${filial} · DOC ${docNr}`,
        recibo: lote,
        valor,
        valor_liquido: pago !== null && bruto ? Math.round(((valor * pago) / bruto) * 100) / 100 : null,
        ramoCadastro: null,
        lote,
        assinatura: [lote, ...r].join('\u0001'),
      };
    });
  const soma = Math.round(saida.reduce((s, l) => s + l.valor, 0) * 100) / 100;
  if (Math.abs(soma - bruto) > 0.05)
    throw new Error(`${nome}: demonstrativo adicional ${lote} — a soma das linhas (${soma.toFixed(2)}) não bate com o Total Bruto (${bruto.toFixed(2)}).`);
  return saida;
}
