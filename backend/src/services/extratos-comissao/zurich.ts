/** Extrato de comissão da Zurich (.txt de layout fixo, um por pagamento). */
import { type LinhaExtrato, texto } from './comum';

/**
 * Extrato da ZURICH (usuário, 03/12/2026; pasta "15 - Zurich\Comissoes\2026\<mês>"): a tela do portal mostra só o
 * resumo (nº do extrato, bruto, descontos, líquido); o DETALHE sai em .txt de largura fixa ("_00000.txt"), um por
 * pagamento, UTF-8, com a nota "Dados sujeitos a confirmação bancária" no fim:
 *  1 corretora (40), código (4), "ZURICH BRASIL" (20), 00000, data do pagamento (AAAAMMDD);
 *  2 (uma por cobertura e parcela) 10 zeros, RAMO/produto (4: 4120/4131/4142/4153 = coberturas do Auto, 0618/0071
 *    frota/RD, 4193 vida), APÓLICE (7: o Quiver grava sem os zeros à esquerda, "154889", ou com o ramo na frente,
 *    "06109186447"), ENDOSSO (7; na vida, o certificado), PARCELA (2), segurado (até a posição 103), base (24, 2 casas),
 *    % (16, 2 casas), COMISSÃO (16, 2 casas). A "base" NÃO é o prêmio (muitas vezes repete a comissão): não é gravada.
 *    Apólice "9999999" (ramo 0031, sem segurado) = ajuste/crédito avulso da Zurich, fica sem apólice.
 *  9 o mesmo cabeçalho + quantidade de linhas (8), bruto (16), IR (16), ISS (16), líquido (16).
 * Não há nº do extrato no .txt: o lote é a data + o bruto. Confere a quantidade e a soma com o rodapé.
 */
export function lerZurich(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const txt = conteudo.toString('utf8');
  if (/^%PDF/.test(txt) || /^PK/.test(txt))
    throw new Error(`${nome}: da Zurich, envie o .txt do detalhamento do extrato (o resumo da tela não traz as apólices).`);
  const linhas = txt.split(/\r?\n/).filter((l) => /^[129]/.test(l));
  const cab = (linhas[0] ?? '').match(/^1\d{5}.{40}\d{4}ZURICH.{14}\d{5}\s{6}(\d{4})(\d{2})(\d{2})\s*$/);
  const fim = linhas.at(-1)?.match(/^9\d{5}.{40}\d{4}ZURICH.{14}\d{5}\s{6}\d{8}(\d{8})(\d{16})(\d{16})(\d{16})(\d{16})\s*$/);
  if (!cab || !fim) throw new Error(`${nome}: não é o .txt do extrato de comissão da Zurich.`);
  const v = (s: string) => Number(s) / 100;
  const pagamento = new Date(`${cab[1]}-${cab[2]}-${cab[3]}T00:00:00Z`);
  const dataBr = `${cab[3]}/${cab[2]}/${cab[1]}`;
  const [bruto, ir, iss, liquido] = [fim[2]!, fim[3]!, fim[4]!, fim[5]!].map(v) as [number, number, number, number];
  if (Math.abs(bruto - ir - iss - liquido) > 0.02)
    throw new Error(`${nome}: bruto ${bruto.toFixed(2)} − IR ${ir.toFixed(2)} − ISS ${iss.toFixed(2)} não dá o líquido ${liquido.toFixed(2)}.`);
  const lote = `Extrato de ${dataBr} (R$ ${bruto.toFixed(2).replace('.', ',')})`;
  const detalhe = linhas.filter((l) => l.startsWith('2'));
  if (detalhe.length !== Number(fim[1])) throw new Error(`${nome}: ${detalhe.length} linhas, o rodapé diz ${Number(fim[1])}.`);
  const saida: LinhaExtrato[] = detalhe.map((l) => {
    const d = l.match(/^2\d{10}(\d{4})(\d{7})(\d{7})(\d{2})\d*/);
    const valores = l.match(/(\d{24})(\d{16})(\d{16})\s*$/);
    if (!d || !valores) throw new Error(`${nome}: linha fora do formato (${l.slice(0, 60).trimEnd()}…).`);
    const ajuste = d[2] === '9999999';
    const comissao = v(valores[3]!);
    return {
      data_recebimento: pagamento,
      cliente: ajuste ? null : texto(l.slice(d[0].length, l.length - valores[0].length).replace(/\s+/g, ' ')),
      apolice: ajuste ? null : d[2]!,
      endosso: ajuste ? null : String(Number(d[3]!)),
      // só no layout comum (33 posições antes do segurado); na vida vêm mais dígitos e a parcela não é clara
      parcela: !ajuste && d[0].length === 33 ? String(Number(d[4]!)) : null,
      ramo: d[1]!,
      tipo_parcela: ajuste ? 'Ajuste' : 'Comissão',
      tipo_documento: `Extrato de ${dataBr} · IR R$ ${ir.toFixed(2)} · ISS R$ ${iss.toFixed(2)}`,
      recibo: lote,
      percentual: ajuste ? null : v(valores[2]!),
      valor: comissao,
      valor_liquido: bruto ? Math.round(((comissao * liquido) / bruto) * 100) / 100 : null,
      ramoCadastro: null,
      lote,
      assinatura: [lote, l.trimEnd()].join('\u0001'),
    };
  });
  const soma = Math.round(saida.reduce((s, x) => s + x.valor, 0) * 100) / 100;
  if (Math.abs(soma - bruto) > 0.05) throw new Error(`${nome}: a soma das linhas (${soma.toFixed(2)}) não bate com o bruto do extrato (${bruto.toFixed(2)}).`);
  return saida;
}
