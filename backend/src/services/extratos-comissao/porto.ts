/** Extrato de comissão da Porto Seguro: relatório analítico (.do, HTML do portal) ou a planilha do chamado (.xlsx). */
import { chave, lerXlsx } from '../../util/planilhas';
import { type LinhaExtrato, type Leitor, dia, num, texto, numBr, semTags } from './comum';

/**
 * Extrato da PORTO (usuário, 24/11/2026: pasta "7 - Porto Seguro\comissoes\...\JM314J"): o portal baixa o
 * "Relatório Analítico Comissões" como HTML com extensão .do — um arquivo por ORDEM DE PAGAMENTO (dia × SUSEP
 * favorecida JM314J / W1542J). Cabeçalho: ordem, data de pagamento, empresa, SUSEP favorecida; depois um bloco
 * por SUSEP de produção com uma linha por parcela: Histórico (cliente), Marca (Porto / Azul / Itaú — o grupo
 * Porto vem junto), Sucursal, Ramo (código Porto: 531 Auto, 114 Residencial/Imobiliária, 1391 Vida…), Apl/Prop,
 * Fat/Eds, Parcela, Carne, Data, Prêmio líq., Taxa, Comissão, Tipo (45 fracionada, 69/70 total, 72
 * cancelamento, 46 restituição, 44 agenciamento, cartões…). Rodapé: comissão bruta, INSS, IRRF, ISS, líquido.
 * Confere: a soma das linhas tem de bater com a comissão bruta do rodapé.
 */
export function lerPorto(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const html = conteudo.toString('latin1').replace(/<!--[\s\S]*?-->/g, '');
  const campo = (rotulo: string) => {
    const m = html.match(new RegExp(`${rotulo}\\s*</td>\\s*<td[^>]*>([\\s\\S]*?)</td>`, 'i'));
    return m ? semTags(m[1]!) : '';
  };
  const ordem = campo('Ordem de Pagamento:').replace(/\D/g, '');
  const pagamento = dia(campo('Data de Pagamento:'));
  const favorecida = campo('Susep Favorecida:').split(' ')[0] ?? '';
  if (!/Analítico dos Pagamentos de Comissões|Analitico dos Pagamentos de Comissoes/i.test(html) || !ordem || !pagamento)
    throw new Error(`${nome}: não é o "Relatório Analítico Comissões" da Porto (sem ordem ou data de pagamento).`);

  // Rodapé: Comissão Bruta | INSS | IRRF | ISS | Líquido | Débito/Crédito | A pagar
  const rodape = html.match(/A pagar<\/td>\s*<\/tr>\s*<tr>((?:\s*<td[^>]*>[^<]*<\/td>){7})/i);
  const totais = rodape ? [...rodape[1]!.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((x) => numBr(x[1])) : [];
  const bruto = totais[0] ?? null;
  const liquido = totais[4] ?? null;
  if (bruto === null) throw new Error(`${nome}: rodapé com a comissão bruta não encontrado.`);

  const saida: LinhaExtrato[] = [];
  // Blocos por SUSEP de produção; dentro, linhas de 13 colunas.
  const blocos = html.split(/Susep de Produção:/i).slice(1);
  for (const bloco of blocos) {
    const susep = semTags(bloco.slice(0, bloco.indexOf('</td>'))).split(' ')[0] ?? '';
    for (const tr of bloco.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const tds = [...tr[1]!.matchAll(/<td(?:\s[^>]*)?>([\s\S]*?)<\/td>/g)].map((x) => semTags(x[1]!));
      // Extrato só com acertos (ex.: agenciamento, 16/11/2026) vem SEM a coluna Marca (12 colunas): marca vazia = Porto.
      if (tds.length === 12 && /^\d{4}-\d{2}-\d{2}$/.test(tds[7]!)) tds.splice(1, 0, '');
      if (tds.length !== 13 || !/^\d{4}-\d{2}-\d{2}$/.test(tds[8]!)) continue; // cabeçalhos e separadores
      const [historico, marca, sucursal, ramo, apolice, endosso, parcela, carne, data, premio, taxa, comissao, tipo] = tds as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
      ];
      const valor = numBr(comissao);
      if (valor === null) throw new Error(`${nome}: comissão inválida na linha de ${historico}.`);
      // Marca vazia (acertos da Porto, ex.: "ACERTO COMISSAO IMOB DE 09/2025 A 06/2026", cartão avulso) é da Porto.
      const marcaSeg = !chave(marca) || chave(marca) === 'PORTO' ? 'PORTO SEGURO' : chave(marca);
      saida.push({
        data_recebimento: pagamento,
        data_recibo: new Date(`${data}T00:00:00Z`),
        cliente: historico || null,
        apolice: apolice || null,
        endosso: endosso || null,
        parcela: parcela || null,
        ramo: ramo || null,
        produto: marca || null,
        tipo_parcela: tipo || null,
        tipo_documento: `SUSEP ${favorecida} / ${susep} · sucursal ${sucursal}${carne && carne !== '0' ? ` · carnê ${carne}` : ''}`,
        recibo: ordem,
        premio: numBr(premio),
        percentual: numBr(taxa),
        valor,
        valor_liquido: liquido !== null && bruto ? Math.round(((valor * liquido) / bruto) * 100) / 100 : null,
        ramoCadastro: null,
        seguradoraLinha: marcaSeg,
        lote: ordem,
        assinatura: [ordem, susep, ...tds].join('\u0001'),
      });
    }
  }
  const soma = Math.round(saida.reduce((s, l) => s + l.valor, 0) * 100) / 100;
  if (Math.abs(soma - bruto) > 0.05)
    throw new Error(`${nome}: a soma das linhas (${soma.toFixed(2)}) não bate com a comissão bruta do rodapé (${bruto.toFixed(2)}).`);
  return saida;
}

