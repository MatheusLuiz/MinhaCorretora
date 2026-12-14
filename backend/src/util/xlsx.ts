import { crc32, deflateRawSync } from 'node:zlib';

/**
 * Gera uma planilha .xlsx simples (uma aba, cabeçalho em negrito, filtro
 * automático e primeira linha congelada) sem dependência externa: o .xlsx é
 * um ZIP de arquivos XML. Células: texto, número ou data (Date → dd/mm/aaaa).
 */

/** Formato de número da célula (estilos 3–5 de ESTILOS). */
export type Formato = 'moeda' | 'inteiro' | 'pct';
/** Número com formato próprio (ex.: no Resumo, cada linha é de um tipo). */
export interface NumeroFormatado {
  valor: number;
  formato: Formato;
}
export type Celula = string | number | Date | NumeroFormatado | null | undefined;
export interface Coluna {
  titulo: string;
  /** Largura aproximada em caracteres. */
  largura?: number;
  /** Formato dos números da coluna (sem ele, número sai como está). */
  formato?: Formato;
}
export interface Aba {
  nome: string;
  colunas: Coluna[];
  linhas: Celula[][];
  /** Filtro automático no cabeçalho (padrão: sim). */
  filtro?: boolean;
}

const ESTILO_FORMATO: Record<Formato, number> = { moeda: 3, inteiro: 4, pct: 5 };

const esc = (s: string) =>
  s
    // Caracteres de controle não são válidos em XML.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function letra(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Data do Excel: dias desde 30/12/1899 (só a data, sem fuso). */
const serialData = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000 + 25569;

function celula(ref: string, v: Celula, estilo = 0): string {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return `<c r="${ref}" s="2"><v>${serialData(v)}</v></c>`;
  if (typeof v === 'object') return celula(ref, v.valor, ESTILO_FORMATO[v.formato]);
  if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''}><v>${v}</v></c>` : '';
  return `<c r="${ref}" t="inlineStr"${estilo ? ` s="${estilo}"` : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

function aba(colunas: Coluna[], linhas: Celula[][], filtro = true): string {
  const ultima = `${letra(colunas.length - 1)}${linhas.length + 1}`;
  const cols = colunas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.largura ?? 15}" customWidth="1"/>`).join('');
  const cab = `<row r="1">${colunas.map((c, i) => celula(`${letra(i)}1`, c.titulo, 1)).join('')}</row>`;
  const corpo = linhas
    .map(
      (l, r) =>
        `<row r="${r + 2}">${l
          .map((v, i) => {
            const f = colunas[i]?.formato;
            return celula(`${letra(i)}${r + 2}`, v, typeof v === 'number' && f ? ESTILO_FORMATO[f] : 0);
          })
          .join('')}</row>`,
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="A1:${ultima}"/>` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${cols}</cols><sheetData>${cab}${corpo}</sheetData>` +
    (filtro ? `<autoFilter ref="A1:${ultima}"/>` : '') +
    '</worksheet>'
  );
}

const ESTILOS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="4"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00"/>' +
  '<numFmt numFmtId="166" formatCode="#,##0"/><numFmt numFmtId="167" formatCode="0.0%"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
  '</styleSheet>'; /** ZIP mínimo (deflate), o suficiente para o Excel abrir. */
function zip(arquivos: { nome: string; conteudo: string }[]): Buffer {
  const locais: Buffer[] = [];
  const centrais: Buffer[] = [];
  let offset = 0;
  for (const a of arquivos) {
    const nome = Buffer.from(a.nome, 'utf8');
    const dados = Buffer.from(a.conteudo, 'utf8');
    const comprimido = deflateRawSync(dados);
    const crc = crc32(dados);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nomes em UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nome.length, 26);
    locais.push(local, nome, comprimido);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nome.length, 28);
    central.writeUInt32LE(offset, 42);
    centrais.push(central, nome);
    offset += local.length + nome.length + comprimido.length;
  }
  const dirCentral = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(dirCentral.length, 12);
  fim.writeUInt32LE(offset, 16);
  return Buffer.concat([...locais, dirCentral, fim]);
}

export function gerarXlsx(nomeAba: string, colunas: Coluna[], linhas: Celula[][]): Buffer {
  return gerarXlsxAbas([{ nome: nomeAba, colunas, linhas }]);
}

/** Planilha com VÁRIAS abas (usuário, 30/11/2026: Excel do Comparativo com "Resumo" e "Mês a mês"). */
export function gerarXlsxAbas(abas: Aba[]): Buffer {
  const nomes = abas.map((a) => esc(a.nome.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Planilha'));
  const filtros = abas
    .map((a, i) =>
      a.filtro === false
        ? ''
        : `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${nomes[i]!.replace(/'/g, "''")}'!$A$1:$${letra(a.colunas.length - 1)}$${a.linhas.length + 1}</definedName>`,
    )
    .join('');
  return zip([
    {
      nome: '[Content_Types].xml',
      conteudo:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        abas
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join('') +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>',
    },
    {
      nome: '_rels/.rels',
      conteudo:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    },
    {
      nome: 'xl/workbook.xml',
      conteudo:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets>${nomes.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
        (filtros ? `<definedNames>${filtros}</definedNames>` : '') +
        '</workbook>',
    },
    {
      nome: 'xl/_rels/workbook.xml.rels',
      conteudo:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        abas
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${abas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        '</Relationships>',
    },
    { nome: 'xl/styles.xml', conteudo: ESTILOS },
    ...abas.map((a, i) => ({ nome: `xl/worksheets/sheet${i + 1}.xml`, conteudo: aba(a.colunas, a.linhas, a.filtro !== false) })),
  ]);
}
