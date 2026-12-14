/** Extrato de comissão da Ezze ("recibo-<n>.pdf", Demonstrativo de Corretagem). */
import { inflateSync } from 'node:zlib';
import { type LinhaExtrato, dia, numBr, texto } from './comum';

type Item = { x: number; y: number; s: string };

/**
 * Texto do PDF da Ezze (gerado pelo PDF4NET): fontes WinAnsi SEM ToUnicode e o texto em strings literais
 * "1 0 0 -1 x y Tm … [(texto)] TJ" — o paginasPdfFontes (só hex/ToUnicode) não lê. Devolve os pedaços de cada
 * página com a posição (y cresce para baixo).
 */
function itensPdf(conteudo: Buffer, nome: string): Item[][] {
  const t = conteudo.toString('latin1');
  if (!t.startsWith('%PDF')) throw new Error(`${nome}: não é um PDF.`);
  const streams = new Map<number, string>();
  const paginas: number[][] = [];
  for (const m of t.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)) {
    const corpo = m[2]!;
    const s = corpo.match(/stream\r?\n/);
    if (/\/Type\s*\/Page(?!s)/.test(corpo)) {
      const lista = corpo.match(/\/Contents\s*\[([^\]]*)\]/)?.[1] ?? corpo.match(/\/Contents\s+(\d+ 0 R)/)?.[1] ?? '';
      paginas.push([...lista.matchAll(/(\d+) 0 R/g)].map((r) => Number(r[1])));
    }
    if (!s || !/FlateDecode/.test(corpo.slice(0, s.index))) continue;
    const ini = m.index! + m[0].indexOf(corpo) + s.index! + s[0].length;
    try {
      streams.set(Number(m[1]), inflateSync(conteudo.subarray(ini, t.indexOf('endstream', ini))).toString('latin1'));
    } catch {
      /* imagem etc. */
    }
  }
  const literal = (s: string) =>
    s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c: string) =>
      /^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' } as Record<string, string>)[c] ?? c,
    );
  return paginas.map((ns) => {
    const itens: Item[] = [];
    for (const n of ns)
      // BT/ET só como operador (no começo da linha): "BERNADETE" tem "ET" no meio
      for (const b of (streams.get(n) ?? '').matchAll(/(?:^|\n)BT\s([\s\S]*?)\nET(?=\s)/g)) {
        const tm = b[1]!.match(/[-\d.]+\s+[-\d.]+\s+[-\d.]+\s+[-\d.]+\s+([-\d.]+)\s+([-\d.]+)\s+Tm/);
        const tj = b[1]!.match(/\[((?:\((?:\\.|[^\\)])*\)|[^\]])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*Tj/);
        if (!tm || !tj) continue;
        const s = tj[1] !== undefined ? [...tj[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map((x) => literal(x[1]!)).join('') : literal(tj[2]!);
        if (s.trim()) itens.push({ x: Number(tm[1]), y: Number(tm[2]), s: s.trim() });
      }
    return itens;
  });
}

/**
 * EZZE (usuário, 10/12/2026): o portal dá um PDF por pagamento ("recibo-<n>.pdf", Demonstrativo de Corretagem, RECIBO
 * Nº 2026/10 · Pagamento 23/02/2026). Linhas: Tipo Pagto. ("Pagto. Comissão de Corretagem", "Recuperação de
 * Adiantamento", "Adiantamento de Comissão de" …), Apólice (13 dígitos, igual ao Quiver), Endosso, Parcela, Data (da
 * parcela — a Ezze ADIANTA a comissão das parcelas futuras), Tomador/Segurado (sem CPF), Prêmios, %, Valor. Tudo
 * entra na DATA DO PAGAMENTO do recibo. Conferência: soma das linhas = TOTAL BRUTO. O lote é o nº do recibo (o
 * portal baixa o mesmo recibo duas vezes com bytes diferentes: "recibo-43 (1).pdf").
 */
export function lerEzze(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const paginas = itensPdf(conteudo, nome);
  const itens = paginas.flat();
  const recibo = itens.map((i) => i.s.match(/RECIBO N\S*:\s*(\d{4}\/\d+)/)?.[1]).find(Boolean);
  if (!recibo) throw new Error(`${nome}: não é o Demonstrativo de Corretagem da Ezze (sem "RECIBO Nº").`);
  // Data do pagamento: o primeiro dd/mm/aaaa do cabeçalho (a caixa "Pagamento"), antes das linhas.
  const rotPag = itens.find((i) => i.s === 'Pagamento');
  const pagamento = itens
    .filter((i) => /^\d{2}\/\d{2}\/\d{4}$/.test(i.s) && (!rotPag || (i.y > rotPag.y && i.y - rotPag.y < 30)))
    .map((i) => dia(i.s))[0];
  if (!pagamento) throw new Error(`${nome}: recibo ${recibo} sem data de pagamento.`);
  const rotTotal = itens.find((i) => i.s === 'TOTAL BRUTO');
  const total = rotTotal ? numBr(itens.filter((i) => Math.abs(i.y - rotTotal.y) < 3 && i.x > rotTotal.x && /\d/.test(i.s)).sort((a, b) => a.x - b.x)[0]?.s) : null;
  if (total === null) throw new Error(`${nome}: recibo ${recibo} sem TOTAL BRUTO.`);

  const lote = `Recibo ${recibo}`;
  const saida: LinhaExtrato[] = [];
  let soma = 0;
  // Uma linha por apólice (13 dígitos, x ≈ 166), PÁGINA A PÁGINA (as páginas repetem os y); os pedaços da mesma linha
  // têm o y quase igual (a data vem 1 ponto acima; o nome longo quebra em 2 linhas dentro da célula). Colunas pelo x
  // (o layout do portal é fixo): tipo · apólice · endosso · parcela · data < 380 · segurado < 590 · prêmio < 635 ·
  // % < 680 · valor.
  const linhas = paginas.flatMap((pg) =>
    pg.filter((i) => /^\d{10,}$/.test(i.s) && i.x > 150 && i.x < 240).map((a) => ({ a, r: pg.filter((i) => Math.abs(i.y - a.y) < 3) })),
  );
  for (const { a, r } of linhas) {
    const em = (de: number, ate: number) =>
      r
        .filter((i) => i.x >= de && i.x < ate)
        .sort((p, q) => p.y - q.y || p.x - q.x)
        .map((i) => i.s)
        .join(' ');
    const [endosso, parcela, data] = r
      .filter((i) => i.x > a.x + 1 && i.x < 380)
      .sort((p, q) => p.x - q.x)
      .map((i) => i.s);
    const cliente = em(380, 590);
    const premio = em(590, 635);
    const pct = em(635, 680);
    const valor = numBr(em(680, 9999));
    if (valor === null) throw new Error(`${nome}: recibo ${recibo}, linha da apólice ${a.s} sem valor (${r.map((i) => i.s).join(' | ')}).`);
    soma += valor;
    const tipo = em(0, a.x - 1);
    const p = numBr(pct);
    saida.push({
      data_recebimento: pagamento,
      cliente: texto(cliente),
      apolice: a.s,
      endosso: Number(endosso) ? String(Number(endosso)) : null,
      parcela: texto(parcela?.replace(/^0+(?=\d)/, '')),
      tipo_parcela: texto(tipo),
      tipo_documento: [lote, data ? `parcela de ${data}` : null].filter(Boolean).join(' · '),
      recibo: lote,
      premio: numBr(premio) || null,
      percentual: p || null,
      valor,
      ramoCadastro: null,
      lote,
      // com a posição da linha: duas linhas iguais no mesmo recibo não somem (e o mesmo recibo baixado duas vezes, sim)
      assinatura: [lote, saida.length, ...r.map((i) => i.s)].join('\u0001'),
    });
  }
  if (Math.abs(Math.round(soma * 100) / 100 - total) > 0.05)
    throw new Error(`${nome}: recibo ${recibo} — soma das linhas (${soma.toFixed(2)}) não bate com o TOTAL BRUTO (${total.toFixed(2)}).`);
  return saida;
}
