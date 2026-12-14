/** Extrato de comissão da Allianz ("comissoes-pagas.pdf", dados <Produccion> embutidos). */
import { inflateSync } from 'node:zlib';
import { type LinhaExtrato, dia, num, texto } from './comum';

/**
 * Extrato da ALLIANZ (usuário, 26/11/2026: pasta "9 - Allianz\comissoes", "comissoes-pagas.pdf" do portal). O PDF
 * traz os DADOS EM XML (stream comprimido com <Produccion>): <Texto> com período e totais (TXT004 bruto, TXT009
 * líquido); <Listado3> em sequência — TL20=1 abre um DIA DE PAGAMENTO (TL1 data, TL3 bruto, TL4 IR, TL6 ISS, TL9
 * líquido) e as TL20=3 seguintes são as parcelas pagas nele: TL1 data do movimento, TL3 APÓLICE SUSEP (o nº que
 * o Quiver usa, "5177202561311041793"), TL4 apólice interna, TL5 endosso, TL6 recibo, TL7 parcela, TL9 segurado,
 * TL10 ramo ("1211 - Automóvel"), TL11 prêmio líquido da parcela, TL12 "22%  165.2" (taxa de verdade e comissão),
 * TL13 antecipada S/N. O "comissoes-pagas.xlsx" tem o mesmo detalhe mas SEM o dia de pagamento de cada parcela.
 * Em alguns dias o bruto é maior que a soma das parcelas (30/07/2026: R$ 9.545 sem detalhe): entra uma linha
 * "Valor pago sem detalhamento" com a diferença, para o total bater com o extrato.
 */
export function lerAllianz(conteudo: Buffer, nome: string): LinhaExtrato[] {
  if (!conteudo.subarray(0, 4).toString('latin1').startsWith('%PDF'))
    throw new Error(`${nome}: envie o "comissoes-pagas.pdf" da Allianz (o .xlsx não tem a data de pagamento de cada parcela).`);
  const t = conteudo.toString('latin1');
  let xml = '';
  for (const m of t.matchAll(/(?<!end)stream\r?\n/g)) {
    const ini = m.index! + m[0].length;
    try {
      const s = inflateSync(conteudo.subarray(ini, t.indexOf('endstream', ini))).toString('utf8');
      if (s.includes('<Produccion>')) {
        xml = s;
        break;
      }
    } catch {
      /* stream que não é zlib */
    }
  }
  if (!xml) throw new Error(`${nome}: não é o "comissoes-pagas.pdf" da Allianz (sem os dados <Produccion>).`);
  const ent = (s: string) =>
    s
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      .replace(/&amp;/g, '&')
      .trim();
  const blocos = [...xml.matchAll(/<Listado3>([\s\S]*?)<\/Listado3>/g)].map(
    (m) => Object.fromEntries([...m[1]!.matchAll(/<(TL\d+)>([^<]*)<\/\1>/g)].map((x) => [x[1]!, ent(x[2]!)])) as Record<string, string>,
  );
  const brutoTotal = num(xml.match(/<TXT004>([^<]*)<\/TXT004>/)?.[1]);
  const saida: LinhaExtrato[] = [];
  let pag: { data: Date; texto: string; bruto: number; liquido: number; linhas: LinhaExtrato[] } | null = null;
  const fechar = () => {
    if (!pag) return;
    const soma = Math.round(pag.linhas.reduce((s, l) => s + l.valor, 0) * 100) / 100;
    const falta = Math.round((pag.bruto - soma) * 100) / 100;
    if (falta < -0.05) throw new Error(`${nome}: no pagamento de ${pag.texto} as parcelas (${soma.toFixed(2)}) passam do bruto (${pag.bruto.toFixed(2)}).`);
    if (falta > 0.05)
      pag.linhas.push({
        data_recebimento: pag.data,
        cliente: 'Valor pago sem detalhamento no extrato',
        tipo_parcela: 'Sem detalhamento',
        tipo_documento: `Pagamento de ${pag.texto}: bruto ${pag.bruto.toFixed(2)}, parcelas ${soma.toFixed(2)}`,
        valor: falta,
        ramoCadastro: null,
        assinatura: `sem-detalhe\u0001${pag.texto}\u0001${pag.bruto}`,
      });
    for (const l of pag.linhas) l.valor_liquido = pag.bruto ? Math.round(((l.valor * pag.liquido) / pag.bruto) * 100) / 100 : null;
    saida.push(...pag.linhas);
  };
  for (const b of blocos) {
    if (b.TL20 === '1') {
      fechar();
      const data = dia(b.TL1);
      const bruto = num(b.TL3);
      if (!data || bruto === null) throw new Error(`${nome}: dia de pagamento inválido (${JSON.stringify(b).slice(0, 120)}).`);
      pag = { data, texto: b.TL1!, bruto, liquido: num(b.TL9) ?? bruto, linhas: [] };
    } else if (b.TL20 === '3') {
      if (!pag) throw new Error(`${nome}: parcela antes do primeiro dia de pagamento.`);
      const [pct, com] = (b.TL12 ?? '').split(/\s+/);
      const valor = num(com);
      if (valor === null) throw new Error(`${nome}: comissão inválida (${b.TL9} — "${b.TL12}").`);
      pag.linhas.push({
        data_recebimento: pag.data,
        data_recibo: dia(b.TL1),
        cliente: texto(b.TL9),
        apolice: texto(b.TL3) ?? texto(b.TL4),
        endosso: texto(b.TL5),
        proposta: texto(b.TL4),
        parcela: texto(b.TL7),
        ramo: texto(b.TL10)?.split(' - ')[0] ?? null,
        produto: texto(b.TL10),
        tipo_parcela: b.TL13 === 'S' ? 'Comissão antecipada' : 'Comissão',
        tipo_documento: `Recibo ${b.TL6 ?? ''}`.trim(),
        recibo: texto(b.TL6),
        premio: num(b.TL11),
        percentual: num((pct ?? '').replace('%', '')),
        valor,
        ramoCadastro: null,
        assinatura: [pag.texto, ...Object.values(b)].join('\u0001'),
      });
    }
  }
  fechar();
  const total = Math.round(saida.reduce((s, l) => s + l.valor, 0) * 100) / 100;
  if (brutoTotal !== null && Math.abs(total - brutoTotal) > 0.05)
    throw new Error(`${nome}: total lido (${total.toFixed(2)}) não bate com o bruto do extrato (${brutoTotal.toFixed(2)}).`);
  return saida;
}
