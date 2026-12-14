/**
 * Leitura de planilha .xls (Excel 97-2003, BIFF8 dentro de um arquivo composto OLE), sem dependências — como o
 * lerXlsx de planilhas.ts. Usado pelo extrato da Bradesco (portal "Extrato massivo": .zip com um .xls, uma aba por
 * fatura). Lê todas as abas; número fica como texto ("814.46"), data fica como número serial do Excel.
 */

export type AbaXls = { nome: string; linhas: string[][] };

const FIM = 0xfffffffa; // ≥ este valor: fim de cadeia / setor livre

/** O fluxo "Workbook" do arquivo composto (CFB). */
function fluxoWorkbook(buf: Buffer): Buffer {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1)
    throw new Error('Arquivo .xls inválido (não é um documento do Excel 97-2003).');
  const tamSetor = 1 << buf.readUInt16LE(30);
  const tamMini = 1 << buf.readUInt16LE(32);
  const setor = (n: number) => buf.subarray(512 + n * tamSetor, 512 + (n + 1) * tamSetor);

  // DIFAT: 109 entradas no cabeçalho + setores encadeados (127 entradas + próximo)
  const difat: number[] = [];
  for (let i = 0; i < 109; i++) difat.push(buf.readUInt32LE(76 + i * 4));
  let d = buf.readUInt32LE(68);
  for (let k = buf.readUInt32LE(72); k > 0 && d < FIM; k--) {
    const s = setor(d);
    for (let i = 0; i < tamSetor / 4 - 1; i++) difat.push(s.readUInt32LE(i * 4));
    d = s.readUInt32LE(tamSetor - 4);
  }
  const fat: number[] = [];
  for (const n of difat.slice(0, buf.readUInt32LE(44)))
    if (n < FIM) for (let s = setor(n), i = 0; i < tamSetor / 4; i++) fat.push(s.readUInt32LE(i * 4));
  const cadeia = (ini: number, tabela: number[]) => {
    const r: number[] = [];
    for (let n = ini; n < FIM && r.length <= tabela.length; n = tabela[n] ?? FIM) r.push(n);
    return r;
  };
  const ler = (ini: number) => Buffer.concat(cadeia(ini, fat).map(setor));

  const dir = ler(buf.readUInt32LE(48));
  const entradas = [];
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const ln = dir.readUInt16LE(p + 64);
    entradas.push({
      nome: dir.toString('utf16le', p, p + Math.max(0, ln - 2)),
      tipo: dir[p + 66],
      ini: dir.readUInt32LE(p + 116),
      tam: dir.readUInt32LE(p + 120),
    });
  }
  const wb = entradas.find((e) => e.tipo === 2 && /^(Workbook|Book)$/i.test(e.nome));
  if (!wb) throw new Error('Arquivo .xls sem a planilha (fluxo "Workbook").');
  if (wb.tam >= buf.readUInt32LE(56)) return ler(wb.ini).subarray(0, wb.tam);
  // fluxo pequeno: no mini-stream (do Root Entry), pela mini-FAT
  const raiz = ler(entradas[0]!.ini);
  const minifatBuf = ler(buf.readUInt32LE(60));
  const minifat: number[] = [];
  for (let i = 0; i < minifatBuf.length / 4; i++) minifat.push(minifatBuf.readUInt32LE(i * 4));
  return Buffer.concat(cadeia(wb.ini, minifat).map((n) => raiz.subarray(n * tamMini, (n + 1) * tamMini))).subarray(0, wb.tam);
}

/** Lê os registros BIFF a partir de `pos`, juntando os CONTINUE (0x3C) ao registro anterior (com as quebras). */
function* registros(wb: Buffer, pos: number) {
  let p = pos;
  while (p + 4 <= wb.length) {
    const tipo = wb.readUInt16LE(p);
    let len = wb.readUInt16LE(p + 2);
    const partes = [wb.subarray(p + 4, p + 4 + len)];
    p += 4 + len;
    while (p + 4 <= wb.length && wb.readUInt16LE(p) === 0x3c) {
      len = wb.readUInt16LE(p + 2);
      partes.push(wb.subarray(p + 4, p + 4 + len));
      p += 4 + len;
    }
    yield { tipo, partes, dados: partes.length === 1 ? partes[0]! : Buffer.concat(partes) };
    if (tipo === 0x0a) return; // EOF
  }
}

