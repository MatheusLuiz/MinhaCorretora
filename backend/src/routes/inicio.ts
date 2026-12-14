import type { FastifyInstance } from 'fastify';
import { exigirLogin } from '../hooks/permissao';
import { resumoInicio } from '../services/inicio';

/**
 *   GET /api/inicio   cartões da tela Início (só os das telas que o perfil pode ver)   login
 */
export async function rotasInicio(app: FastifyInstance) {
  app.get('/api/inicio', { preHandler: exigirLogin }, async (request) => resumoInicio(request.sessao!.user.id));
}
