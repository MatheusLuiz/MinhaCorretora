/** Tipos e auxiliares comuns aos leitores de extrato (datas, números, HTML, texto do PDF). */
import { inflateSync } from 'node:zlib';
import type { Prisma } from '../../generated/prisma/client';
import { chave } from '../../util/planilhas';

export type LinhaExtrato = Omit<Prisma.comissao_recebidaCreateManyInput, 'origem' | 'arquivo_id' | 'seguradora' | 'ramo_id'> & {
  data_recebimento: Date;
  valor: number;
  /** nome do ramo do cadastro (app.ramo.nome); null = pelo nº da apólice / código do ramo depois de gravar */
  ramoCadastro: string | null;
  /** chave para descartar a mesma linha vinda em dois arquivos */
  assinatura: string;
  /** texto da seguradora da linha (grupo Porto: PORTO SEGURO / AZUL / ITAU); senão, a do arquivo */
  seguradoraLinha?: string;
  /**
   * Lote de pagamento (Porto: nº da ordem de pagamento, gravado em `recibo`). Com lote, reimportar substitui
   * só as linhas daquele lote; sem lote, as do período (datas de pagamento) do arquivo.
   */
  lote?: string;
  /**
   * A marca vem pela APÓLICE do sistema (Porto, planilha do chamado: tudo vem como EMPRESA 1, mas tem Azul, Itaú,
   * Mitsui e Porto Vida — usuário, 30/11/2026: "não trazem de forma genérica como porto seguro?"). Depois de gravar,
   * a linha casada com uma apólice passa a ter a seguradora dela; sem apólice, fica a de `seguradoraLinha`.
   */
  seguradoraPelaApolice?: boolean;
};

export type Leitor = (conteudo: Buffer, nome: string) => LinhaExtrato[];

