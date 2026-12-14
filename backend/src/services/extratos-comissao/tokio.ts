/** Extrato de comissão da Tokio Marine (PDF "Extrato do Corretor"). */
import { type LinhaExtrato, dia, texto, paginasPdf, numPdf } from './comum';

/**
 * Extrato da TOKIO MARINE (usuário, 26/11/2026: pasta "8 - Tokio Marine\Comissoes", "Extrato do Corretor.pdf"):
 * o portal gera um PDF com TODOS os extratos do período. Cada extrato começa numa página com "Extrato nº N",
 * "Data de Crédito", "Total da Comissão Bruta" e "Total Comissão Líquida"; as páginas seguintes continuam a
 * tabela: Segurado | Negócio | Ramo | Apolice / Bilhete | Endosso | Tipo (COMISSAO, COMISSAO ANTECIPADA,
 * AGENCIAMENTO, GANHO EXTRA) | Parc | Prêmio(R$) | Comissão (%) | Comissão (R$). Nome e ramo longos quebram
 * numa linha de baixo (só aquele pedaço). Confere: a soma de cada extrato bate com a comissão bruta dele.
 * O "Extrato Comissão.xlsx" (resumo por dia, sem apólice) NÃO serve.
 */
export function lerTokio(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const paginas = paginasPdf(conteudo, nome);
  // As colunas MUDAM de posição de uma página para outra (apólice de Garantia com 23 dígitos empurra tudo):
  // cada pedaço vai para a coluna do cabeçalho DAQUELA página com o centro mais perto (centro ≈ x + 2,2 × letras).
  const COL = [['segurado'], ['negocio'], ['ramo'], ['apolice'], ['endosso'], ['tipo'], ['parcela'], ['premio'], ['percentual'], ['comissao']] as const;
  const centro = (i: { x: number; s: string }) => i.x + 2.2 * i.s.length;
  let centros: number[] = [];
  const coluna = (i: { x: number; s: string }) => {
    const c = centro(i);
    let melhor = 0;
    centros.forEach((v, k) => {
      if (Math.abs(v - c) < Math.abs(centros[melhor]! - c)) melhor = k;
    });
    return COL[melhor]![0];
  };
  type Ext = { numero: string; credito: Date; bruto: number; liquido: number | null; linhas: Record<string, string>[] };
  const extratos: Ext[] = [];
  let atual: Ext | null = null;
  let ultima: Record<string, string> | null = null;
  for (const pag of paginas) {
    const texto = pag.map((l) => l.itens.map((i) => i.s).join(' '));
    const numero = texto.join('\n').match(/Extrato nº\s*(\d+)/)?.[1];
    if (numero) {
      const valorDe = (rotulo: RegExp) => {
        const l = pag.find((ln) => rotulo.test(ln.itens.map((i) => i.s).join(' ')));
        return l ? l.itens.at(-1)!.s : undefined;
      };
      const credito = dia(pag.find((ln) => /^Data de Crédito/.test(ln.itens[0]?.s ?? ''))?.itens[1]?.s);
      const bruto = numPdf(valorDe(/Total da Comissão Bruta/));
      if (!credito || bruto === null) throw new Error(`${nome}: extrato nº ${numero} sem data de crédito ou comissão bruta.`);
      atual = { numero, credito, bruto, liquido: numPdf(valorDe(/Total Comissão Líquida/)), linhas: [] };
      extratos.push(atual);
      ultima = null;
    }
    if (!atual) throw new Error(`${nome}: não é o "Extrato do Corretor" da Tokio Marine (sem "Extrato nº").`);
    let naTabela = false;
    for (const ln of pag) {
      const bruto = ln.itens.map((i) => i.s).join(' ');
      if (ln.itens[0]?.s === 'Segurado' && ln.itens.some((i) => i.s === 'Tipo')) {
        if (ln.itens.length !== COL.length) throw new Error(`${nome}: cabeçalho da tabela diferente do esperado: ${bruto}`);
        centros = ln.itens.map(centro);
        naTabela = true;
        continue;
      }
      // fim do cabeçalho em duas linhas ("Comissão" / "(%)  (R$)") e rodapé da página
      if (!naTabela || /^(\(%\)|\(R\$\)|\s)+$/.test(bruto) || /^Página \d+ de \d+$/.test(bruto)) continue;
      const cols: Record<string, string> = {};
      for (const i of ln.itens) {
        const c = coluna(i);
        cols[c] = cols[c] ? `${cols[c]} ${i.s}` : i.s;
      }
      // linha de verdade: tem o valor da comissão (bônus "Ganhe mais 11/2025" vem sem % e sem apólice: "-")
      if (cols.comissao && /R\$/.test(cols.comissao)) {
        for (const k of Object.keys(cols)) if (/^-(\/-)?$/.test(cols[k]!)) delete cols[k];
        ultima = cols;
        atual.linhas.push(cols);
      } else if (ultima && Object.keys(cols).every((c) => ['segurado', 'ramo', 'tipo', 'negocio', 'apolice'].includes(c))) {
        // continuação (texto que quebrou) do nome / ramo / tipo da linha de cima
        for (const [k, v] of Object.entries(cols)) ultima[k] = `${ultima[k] ?? ''} ${v}`.trim();
      } else throw new Error(`${nome}: linha não reconhecida no extrato nº ${atual.numero}: ${Object.values(cols).join(' | ')}`);
    }
  }
  const saida: LinhaExtrato[] = [];
  for (const e of extratos) {
    const soma = Math.round(e.linhas.reduce((s, c) => s + (numPdf(c.comissao) ?? 0), 0) * 100) / 100;
    if (Math.abs(soma - e.bruto) > 0.05)
      throw new Error(`${nome}: extrato nº ${e.numero} — a soma das linhas (${soma.toFixed(2)}) não bate com a comissão bruta (${e.bruto.toFixed(2)}).`);
    for (const c of e.linhas) {
      const valor = numPdf(c.comissao);
      if (valor === null) throw new Error(`${nome}: comissão inválida no extrato nº ${e.numero} (${c.segurado}).`);
      saida.push({
        data_recebimento: e.credito,
        cliente: texto(c.segurado),
        apolice: texto(c.apolice),
        endosso: texto(c.endosso),
        parcela: texto(c.parcela),
        ramo: texto(c.ramo),
        produto: texto(c.ramo),
        proposta: texto(c.negocio),
        tipo_parcela: texto(c.tipo),
        tipo_documento: `Extrato nº ${e.numero}`,
        recibo: e.numero,
        premio: numPdf(c.premio),
        percentual: numPdf(c.percentual),
        valor,
        valor_liquido: e.liquido !== null && e.bruto ? Math.round(((valor * e.liquido) / e.bruto) * 100) / 100 : null,
        ramoCadastro: null,
        lote: e.numero,
        assinatura: [e.numero, ...COL.map(([k]) => c[k] ?? '')].join('\u0001'),
      });
    }
  }
  return saida;
}
