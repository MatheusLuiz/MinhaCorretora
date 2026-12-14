import type { FastifyInstance } from 'fastify';
import { contextoDaRequisicao, ehAdministrador, exigirPermissao } from '../hooks/permissao';
import { cartoesDoPerfil, gravarCartoesDoPerfil } from '../services/inicio';
import { gravarMatriz, matrizDoPerfil } from '../services/perfis';

/**
 * Configurações › Acessos › Perfis e permissões (regra em services/perfis.ts).
 *   GET /api/perfis/:id/permissoes   matriz perfil × tela   perfil:visualizar
 *   PUT /api/perfis/:id/permissoes   grava a matriz         perfil:editar (o excluir só o administrador muda)
 *   GET /api/perfis/:id/inicio       cards do Início do perfil   perfil:visualizar (09/12/2026)
 *   PUT /api/perfis/:id/inicio       { cartoes: chave[] }        perfil:editar
 */
export async function rotasPerfis(app: FastifyInstance) {
  app.get('/api/perfis/:id/permissoes', { preHandler: exigirPermissao('perfil', 'visualizar') }, async (request) =>
    matrizDoPerfil((request.params as { id: string }).id),
  );

  app.put('/api/perfis/:id/permissoes', { preHandler: exigirPermissao('perfil', 'editar') }, async (request) =>
    gravarMatriz(
      (request.params as { id: string }).id,
      (request.body as { permissoes?: unknown } | undefined)?.permissoes,
      request.sessao!.user.perfilId,
      await ehAdministrador(request.sessao!.user.id),
      contextoDaRequisicao(request),
    ),
  );

  app.get('/api/perfis/:id/inicio', { preHandler: exigirPermissao('perfil', 'visualizar') }, async (request) =>
    cartoesDoPerfil((request.params as { id: string }).id),
  );
  app.put('/api/perfis/:id/inicio', { preHandler: exigirPermissao('perfil', 'editar') }, async (request) =>
    gravarCartoesDoPerfil((request.params as { id: string }).id, (request.body as { cartoes?: unknown } | undefined)?.cartoes, contextoDaRequisicao(request)),
  );
}
