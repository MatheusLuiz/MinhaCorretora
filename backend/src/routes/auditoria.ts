import type { FastifyInstance } from 'fastify';
import { exigirPermissao } from '../hooks/permissao';
import { acessos, alteracoes, tabelasAuditadas } from '../services/auditoria';

/**
 * Configurações › Auditoria, SOMENTE CONSULTA (regra em services/auditoria.ts). Permissão: auditoria:visualizar.
 *   GET /api/auditoria/tabelas     GET /api/auditoria/alteracoes     GET /api/auditoria/acessos
 */
export async function rotasAuditoria(app: FastifyInstance) {
  const permissao = { preHandler: exigirPermissao('auditoria', 'visualizar') };
  app.get('/api/auditoria/tabelas', permissao, async () => tabelasAuditadas());
  app.get('/api/auditoria/alteracoes', permissao, async (request) => alteracoes(request.query as Parameters<typeof alteracoes>[0]));
  app.get('/api/auditoria/acessos', permissao, async (request) => acessos(request.query as Parameters<typeof acessos>[0]));
}