/**
 * PORTO — planilha do CHAMADO (usuário, 30/11/2026: "recebi os arquivos das comissões de dezembro a julho"; chamado
 * 1-131399126580, um .xltx por SUSEP favorecida, JM314J e W1542J): o portal só guarda 180 dias, então a Porto mandou
 * dez/2025–mai/2026 em planilha. Uma linha por parcela: EMPRESA (1 = Porto Seguro), FAVORECIDO, ORDEM_PAGAMENTO,
 * DATA_PAGAMENTO_CANCELADO (nº de série do Excel), SUSEP_PRODUCAO, SEGURADO, SUCURSAL, RAMO (código Porto), APOLICE,
 * DOCUMENTO (EMI, COB, CNC, RST, CMP), PROPOSTA, ENDOSSO, PARCELA, PREMIO, TAXA, COMISSAO, [DESCRICAO_TRANSACAO],
 * ISS/IRPF/INSS/COFINS/CSLL (da ORDEM, repetidos em cada linha). A ordem é o mesmo lote dos arquivos .do.
 */
export const EMPRESA_PORTO: Record<string, string> = { '1': 'PORTO SEGURO' };
export function lerPortoPlanilha(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const m = lerXlsx(conteudo);
  const cab = m[0] ?? [];
  if (!cab.includes('ORDEM_PAGAMENTO') || !cab.includes('COMISSAO') || !cab.includes('APOLICE'))
    throw new Error(`${nome}: não é a planilha de comissões da Porto (sem ORDEM_PAGAMENTO / APOLICE / COMISSAO).`);
  const col = (r: string[], c: string) => {
    const v = (r[cab.indexOf(c)] ?? '').trim();
    return v === 'null' || v === '-' ? '' : v;
  };
  const dataDe = (v: string) => (/^\d+(\.\d+)?$/.test(v) ? new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 864e5) : dia(v));
  const linhas = m.slice(1).filter((r) => col(r, 'ORDEM_PAGAMENTO'));
  // impostos da ordem (repetidos em cada linha): líquido da ordem = soma das comissões − impostos
  const ordens = new Map<string, { bruto: number; impostos: number }>();
  for (const r of linhas) {
    const o = col(r, 'ORDEM_PAGAMENTO');
    const atual = ordens.get(o) ?? {
      bruto: 0,
      impostos:
        ['ISS', 'IRPF', 'INSS', 'CSLL'].reduce((s, c) => s + (num(col(r, c)) ?? 0), 0) +
        cab.reduce((s, h, i) => s + (h === 'COFINS' ? Number(r[i]) || 0 : 0), 0),
    };
    atual.bruto += num(col(r, 'COMISSAO')) ?? 0;
    ordens.set(o, atual);
  }
  return linhas.map((r) => {
    const ordem = col(r, 'ORDEM_PAGAMENTO');
    const data = dataDe(col(r, 'DATA_PAGAMENTO_CANCELADO'));
    const valor = num(col(r, 'COMISSAO'));
    const empresa = col(r, 'EMPRESA');
    const seg = EMPRESA_PORTO[empresa];
    if (!data || valor === null) throw new Error(`${nome}: linha sem data ou comissão (ordem ${ordem}).`);
    if (!seg) throw new Error(`${nome}: EMPRESA "${empresa}" desconhecida (ordem ${ordem}) — falta dizer qual marca é (Azul, Itaú...).`);
    const o = ordens.get(ordem)!;
    return {
      data_recebimento: data,
      cliente: texto(col(r, 'SEGURADO')),
      apolice: texto(col(r, 'APOLICE')),
      endosso: texto(col(r, 'ENDOSSO')),
      parcela: texto(col(r, 'PARCELA')),
      proposta: texto(col(r, 'PROPOSTA')),
      ramo: texto(col(r, 'RAMO')),
      produto: seg === 'PORTO SEGURO' ? 'Porto' : seg,
      tipo_parcela: texto(col(r, 'DESCRICAO_TRANSACAO')) ?? texto(col(r, 'DOCUMENTO')),
      tipo_documento: `SUSEP ${col(r, 'FAVORECIDO')} / ${col(r, 'SUSEP_PRODUCAO')} · sucursal ${col(r, 'SUCURSAL')} · ${col(r, 'DOCUMENTO')}`,
      recibo: ordem,
      premio: num(col(r, 'PREMIO')),
      percentual: num(col(r, 'TAXA')),
      valor,
      valor_liquido: o.bruto ? Math.round(((valor * (o.bruto - o.impostos)) / o.bruto) * 100) / 100 : null,
      ramoCadastro: null,
      seguradoraLinha: seg,
      seguradoraPelaApolice: true,
      lote: ordem,
      assinatura: [nome, ...r].join('\u0001'),
    };
  });
}
/** Porto: arquivo .do (HTML do portal) ou a planilha do chamado (xlsx/xltx = ZIP, começa com "PK"). */
export const lerPortoQualquer: Leitor = (conteudo, nome) =>
  conteudo.subarray(0, 2).toString('latin1') === 'PK' ? lerPortoPlanilha(conteudo, nome) : lerPorto(conteudo, nome);
