/**
 * BRADESCO SEGUROS (usuário, 10/12/2026): portal "Extrato massivo" — um .zip por período
 * ("…EXTRATOMASSIVO.<CNPJ>.T.<dd/mm/aaaa ini>.<fim>.XLS.N.zip") com um .xls dentro ("arquivo_massivo_sgsd.xls"),
 * UMA ABA POR FATURA (pagamento). Linha 1: grupo (AUTO, RE, VIDA, SAÚDE); linha 2: cabeçalho; depois os lançamentos.
 * Colunas da fatura repetidas em toda linha (Número da Fatura, Data da Fatura, G - TOTAL BRUTO, G1 …) e o detalhe:
 * LANÇ ("102-PARCELAS ANTECIPADAS", "100-CREDITO", "216-BONUS CESP", "404-RECUPERACAO DE PARCELAS ANTECIPADAS",
 * "400-RECUPERACAO POR CANCELAMENTO", "402-VISTORIA IMPRODUTIVA"), APÓLICE / SUBFATURA, ENDOSSO, RAMO / BENEF, NOME
 * (32 posições + "COM.PG"), PARCELA, VL_PRÊMIO, %, VALOR (sempre positivo: os 4xx são descontos → negativos).
 * Conferência: soma das linhas = soma de G + G1 das faturas DO ARQUIVO (numa fatura só não fecha: a recuperação que
 * passa do crédito fica no "saldo a recuperar" e sai nas faturas seguintes).
 * Lote = nº da fatura (o mesmo pagamento em dois arquivos não duplica).
 */
import { descompactarBytes } from '../../util/planilhas';
import { lerXls, type AbaXls } from '../../util/xls';
import { numBr, texto, dia, type LinhaExtrato } from './comum';

const valorBr = (s: string | undefined) => {
  const t = (s ?? '').replace(/R\$\s*/, '').trim();
  if (!t) return null;
  return /,/.test(t) ? numBr(t) : Number.isFinite(Number(t)) ? Number(t) : null;
};

function abasDo(conteudo: Buffer, nome: string): AbaXls[] {
  if (conteudo.readUInt32LE(0) !== 0x04034b50) return lerXls(conteudo); // .xls direto
  const xls = [...descompactarBytes(conteudo)].filter(([k]) => /\.xls$/i.test(k));
  if (!xls.length) throw new Error(`${nome}: o .zip não tem a planilha .xls do extrato massivo da Bradesco.`);
  return xls.flatMap(([, f]) => lerXls(f()));
}

export function lerBradesco(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const saida: LinhaExtrato[] = [];
  let soma = 0;
  let totalFaturas = 0;
  for (const aba of abasDo(conteudo, nome)) {
    const [grupoLinha, cab = []] = aba.linhas;
    const ix = (c: string) => cab.findIndex((h) => h.trim() === c);
    const iFat = ix('Número da Fatura') >= 0 ? ix('Número da Fatura') : (grupoLinha ?? []).findIndex((h) => h.trim() === 'Número da Fatura');
    const col = {
      data: (grupoLinha ?? []).findIndex((h) => h.trim() === 'Data da Fatura'),
      g: cab.findIndex((h) => /^G - TOTAL BRUTO/.test(h.trim())),
      g1: cab.findIndex((h) => /^G1 - TOTAL BRUTO/.test(h.trim())),
      lanc: ix('LANÇ'),
      apolice: ix('APÓLICE / SUBFATURA'),
      endosso: ix('ENDOSSO'),
      ramo: ix('RAMO / BENEF'),
      nome: ix('NOME DO PARTICIPANTE / SEGURADO'),
      parcela: ix('PARCELA / CONTRIB'),
      premio: ix('VL_PRÊMIO / VL_CONTRIB (R$)'),
      pct: cab.findIndex((h) => h.trim() === '%'),
      valor: ix('VALOR'),
      doc: ix('CPF/CNPJ CLIENTE'),
      certificado: ix('CERTIFICADO / PROPOSTA'),
    };
    if (iFat < 0 || col.lanc < 0 || col.valor < 0 || col.apolice < 0 || col.g < 0)
      throw new Error(`${nome}: aba "${aba.nome}" não é uma fatura do extrato massivo da Bradesco.`);
    const grupo = (grupoLinha?.[6] ?? '').trim();
    const det = aba.linhas.slice(2).filter((r) => (r[iFat] ?? '').trim());
    if (!det.length) continue;
    const fatura = det[0]![iFat]!.trim();
    totalFaturas += (valorBr(det[0]![col.g]) ?? 0) + (col.g1 >= 0 ? (valorBr(det[0]![col.g1]) ?? 0) : 0);
    for (const r of det) {
      const v = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
      const data = dia(v(col.data));
      const bruto = valorBr(v(col.valor));
      if (!data || bruto === null) throw new Error(`${nome}: fatura ${fatura} com linha sem data ou valor (${r.slice(48, 60).join(' | ')}).`);
      const valor = /^4\d\d-/.test(v(col.lanc)) ? -bruto : bruto;
      soma += valor;
      const nomeSeg = v(col.nome);
      saida.push({
        data_recebimento: data,
        cliente: texto(nomeSeg.length > 32 ? nomeSeg.slice(0, 32) : nomeSeg),
        cliente_documento: texto(v(col.doc).replace(/\D/g, '')),
        apolice: texto(v(col.apolice)),
        endosso: Number(v(col.endosso)) ? String(Number(v(col.endosso))) : null,
        parcela: texto(v(col.parcela)),
        ramo: texto(v(col.ramo)),
        tipo_parcela: texto(v(col.lanc).replace(/^\d+-/, '')),
        tipo_documento: [`Fatura ${fatura}`, grupo || null, v(col.certificado) ? `certificado ${v(col.certificado)}` : null]
          .filter(Boolean)
          .join(' · '),
        recibo: fatura,
        premio: valorBr(v(col.premio)) || null,
        percentual: valorBr(v(col.pct)) || null,
        valor,
        ramoCadastro: null,
        lote: fatura,
        assinatura: [fatura, ...r.map((x) => (x ?? '').trim())].join('\u0001'),
      });
    }
  }
  if (!saida.length) throw new Error(`${nome}: nenhuma fatura no extrato da Bradesco.`);
  if (Math.abs(soma - totalFaturas) > 0.05)
    throw new Error(`${nome}: a soma dos lançamentos (${soma.toFixed(2)}) não bate com o total bruto das faturas (${totalFaturas.toFixed(2)}).`);
  return saida;
}