/** Texto Unicode do BIFF8 (cch já lido) que pode atravessar CONTINUE: cada parte nova recomeça com o byte de flags. */
class Cursor {
  private i = 0;
  private p = 0;
  constructor(private partes: Buffer[]) {}
  private get atual() {
    while (this.i < this.partes.length && this.p >= this.partes[this.i]!.length) {
      this.i++;
      this.p = 0;
    }
    return this.partes[this.i];
  }
  u8() {
    const b = this.atual!;
    return b[this.p++]!;
  }
  u16() {
    return this.u8() | (this.u8() << 8);
  }
  u32() {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  pular(n: number) {
    for (; n > 0; n--) this.u8();
  }
  texto(cch: number, flags: number) {
    let s = '';
    let largo = flags & 1;
    while (s.length < cch) {
      if (this.p >= (this.partes[this.i]?.length ?? 0)) {
        this.atual; // avança para a próxima parte
        largo = this.u8() & 1; // nova parte: flags de novo
      }
      s += String.fromCharCode(largo ? this.u16() : this.u8());
    }
    return s;
  }
}

const unicode = (b: Buffer, p: number, cch: number) => {
  const flags = b[p]!;
  return flags & 1 ? b.toString('utf16le', p + 1, p + 1 + cch * 2) : b.toString('latin1', p + 1, p + 1 + cch);
};

const rk = (v: number) => {
  let n: number;
  if (v & 2) n = v >> 2;
  else {
    const t = Buffer.alloc(8);
    t.writeUInt32LE((v & 0xfffffffc) >>> 0, 4);
    n = t.readDoubleLE(0);
  }
  return v & 1 ? n / 100 : n;
};
const numTxt = (n: number) => String(Math.round(n * 1e10) / 1e10);

/** Todas as abas de um .xls. */
export function lerXls(conteudo: Buffer): AbaXls[] {
  const wb = fluxoWorkbook(conteudo);
  const abas: { nome: string; pos: number }[] = [];
  const sst: string[] = [];
  for (const r of registros(wb, 0)) {
    if (r.tipo === 0x85) abas.push({ pos: r.dados.readUInt32LE(0), nome: unicode(r.dados, 7, r.dados[6]!) });
    else if (r.tipo === 0xfc) {
      const c = new Cursor(r.partes);
      c.pular(4);
      for (let n = c.u32(); n > 0; n--) {
        const cch = c.u16();
        const flags = c.u8();
        const runs = flags & 8 ? c.u16() : 0;
        const ext = flags & 4 ? c.u32() : 0;
        sst.push(c.texto(cch, flags));
        c.pular(runs * 4 + ext);
      }
    }
  }
  return abas.map(({ nome, pos }) => {
    const linhas: string[][] = [];
    const por = (l: number, col: number, v: string) => ((linhas[l] ??= [])[col] = v);
    let formula: [number, number] | null = null;
    for (const { tipo, dados: b } of registros(wb, pos)) {
      if (tipo === 0xfd) por(b.readUInt16LE(0), b.readUInt16LE(2), sst[b.readUInt32LE(6)] ?? '');
      else if (tipo === 0x203) por(b.readUInt16LE(0), b.readUInt16LE(2), numTxt(b.readDoubleLE(6)));
      else if (tipo === 0x27e) por(b.readUInt16LE(0), b.readUInt16LE(2), numTxt(rk(b.readUInt32LE(6))));
      else if (tipo === 0xbd) {
        const l = b.readUInt16LE(0);
        const ultima = b.readUInt16LE(b.length - 2);
        for (let col = b.readUInt16LE(2), p = 4; col <= ultima; col++, p += 6) por(l, col, numTxt(rk(b.readUInt32LE(p + 2))));
      } else if (tipo === 0x204) por(b.readUInt16LE(0), b.readUInt16LE(2), unicode(b, 8, b.readUInt16LE(6)));
      else if (tipo === 0x06) {
        const l = b.readUInt16LE(0);
        const col = b.readUInt16LE(2);
        if (b.readUInt16LE(12) !== 0xffff) por(l, col, numTxt(b.readDoubleLE(6)));
        else if (b[6] === 0) formula = [l, col]; // o texto vem no registro STRING seguinte
        else if (b[6] === 1) por(l, col, b[8] ? 'TRUE' : 'FALSE');
      } else if (tipo === 0x207 && formula) {
        por(formula[0], formula[1], unicode(b, 2, b.readUInt16LE(0)));
        formula = null;
      } else if (tipo === 0x205 && b[7] === 0) por(b.readUInt16LE(0), b.readUInt16LE(2), b[6] ? 'TRUE' : 'FALSE');
    }
    return { nome, linhas: Array.from(linhas, (l) => Array.from(l ?? [], (v) => v ?? '')) };
  });
}