export const dia = (s: string | undefined) => {
  const m = (s ?? '').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00Z`) : null;
};
/** Número do xlsx (ponto decimal, "138.77"). */
export const num = (s: string | undefined) => {
  const t = (s ?? '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
export const texto = (s: string | undefined) => (s && s.trim() ? s.trim() : null);

/** "1.234,56" / "-43,32" → número */
export const numBr = (s: string | undefined) => {
  const t = (s ?? '').replace(/&nbsp;/g, '').trim();
  if (!t) return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
export const semTags = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Linhas de texto das páginas de um PDF SIMPLES (sem compressão, fontes padrão WinAnsi — o que o jsPDF gera):
 * cada página vira uma lista de linhas (y de cima para baixo), cada linha com os pedaços na ordem de x.
 * Sem biblioteca de PDF no projeto; PDF comprimido ou escaneado não é lido (dá erro claro).
 */
export function paginasPdf(conteudo: Buffer, nome: string): { y: number; itens: { x: number; s: string }[] }[][] {
  const t = conteudo.toString('latin1');
  if (!t.startsWith('%PDF')) throw new Error(`${nome}: não é um PDF.`);
  const paginas: { y: number; itens: { x: number; s: string }[] }[][] = [];
  for (const m of t.matchAll(/(?<!end)stream\r?\n/g)) {
    const ini = m.index! + m[0].length;
    const corpo = t.slice(ini, t.indexOf('endstream', ini));
    if (!/\) Tj/.test(corpo)) continue;
    const porY = new Map<number, { x: number; s: string }[]>();
    for (const b of corpo.matchAll(/(-?[\d.]+) (-?[\d.]+) Td\s*\(((?:\\.|[^\\)])*)\) Tj/g)) {
      const y = Math.round(Number(b[2]));
      const s = b[3]!.replace(/\\([()\\])/g, '$1').trim();
      if (s) (porY.get(y) ?? porY.set(y, []).get(y)!).push({ x: Number(b[1]), s });
    }
    paginas.push([...porY].sort((a, b) => b[0] - a[0]).map(([y, itens]) => ({ y, itens: itens.sort((a, b) => a.x - b.x) })));
  }
  if (!paginas.length) throw new Error(`${nome}: PDF sem texto legível (comprimido ou escaneado).`);
  return paginas;
}

/**
 * Linhas de texto das páginas de um PDF COMPRIMIDO com fontes embutidas (texto em hex + tabela ToUnicode de cada fonte —
 * o que os portais geram a partir do HTML, ex.: "Minhas comissões" da AXA). Cada página vira uma lista de linhas na
 * ordem do y do conteúdo (como o PDF desenha), cada linha com os pedaços na ordem de x. Não lê PDF escaneado.
 */
export function paginasPdfFontes(conteudo: Buffer, nome: string): { y: number; itens: { x: number; s: string }[] }[][] {
  const t = conteudo.toString('latin1');
  if (!t.startsWith('%PDF')) throw new Error(`${nome}: não é um PDF.`);
  const objs = new Map<number, { dic: string; dados: string }>();
  for (const m of t.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)) {
    const corpo = m[2]!;
    const s = corpo.match(/stream\r?\n/);
    if (!s) {
      objs.set(Number(m[1]), { dic: corpo, dados: '' });
      continue;
    }
    const dic = corpo.slice(0, s.index);
    const ini = m.index! + m[0].length - corpo.length - 'endobj'.length + s.index! + s[0].length;
    const bruto = conteudo.subarray(ini, t.indexOf('endstream', ini));
    let dados = '';
    try {
      dados = (/FlateDecode/.test(dic) ? inflateSync(bruto) : bruto).toString('latin1');
    } catch {
      /* stream que não é zlib (imagem etc.) */
    }
    objs.set(Number(m[1]), { dic, dados });
  }
  const ref = (s: string, k: string) => Number((s.match(new RegExp(`/${k}\\s+(\\d+) 0 R`)) ?? [])[1]);
  /** código → texto, pela ToUnicode (bfchar e bfrange) */
  const tabela = (n: number) => {
    const c = objs.get(n)?.dados ?? '';
    const mapa = new Map<number, string>();
    const u = (h: string) => String.fromCodePoint(...(h.match(/.{4}/g) ?? []).map((x) => parseInt(x, 16)));
    for (const b of c.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
      for (const x of b[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) mapa.set(parseInt(x[1]!, 16), u(x[2]!));
    for (const b of c.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
      for (const x of b[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
        const de = parseInt(x[1]!, 16);
        const base = parseInt(x[3]!, 16);
        for (let i = de; i <= parseInt(x[2]!, 16); i++) mapa.set(i, String.fromCodePoint(base + i - de));
      }
    return mapa;
  };
  type Fonte = { mapa: Map<number, string>; bytes: number };
  const fontes = new Map<number, Fonte>();
  const paginas: { y: number; itens: { x: number; s: string }[] }[][] = [];
  for (const [, pg] of objs) {
    if (!/\/Type\s*\/Page(?!s)/.test(pg.dic)) continue;
    const res = ref(pg.dic, 'Resources') ? objs.get(ref(pg.dic, 'Resources'))!.dic : pg.dic;
    const blocoFontes = res.match(/\/Font\s*<<([\s\S]*?)>>/)?.[1] ?? objs.get(ref(res, 'Font'))?.dic ?? '';
    const daPagina = new Map<string, Fonte>();
    for (const f of blocoFontes.matchAll(/\/([\w.+-]+)\s+(\d+) 0 R/g)) {
      const n = Number(f[2]);
      if (!fontes.has(n)) {
        const dic = objs.get(n)?.dic ?? '';
        fontes.set(n, { mapa: tabela(ref(dic, 'ToUnicode')), bytes: /\/Type0/.test(dic) ? 2 : 1 });
      }
      daPagina.set(f[1]!, fontes.get(n)!);
    }
    const lista = pg.dic.match(/\/Contents\s*\[([^\]]*)\]/)?.[1]?.match(/\d+(?= 0 R)/g) ?? [String(ref(pg.dic, 'Contents'))];
    const cont = lista.map((n) => objs.get(Number(n))?.dados ?? '').join('\n');
    let fonte: Fonte = { mapa: new Map(), bytes: 1 };
    let x = 0;
    let y = 0;
    const porY = new Map<number, { x: number; s: string }[]>();
    const dec = (h: string) => {
      let s = '';
      for (let i = 0; i < h.length; i += fonte.bytes * 2) s += fonte.mapa.get(parseInt(h.slice(i, i + fonte.bytes * 2), 16)) ?? '';
      return s;
    };
    const por = (s: string) => {
      const k = Math.round(y);
      if (s.trim()) (porY.get(k) ?? porY.set(k, []).get(k)!).push({ x, s: s.trim() });
    };
    for (const op of cont.matchAll(
      /\/([\w.+-]+)\s+[\d.]+\s+Tf|(?:[-\d.]+\s+){4}([-\d.]+)\s+([-\d.]+)\s+Tm|([-\d.]+)\s+([-\d.]+)\s+T[dD]|<([0-9a-fA-F]*)>\s*Tj|\[([^\]]*)\]\s*TJ/g,
    )) {
      if (op[1]) fonte = daPagina.get(op[1]) ?? { mapa: new Map(), bytes: 1 };
      else if (op[2]) [x, y] = [Number(op[2]), Number(op[3])];
      else if (op[4]) [x, y] = [x + Number(op[4]), y + Number(op[5])];
      else if (op[6] !== undefined) por(dec(op[6]));
      else if (op[7]) por([...op[7].matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => dec(h[1]!)).join(''));
    }
    paginas.push([...porY].sort((a, b) => a[0] - b[0]).map(([y, itens]) => ({ y, itens: itens.sort((a, b) => a.x - b.x) })));
  }
  if (!paginas.some((p) => p.length)) throw new Error(`${nome}: PDF sem texto legível (escaneado?).`);
  return paginas;
}

/** "R$ 1.234,56" / "-R$ 46,96" / "20,00%" → número */
export const numPdf = (s: string | undefined) => {
  const t = (s ?? '').replace(/R\$|%|\s/g, '');
  return t ? numBr(t) : null;
};

/** Data → "AAAA-MM-DD". */
export const iso = (d: Date) => d.toISOString().slice(0, 10);
