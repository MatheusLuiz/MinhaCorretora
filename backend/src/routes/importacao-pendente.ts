import type { FastifyInstance } from 'fastify';
import { contextoDaRequisicao, exigirPermissao } from '../hooks/permissao';
import { mudarStatusPendencia, quadroPendencias } from '../services/importacao-pendente';

/**
 * Pendências de importação (Administrativo › /pendencias). Regra em services/importacao-pendente.ts.
 *   GET /api/pendencias              o quadro (casa com as apólices já importadas)   importacao_pendente:visualizar
 *   PUT /api/pendencias/:id/status   importada / descartada / pendente               importacao_pendente:editar
 */
export async function rotasImportacaoPendente(app: FastifyInstance) {
  app.get('/api/pendencias', { preHandler: exigirPermissao('importacao_pendente', 'visualizar') }, async (request) =>
    quadroPendencias((request.query as { busca?: string }).busca, contextoDaRequisicao(request)),
  );

  app.put('/api/pendencias/:id/status', { preHandler: exigirPermissao('importacao_pendente', 'editar') }, async (request) =>
    mudarStatusPendencia((request.params as { id: string }).id, (request.body as { status?: unknown } | null)?.status, contextoDaRequisicao(request)),
  );
}
