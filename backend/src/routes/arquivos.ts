/**
 * Arquivos enviados ao sistema (01/12/2026). O conteúdo fica em disco (services/arquivos.ts).
 *
 *   GET /api/arquivos?origem=&importacaoId=&busca=&pagina=&porPagina=  → { total, pagina, porPagina, itens }
 *   GET /api/arquivos/:id/download                                     → o arquivo, com o nome original
 *
 * Permissão: a mesma da tela Importar dados (visualizar).
 */
import type { FastifyInstance } from 'fastify';
import { exigirPermissao } from '../hooks/permissao';
import { idPositivo } from '../util/validacao';
import { abrirArquivo, ArquivoAusente, listarArquivos } from '../services/arquivos';

const ORIGENS = ['importacao_producao', 'importacao_simulacao', 'comissao_extrato', 'script'];

/** Id/número positivo da query; undefined quando não vier (o serviço usa o padrão). */
const inteiro = (v: unknown) => idPositivo(v) ?? undefined;

/** Content-Disposition com nome acentuado (RFC 6266/5987) e um nome ASCII de reserva. */
function disposicao(nome: string) {
  const ascii = nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`;
}

export async function rotasArquivos(app: FastifyInstance) {
  app.get('/api/arquivos', { preHandler: exigirPermissao('importacao', 'visualizar') }, async (request, reply) => {
    const q = (request.query ?? {}) as Record<string, string | undefined>;
    if (q.origem && !ORIGENS.includes(q.origem)) return reply.code(400).send({ mensagem: `Origem inválida. Use: ${ORIGENS.join(', ')}.` });
    return listarArquivos({
      origem: q.origem,
      importacaoId: inteiro(q.importacaoId),
      busca: q.busca?.trim() || undefined,
      pagina: inteiro(q.pagina),
      porPagina: inteiro(q.porPagina),
    });
  });

  app.get('/api/arquivos/:id/download', { preHandler: exigirPermissao('importacao', 'visualizar') }, async (request, reply) => {
    const id = inteiro((request.params as { id: string }).id);
    if (!id) return reply.code(400).send({ mensagem: 'Arquivo inválido.' });
    try {
      const a = await abrirArquivo(id);
      if (!a) return reply.code(404).send({ mensagem: 'Arquivo não encontrado.' });
      return reply
        .header('Content-Type', a.tipo ?? 'application/octet-stream')
        .header('Content-Disposition', disposicao(a.nome))
        .header('Content-Length', a.bytes.length)
        .send(a.bytes);
    } catch (e) {
      if (e instanceof ArquivoAusente) {
        request.log.error(e.message);
        return reply.code(410).send({ mensagem: 'O arquivo está registrado, mas não foi encontrado na pasta de arquivos do servidor.' });
      }
      throw e;
    }
  });
}
