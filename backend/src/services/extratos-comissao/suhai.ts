/** Extrato de comissão da Suhai ("Demonstrativo de Comissão" .xlsx). */
import { lerXlsx } from '../../util/planilhas';
import { type LinhaExtrato, dia, num, texto, iso } from './comum';

/**
 * SUHAI (usuário, 30/11/2026: pasta "12 - Suhai\comissoes"): o portal baixa um .xlsx por PAGAMENTO ("Demonstrativo de
 * Comissão", nome = número aleatório "6393164….xlsx"). Bloco 1: nm_corretor, cd_susep, dt_pagto (nº de série do Excel);
 * bloco 2: nm_cliente, cd_apolice ("1003111034404 End: 0000000" — o nº do Quiver), nr_endosso, nr_parcela, pe_comissao
 * (a taxa de verdade), nm_tp_pagamento (Pagamento/Cancelamento de Adiantamento, Pagto./Recup. Comissão de Corretagem),
 * vl_parcela, vl_pagamento (o que entrou), id_pagamento; bloco 3: vl_bruto, vl_ir, vl_iss, vl_inss, vl_tributo_social,
 * vl_liquido. vl_parcela é o PRÊMIO da parcela quando o pagamento é a comissão sobre ela (vl_pagamento ≈ vl_parcela ×
 * %); no adiantamento é a própria comissão adiantada. O demonstrativo não traz o nº do recibo: o lote é a data + o bruto.
 * O "ID0040" (.xls, lista dos recibos sem apólice) NÃO serve. Confere: a soma das linhas = vl_bruto.
 */
export function lerSuhai(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const m = lerXlsx(conteudo).map((r) => r.map((c) => (c ?? '').trim()));
  const iCab = m.findIndex((r) => r.includes('dt_pagto') && r.includes('cd_susep'));
  const iLin = m.findIndex((r) => r.includes('cd_apolice') && r.includes('vl_pagamento'));
  const iTot = m.findIndex((r) => r.includes('vl_bruto') && r.includes('vl_liquido'));
  if (iCab < 0 || iLin < 0 || iTot < 0)
    throw new Error(`${nome}: não é o "Demonstrativo de Comissão" da Suhai (o relatório ID0040 é só a lista dos recibos, sem apólices).`);
  const cabC = m[iCab]!;
  const corretor = m[iCab + 1] ?? [];
  const serial = corretor[cabC.indexOf('dt_pagto')] ?? '';
  const pagamento = /^\d+$/.test(serial) ? new Date(Date.UTC(1899, 11, 30) + Number(serial) * 864e5) : dia(serial);
  const cabT = m[iTot]!;
  const tot = m[iTot + 1] ?? [];
  const bruto = num(tot[cabT.indexOf('vl_bruto')]);
  const liquido = num(tot[cabT.indexOf('vl_liquido')]);
  if (!pagamento || bruto === null) throw new Error(`${nome}: demonstrativo sem data de pagamento ou valor bruto.`);
  const susep = corretor[cabC.indexOf('cd_susep')] ?? '';
  const lote = `${iso(pagamento)} R$ ${bruto.toFixed(2)}`;
  const cab = m[iLin]!;
  const col = (r: string[], c: string) => r[cab.indexOf(c)] ?? '';
  const saida: LinhaExtrato[] = m
    .slice(iLin + 1, iTot)
    .filter((r) => /^\d/.test(col(r, 'cd_apolice')))
    .map((r) => {
      const valor = num(col(r, 'vl_pagamento'));
      if (valor === null) throw new Error(`${nome}: valor pago inválido (${r.join(' | ').slice(0, 120)}).`);
      const pct = num(col(r, 'pe_comissao'));
      const parcela = num(col(r, 'vl_parcela'));
      // vl_parcela só é prêmio quando o pagamento é o % sobre ela (no adiantamento é a comissão)
      const ehPremio = pct && parcela && Math.abs(Math.abs(valor) - (parcela * pct) / 100) <= 0.05;
      return {
        data_recebimento: pagamento,
        cliente: texto(col(r, 'nm_cliente')),
        apolice: texto(col(r, 'cd_apolice').split(/\s/)[0]),
        endosso: col(r, 'nr_endosso') && col(r, 'nr_endosso') !== '0' ? col(r, 'nr_endosso') : null,
        parcela: texto(col(r, 'nr_parcela')),
        tipo_parcela: texto(col(r, 'nm_tp_pagamento')),
        tipo_documento: `Demonstrativo ${lote} · SUSEP ${susep} · pagamento ${col(r, 'id_pagamento')}`,
        recibo: lote,
        premio: ehPremio ? parcela : null,
        percentual: pct,
        valor,
        valor_liquido: liquido !== null && bruto ? Math.round(((valor * liquido) / bruto) * 100) / 100 : null,
        ramoCadastro: null,
        lote,
        assinatura: [lote, ...r].join('\u0001'),
      };
    });
  const soma = Math.round(saida.reduce((s, l) => s + l.valor, 0) * 100) / 100;
  if (Math.abs(soma - bruto) > 0.05)
    throw new Error(`${nome}: demonstrativo de ${lote} — a soma das linhas (${soma.toFixed(2)}) não bate com o vl_bruto (${bruto.toFixed(2)}).`);
  return saida;
}
