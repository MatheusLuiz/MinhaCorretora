/** Extrato de comissão da Chubb (.TXT de layout fixo). */
import { type LinhaExtrato, texto } from './comum';

/**
 * Extrato da CHUBB (usuário, 01/12/2026; pasta "13 - Chubb\Comissoes"): o portal gera, por extrato DIÁRIO, um .pdf, um
 * .csv e um .txt ("EXTRATO_COMISSAO_DIARIO-dd-mm"). Só o .TXT serve: o .csv junta as coberturas (ramos) da mesma apólice
 * numa linha SOMANDO os % (600% = 3 × 200) e perde a parcela. O .txt é de largura fixa:
 *  0 corretor "COMISSOES" data de geração;
 *  1 corretor, sucursal, código, nº do extrato ("037/2025"), data do pagamento (AAAAMMDD), bruto, …, IR, líquido;
 *  2 (uma por parcela e ramo) nº do extrato, segurado (40), ramo (2 dígitos: 18/51/71 empresarial, 78 RC profissional,
 *    69 viagem), apólice ("1780.068.185", o nº do Quiver com pontos), endosso/fatura, parcela, prêmio, % (3 decimais),
 *    comissão, CPF/CNPJ;
 *  9 quantidade de registros.
 * Os nº do extrato são sequenciais (037, 038, …): dá para ver se falta algum. Confere a soma das linhas com o bruto.
 */
export function lerChubb(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const txt = conteudo.toString('latin1');
  if (/^%PDF/.test(txt) || /^0;\d+;COMISSOES;/m.test(txt))
    throw new Error(`${nome}: da Chubb, envie só o arquivo .TXT do extrato (o .csv junta as coberturas e soma os %; o .pdf não é lido).`);
  const linhas = txt.split(/\r?\n/).filter((l) => l.trim());
  const cab = linhas.map((l) => l.match(/^1\d{4}\d{3}\d{6}(\d{3}\/\d{4})(\d{4})(\d{2})(\d{2})(\d{15})\d{5}\d{5}\d{15}(\d{15})(\d{15})/)).find((m) => m);
  const fim = linhas.find((l) => /^9\d{4}\d{6}\s*$/.test(l));
  if (!/^0\d{4}COMISSOES\d{8}/.test(linhas[0] ?? '') || !cab || !fim) throw new Error(`${nome}: não é o extrato de comissão (.txt) da Chubb.`);
  if (Number(fim.trim().slice(5)) !== linhas.length)
    throw new Error(`${nome}: arquivo incompleto (${linhas.length} registros, o rodapé diz ${Number(fim.trim().slice(5))}).`);
  const extrato = cab[1]!;
  const pagamento = new Date(`${cab[2]}-${cab[3]}-${cab[4]}T00:00:00Z`);
  const v = (s: string, dec = 2) => Number(s) / 10 ** dec;
  const bruto = v(cab[5]!);
  const ir = v(cab[6]!);
  const liquido = v(cab[7]!);
  const lote = `Extrato ${extrato}`;
  const saida: LinhaExtrato[] = linhas
    .filter((l) => l.startsWith('2'))
    .map((l) => {
      const m = l.match(/^2\d{4}\d{3}\d{6}(\d{3}\/\d{4})\d{3}(.{40})\d{3}(\d{2})\d{2}\d{15}(.{15})(.{20})(\d{2})(\d{15})(\d{6})(\d{15})\d(\d{15})\s*$/);
      if (!m) throw new Error(`${nome}: linha fora do formato (${l.slice(0, 80)}…).`);
      const doc = m[10]!.replace(/^0+/, '');
      return {
        data_recebimento: pagamento,
        cliente: texto(m[2]!.replace(/\s+/g, ' ')),
        cliente_documento: doc ? (doc.length <= 11 ? doc.padStart(11, '0') : doc.padStart(14, '0')) : null,
        apolice: texto(m[4]!.replace(/\./g, '')),
        endosso: texto(m[5]!.replace(/\./g, '')),
        ramo: m[3]!,
        parcela: String(Number(m[6]!)),
        tipo_parcela: 'Comissão',
        tipo_documento: `Extrato ${extrato} · IR R$ ${ir.toFixed(2)}`,
        recibo: lote,
        premio: v(m[7]!),
        percentual: v(m[8]!, 3),
        valor: v(m[9]!),
        valor_liquido: bruto ? Math.round(((v(m[9]!) * liquido) / bruto) * 100) / 100 : null,
        ramoCadastro: null,
        lote,
        assinatura: [lote, l].join('\u0001'),
      };
    });
  const soma = Math.round(saida.reduce((s, x) => s + x.valor, 0) * 100) / 100;
  if (Math.abs(soma - bruto) > 0.05)
    throw new Error(`${nome}: extrato ${extrato} — a soma das linhas (${soma.toFixed(2)}) não bate com o bruto (${bruto.toFixed(2)}).`);
  return saida;
}
