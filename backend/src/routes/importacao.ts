/**
 * Importação de dados (Configurações › Importação): só HTTP. A regra fica em services/importacao.ts.
 *
 *   GET  /api/importacao/sistemas       sistemas de importação          importacao_modelo:visualizar
 *   PUT  /api/importacao/sistemas/:id   nome e descrição do sistema     importacao_modelo:editar
 *   GET  /api/importacao/modelos        modelos ativos para escolher    importacao:visualizar
 *   POST /api/importacao/comissao       envia extratos de comissão      importacao:incluir
 *   GET  /api/importacao/comissao       extratos enviados               importacao:visualizar
 *   POST /api/importacao/analisar       { arquivos, modeloId } → modelo, colunas e meses; não grava
 *   POST /api/importacao                { mes, modeloId, arquivos } → 202, importa em segundo plano
 *   GET  /api/importacao/andamento      andamento ou o último resultado deste usuário
 *   GET  /api/importacao                histórico
 *   GET  /api/importacao/:id            uma do histórico, com o relatório
 *
 * Arquivos em base64 no corpo (até ~40 MB). Erros: ErroNegocio pelo tratador global (hooks/erros.ts).
 */
import type { FastifyInstance } from 'fastify';
import { contextoDaRequisicao, exigirPermissao } from '../hooks/permissao';
import {
  alterarSistema,
  analisarParaTela,
  andamento,
  enviarExtratosComissao,
  historico,
  importacaoPorId,
  iniciarImportacao,
  listarExtratosComissao,
  listarSistemas,
  modelosParaTela,
} from '../services/importacao';

/** Corpo: até ~40 MB (arquivos em base64). */
const LIMITE = 40 * 1024 * 1024;

const VER = { preHandler: exigirPermissao('importacao', 'visualizar') };
const ENVIAR = { preHandler: exigirPermissao('importacao', 'incluir'), bodyLimit: LIMITE };
const corpo = (body: unknown) => (body ?? {}) as Record<string, unknown>;

export async function rotasImportacao(app: FastifyInstance) {
  app.get('/api/importacao/sistemas', { preHandler: exigirPermissao('importacao_modelo', 'visualizar') }, async () => listarSistemas());

  app.put('/api/importacao/sistemas/:id', { preHandler: exigirPermissao('importacao_modelo', 'editar') }, async (request) =>
    alterarSistema((request.params as { id: string }).id, corpo(request.body), contextoDaRequisicao(request)),
  );

  app.get('/api/importacao/modelos', VER, async () => modelosParaTela());

  app.post('/api/importacao/comissao', ENVIAR, async (request) => enviarExtratosComissao(corpo(request.body), request.sessao!.user.id));

  app.get('/api/importacao/comissao', VER, async () => listarExtratosComissao());

  app.post('/api/importacao/analisar', { ...VER, bodyLimit: LIMITE }, async (request) => analisarParaTela(corpo(request.body)));

  app.post('/api/importacao', ENVIAR, async (request, reply) =>
    reply.code(202).send(await iniciarImportacao(corpo(request.body), request.sessao!.user.id, request.log)),
  );

  app.get('/api/importacao/andamento', VER, async (request) => andamento(request.sessao!.user.id));

  app.get('/api/importacao', VER, async () => historico());

  app.get('/api/importacao/:id', VER, async (request) => importacaoPorId((request.params as { id: string }).id));
}
