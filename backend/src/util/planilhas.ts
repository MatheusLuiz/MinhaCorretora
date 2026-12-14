/**
 * Leitura dos relatórios exportados (Quiver, Teleport): CSV com ";" e XLSX, sem dependências.
 */
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { ErroNegocio } from './erros';

export type Linha = Record<string, string>;

/** CSV separado por ";" com aspas opcionais. Os relatórios do Quiver/Teleport vêm em Latin-1. */
/** Caminho do arquivo ou o conteúdo (Buffer, ex.: arquivo enviado pela tela de importação). */
export type Fonte = string | Buffer;
const bytes = (f: Fonte): Buffer => (typeof f === 'string' ? readFileSync(f) : f);

export function lerCsv(arquivo: Fonte, codificacao: BufferEncoding = 'latin1'): string[][] {
  const t = bytes(arquivo).toString(codificacao).replace(/^﻿/, '');
  const linhas: string[][] = [];
  let campo = '';
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (aspas) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ';') {
      linha.push(campo);
      campo = '';
    } else if (c === '\n') {
      linha.push(campo.replace(/\r$/, ''));
      linhas.push(linha);
      linha = [];
      campo = '';
    } else campo += c;
  }
  if (campo || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas;
}

/** Transforma as linhas em objetos a partir da linha de cabeçalho (a 1ª que tem `colunaChave`). */
export function comCabecalho(linhas: string[][], colunaChave: string): Linha[] {
  const i = linhas.findIndex((l) => l.includes(colunaChave));
  // ErroNegocio: arquivo errado enviado pela tela é aviso (400), não falha do sistema.
  if (i < 0) throw new ErroNegocio(`Cabeçalho com "${colunaChave}" não encontrado.`);
  const cab = linhas[i]!;
  const saida: Linha[] = [];
  const resto = linhas.slice(i + 1);
  for (let k = 0; k < resto.length; k++) {
    let l = resto[k]!;
    // Linha QUEBRADA: o Quiver grava "Observações" com quebra de linha SEM aspas, e a linha vira duas metades
    // (28 + 105 colunas). Junta enquanto a soma fechar no tamanho do cabeçalho (usuário, 26/11/2026: 16 frotas
    // HDI das empresas do grupo de jul–ago/2026 e 1 Yelum sumiam da importação; a comissão delas ficava sem apólice).
    // Só vale se a junção fechar EXATAMENTE no tamanho do cabeçalho (linha curta de propósito fica como está).
    if (l.length < cab.length) {
      let junta = l;
      let j = k;
      while (junta.length < cab.length && j + 1 < resto.length && junta.length + resto[j + 1]!.length - 1 <= cab.length) {
        const prox = resto[++j]!;
        junta = [...junta.slice(0, -1), `${junta.at(-1) ?? ''}\n${prox[0] ?? ''}`, ...prox.slice(1)];
      }
      if (junta.length === cab.length) {
        l = junta;
        k = j;
      }
    }
    if (l.every((v) => !v.trim())) continue;
    const o: Linha = {};
    cab.forEach((h, j) => {
      if (h && !(h in o)) o[h] = (l[j] ?? '').trim();
    });
    saida.push(o);
  }
  return saida;
}

/** Arquivos de um .zip (o conteúdo descompactado só quando pedido). */
export function descompactarBytes(buf: Buffer): Map<string, () => Buffer> {
  let fim = buf.length - 22;
  while (fim >= 0 && buf.readUInt32LE(fim) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error('Arquivo compactado (.zip/.xlsx) inválido.');
  const n = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const arquivos = new Map<string, () => Buffer>();
  for (let i = 0; i < n; i++) {
    const metodo = buf.readUInt16LE(p + 10);
    const tamanho = buf.readUInt32LE(p + 20);
    const ln = buf.readUInt16LE(p + 28),
      le = buf.readUInt16LE(p + 30),
      lc = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.toString('utf8', p + 46, p + 46 + ln);
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const dados = buf.subarray(inicio, inicio + tamanho);
    arquivos.set(nome, () => (metodo === 8 ? inflateRawSync(dados) : dados));
    p += 46 + ln + le + lc;
  }
  return arquivos;
}

function descompactar(buf: Buffer): Map<string, () => string> {
  return new Map([...descompactarBytes(buf)].map(([k, f]) => [k, () => f().toString('utf8')]));
}

const entidades = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&');

const textos = (xml: string) => entidades([...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));

function coluna(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

/** Primeira planilha de um .xlsx como matriz de textos (número fica como texto; data fica como número serial). */
export function lerXlsx(arquivo: Fonte): string[][] {
  const z = descompactar(bytes(arquivo));
  const compartilhados: string[] = [];
  const ss = [...z.keys()].find((k) => /sharedStrings\.xml$/i.test(k));
  if (ss) for (const m of z.get(ss)!().matchAll(/<si>([\s\S]*?)<\/si>/g)) compartilhados.push(textos(m[1]!));
  const folha = [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!folha) throw new Error(`Sem planilha em ${typeof arquivo === 'string' ? arquivo : 'arquivo enviado'}`);
  const linhas: string[][] = [];
  for (const r of z.get(folha)!().matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha: string[] = [];
    for (const c of r[1]!.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tipo = (c[2]!.match(/t="(\w+)"/) ?? [])[1];
      const conteudo = c[3] ?? '';
      const v = (conteudo.match(/<v>([\s\S]*?)<\/v>/) ?? [])[1];
      let valor: string;
      if (tipo === 's') valor = compartilhados[Number(v)] ?? '';
      else if (tipo === 'inlineStr') valor = textos(conteudo);
      else valor = v === undefined ? '' : entidades(v);
      linha[coluna(c[1]!)] = valor;
    }
    linhas.push(Array.from(linha, (v) => v ?? ''));
  }
  return linhas;
}

/** Número serial do Excel (dias desde 30/12/1899) → "AAAA-MM-DD". */
export function dataExcel(serial: string): string | null {
  const n = Number(serial);
  if (!serial || !Number.isFinite(n) || n < 1) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000).toISOString().slice(0, 10);
}

/** "dd/mm/aaaa" (com hora opcional) → "AAAA-MM-DD". */
export function dataBr(s: string | undefined): string | null {
  const m = (s ?? '').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** "1.234,56" → 1234.56 */
export function numeroBr(s: string | undefined): number | null {
  const t = (s ?? '').replace(/[^\d,.-]/g, '');
  if (!t) return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Maiúsculas sem acento e sem espaço repetido: para comparar nomes. */
export function chave(s: string | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9&/. -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
