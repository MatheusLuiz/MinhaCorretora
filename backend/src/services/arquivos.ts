/**
 * Arquivos enviados ao sistema (importações de produção, extratos de comissão, scripts), 01/12/2026.
 *
 * O conteúdo fica em DISCO, em env.ARQUIVOS_DIR/<sha256[0..2]>/<sha256>; o banco (app.arquivo) guarda
 * nome, tamanho, hash, origem e quem enviou. O mesmo conteúdo enviado de novo vira outro registro em
 * app.arquivo (outro nome/usuário/data), mas ocupa o disco uma vez só.
 *
 * Backup: o pg_dump NÃO leva os arquivos. A pasta ARQUIVOS_DIR entra na rotina de backup junto.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Prisma } from '../generated/prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';

export type OrigemArquivo = 'importacao_producao' | 'importacao_simulacao' | 'comissao_extrato' | 'script';

export type NovoArquivo = {
  nome: string;
  bytes: Buffer;
  origem: OrigemArquivo;
  usuarioId?: string | null;
  importacaoId?: number | null;
};

export type ArquivoGuardado = { id: number; sha256: string; nome: string; tamanho: number };

const TIPOS: Record<string, string> = {
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pdf': 'application/pdf',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
};

export const tipoPeloNome = (nome: string) => TIPOS[extname(nome).toLowerCase()] ?? 'application/octet-stream';

export const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Caminho do arquivo em disco a partir do hash. */
export const caminhoNoDisco = (hash: string) => join(env.ARQUIVOS_DIR, hash.slice(0, 2), hash);

/**
 * Grava o conteúdo em disco (se ainda não existe) e devolve o hash. Escreve num .tmp e renomeia, para
 * nunca deixar arquivo pela metade com o nome final.
 */
export async function gravarNoDisco(bytes: Buffer): Promise<string> {
  const hash = sha256(bytes);
  const destino = caminhoNoDisco(hash);
  if (!existsSync(destino)) {
    await mkdir(join(env.ARQUIVOS_DIR, hash.slice(0, 2)), { recursive: true });
    const tmp = `${destino}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, bytes);
    await rename(tmp, destino);
  }
  return hash;
}

/**
 * Guarda um arquivo: grava em disco e cria o registro em app.arquivo. Aceita `tx` para entrar na mesma
 * transação de quem está gravando (o disco é gravado antes: se a transação falhar, sobra só um arquivo
 * sem registro, inofensivo).
 */
export async function guardarArquivo(a: NovoArquivo, tx: Prisma.TransactionClient = prisma): Promise<ArquivoGuardado> {
  const hash = await gravarNoDisco(a.bytes);
  return tx.arquivo.create({
    data: {
      sha256: hash,
      nome: a.nome.slice(0, 255),
      tamanho: a.bytes.length,
      tipo: tipoPeloNome(a.nome),
      origem: a.origem,
      usuario_id: a.usuarioId ?? null,
      importacao_id: a.importacaoId ?? null,
    },
    select: { id: true, sha256: true, nome: true, tamanho: true },
  });
}

export async function guardarArquivos(lista: NovoArquivo[], tx?: Prisma.TransactionClient): Promise<ArquivoGuardado[]> {
  const r: ArquivoGuardado[] = [];
  for (const a of lista) r.push(await guardarArquivo(a, tx));
  return r;
}

export class ArquivoAusente extends Error {
  constructor(
    public arquivoId: number,
    hash: string,
  ) {
    super(`Arquivo #${arquivoId} não encontrado em disco (${caminhoNoDisco(hash)}). Confira ARQUIVOS_DIR no .env.`);
  }
}

/** Lê o conteúdo pelo hash, conferindo que o que está em disco é mesmo aquele arquivo. */
export async function lerPorHash(hash: string, arquivoId = 0): Promise<Buffer> {
  const caminho = caminhoNoDisco(hash);
  if (!existsSync(caminho)) throw new ArquivoAusente(arquivoId, hash);
  const bytes = await readFile(caminho);
  if (sha256(bytes) !== hash) throw new Error(`Arquivo #${arquivoId} em disco está corrompido (hash não confere).`);
  return bytes;
}

/** Abre um arquivo guardado: dados + conteúdo. */
export async function abrirArquivo(id: number) {
  const a = await prisma.arquivo.findUnique({ where: { id }, select: { id: true, nome: true, tipo: true, tamanho: true, sha256: true } });
  if (!a) return null;
  return { ...a, bytes: await lerPorHash(a.sha256, a.id) };
}

/** Conteúdo de vários arquivos (mesma ordem dos ids). */
export async function lerArquivos(ids: number[]): Promise<Map<number, Buffer>> {
  const linhas = await prisma.arquivo.findMany({ where: { id: { in: ids } }, select: { id: true, sha256: true } });
  const r = new Map<number, Buffer>();
  for (const l of linhas) r.set(l.id, await lerPorHash(l.sha256, l.id));
  return r;
}

export type FiltroArquivos = { origem?: string; importacaoId?: number; busca?: string; pagina?: number; porPagina?: number };

/** Lista para a tela (sem conteúdo), mais recentes primeiro. */
export async function listarArquivos(f: FiltroArquivos = {}) {
  const porPagina = Math.min(Math.max(f.porPagina ?? 50, 1), 200);
  const pagina = Math.max(f.pagina ?? 1, 1);
  const where: Prisma.arquivoWhereInput = {
    ...(f.origem ? { origem: f.origem } : {}),
    ...(f.importacaoId ? { importacao_id: f.importacaoId } : {}),
    ...(f.busca ? { nome: { contains: f.busca, mode: 'insensitive' } } : {}),
  };
  const [total, itens] = await Promise.all([
    prisma.arquivo.count({ where }),
    prisma.arquivo.findMany({
      where,
      orderBy: { criado_em: 'desc' },
      skip: (pagina - 1) * porPagina,
      take: porPagina,
      select: {
        id: true,
        nome: true,
        tamanho: true,
        tipo: true,
        origem: true,
        importacao_id: true,
        criado_em: true,
        sha256: true,
        usuario: { select: { name: true } },
      },
    }),
  ]);
  return {
    total,
    pagina,
    porPagina,
    itens: itens.map(({ usuario, ...a }) => ({ ...a, usuario: usuario?.name ?? null })),
  };
}
