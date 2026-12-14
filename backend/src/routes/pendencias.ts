import type { FastifyInstance, FastifyRequest } from 'fastify';
import { contextoDaRequisicao, exigirPermissao } from '../hooks/permissao';
import {
  criarPendenciaDocumental,
  listarPendenciasDocumentais,
  listarPendenciasPagamento,
  mudarStatusDocumental,
  mudarStatusPagamento,
} from '../services/pendencias';

/**
 * Pendências do financeiro (1º pagamento) e do administrativo (documentais). Regra em services/pendencias.ts.
 *   GET  /api/pendencias-pagamento               pendencia_pagamento:visualizar
 *   PUT  /api/pendencias-pagamento/:id/status    pendencia_pagamento:editar
 *   GET  /api/pendencias-documentais             pendencia_documento:visualizar
 *   POST /api/pendencias-documentais             pendencia_documento:incluir
 *   PUT  /api/pendencias-documentais/:id/status  pendencia_documento:editar
 */

const busca = (request: FastifyRequest) => (request.query as { busca?: string }).busca;
const id = (request: FastifyRequest) => (request.params as { id: string }).id;
const status = (request: FastifyRequest) => (request.body as { status?: unknown } | null)?.status;

export async function rotasPendencias(app: FastifyInstance) {
  app.get('/api/pendencias-pagamento', { preHandler: exigirPermissao('pendencia_pagamento', 'visualizar') }, async (request) =>
    listarPendenciasPagamento(busca(request)),
  );

  app.put('/api/pendencias-pagamento/:id/status', { preHandler: exigirPermissao('pendencia_pagamento', 'editar') }, async (request) =>
    mudarStatusPagamento(id(request), status(request), contextoDaRequisicao(request)),
  );

  app.get('/api/pendencias-documentais', { preHandler: exigirPermissao('pendencia_documento', 'visualizar') }, async (request) =>
    listarPendenciasDocumentais(busca(request)),
  );

  app.post('/api/pendencias-documentais', { preHandler: exigirPermissao('pendencia_documento', 'incluir') }, async (request, reply) =>
    reply.code(201).send(await criarPendenciaDocumental((request.body ?? {}) as Record<string, unknown>, contextoDaRequisicao(request))),
  );

  app.put('/api/pendencias-documentais/:id/status', { preHandler: exigirPermissao('pendencia_documento', 'editar') }, async (request) =>
    mudarStatusDocumental(id(request), status(request), contextoDaRequisicao(request)),
  );
}
