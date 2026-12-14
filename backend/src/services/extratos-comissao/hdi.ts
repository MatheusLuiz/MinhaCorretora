/** Extrato de comissão da HDI (CSV). */
import { lerCsv } from '../../util/planilhas';
import { type LinhaExtrato, dia, texto, numBr } from './comum';

/**
 * Extrato da HDI (usuário, 26/11/2026: pasta "10 - HDI\Comissoes", um CSV por mês baixado do portal,
 * "C100154245comissao_<n>.csv"): Tipo Cms. (Corretagem / Abatimento - Corretagem) ; Extrato ; Data ; Documento
 * ("01.109.431.878599.000000 - 2/12 -" = cia.sucursal.ramo.apólice.endosso - parcela) ; Cliente ; Prêmio (R$)
 * ; % ; Valor (R$) ; Mais Negócios. ATENÇÃO: "Prêmio" é o da PARCELA e "%" é quanto da parcela virou comissão
 * (a HDI ADIANTA a comissão: 100% da 1ª parcela, 80% da 2ª... até fechar a taxa — apólice 878599, R$ 4.339,64:
 * 361,65 + 289,30 = 15%). Por isso o % NÃO é a taxa de comissão: vai só no texto; a prevista da HDI é a soma
 * recebida por apólice (ver importarExtratos). Extrato "0000000000" = lançamento ainda sem extrato.
 */
export function lerHdi(conteudo: Buffer, nome: string): LinhaExtrato[] {
  return lerCsvHdi(conteudo, nome, false);
}

/**
 * Santander Auto (usuário, 10/12/2026): o portal é o MESMO da HDI (mesmo CSV "C100154245comissao_<n>.csv", com a
 * coluna a mais "Proposta VC"). Mas tem duas sucursais (04.001.904… e 04.007.904…) com numeração de extrato própria
 * — o extrato 3313 da 001 é de dez/2025 e o da 007, de mai/2026. Por isso o lote é "sucursal-extrato" (senão a
 * reimportação de um apagava as linhas do outro).
 */
export function lerSantander(conteudo: Buffer, nome: string): LinhaExtrato[] {
  return lerCsvHdi(conteudo, nome, true);
}

function lerCsvHdi(conteudo: Buffer, nome: string, loteComSucursal: boolean): LinhaExtrato[] {
  const linhas = lerCsv(conteudo);
  const cab = (linhas[0] ?? []).map((c) => c.trim());
  if (cab[0] !== 'Tipo Cms.' || !cab.includes('Documento') || !cab.includes('Valor (R$)'))
    throw new Error(`${nome}: não é o extrato de comissão da HDI (sem "Tipo Cms." / "Documento" / "Valor (R$)").`);
  const col = (r: string[], c: string) => r[cab.indexOf(c)]?.trim() ?? '';
  const saida: LinhaExtrato[] = [];
  for (const r of linhas.slice(1)) {
    if (r.every((v) => !v.trim())) continue;
    const data = dia(col(r, 'Data'));
    const valor = numBr(col(r, 'Valor (R$)'));
    if (!data || valor === null) throw new Error(`${nome}: linha sem data ou valor (${r.join(';').slice(0, 120)}).`);
    // "01.109.431.878599.000000 - 2/12" ou, apólice de número longo com fatura mensal (PEASA),
    // "065722025010909930000502.000001 - 1/1" (apólice.fatura; sem ramo)
    const longo = col(r, 'Documento').match(/^(\d{10,})\.(\d+)(?:\s*-\s*(\d+\/\d+))?/);
    const doc = longo
      ? ([longo[0], '', '', null, longo[1], longo[2], longo[3]] as (string | null | undefined)[])
      : col(r, 'Documento').match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)\.(\d+)(?:\s*-\s*(\d+\/\d+))?/);
    const cliente = col(r, 'Cliente');
    const nExtrato = col(r, 'Extrato').replace(/^0+/, '') || '0';
    const extrato = loteComSucursal && doc?.[2] ? `${doc[2]}-${nExtrato}` : nExtrato;
    const pctParcela = numBr(col(r, '%'));
    saida.push({
      data_recebimento: data,
      cliente: texto(cliente.replace(/\s+-\s+Recup\. Comissao.*$/i, '')),
      apolice: doc ? doc[4]! : null,
      endosso: doc && Number(doc[5]) ? String(Number(doc[5])) : null,
      parcela: doc?.[6] ?? null,
      ramo: doc?.[3] ?? null,
      tipo_parcela: texto(col(r, 'Tipo Cms.')),
      tipo_documento: [
        `Extrato ${extrato}`,
        pctParcela ? `${col(r, '%')}% da parcela` : null,
        col(r, 'Mais Negócios') ? 'Mais Negócios' : null,
        /Recup\. Comissao/i.test(cliente) ? cliente.replace(/^.*\s-\s(Recup\. Comissao.*)$/i, '$1') : null,
      ]
        .filter(Boolean)
        .join(' · '),
      recibo: extrato,
      premio: numBr(col(r, 'Prêmio (R$)')),
      percentual: null, // % da PARCELA, não a taxa (ver acima)
      valor,
      ramoCadastro: null,
      lote: extrato,
      assinatura: r.map((v) => v.trim()).join('\u0001'),
    });
  }
  return saida;
}
