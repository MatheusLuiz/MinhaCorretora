import type { FastifyInstance, FastifyRequest } from 'fastify';
import { contextoDaRequisicao, exigirAdministrador, exigirPermissao } from '../hooks/permissao';
import { alterarAtivo, alterarUsuario, cadastrarUsuario, excluirUsuario, listarUsuarios, redefinirSenha } from '../services/usuarios';
import { gravarExtras, matrizDoUsuario } from '../services/usuario-permissoes';
import { cartoesDoUsuario, gravarCartoesDoUsuario } from '../services/inicio';

/**
 * Configurações › Acessos › Usuários (tela "usuario"). Regra em services/usuarios.ts.
 *   GET    /api/usuarios             lista            usuario:visualizar
 *   POST   /api/usuarios             cadastra         usuario:incluir
 *   PUT    /api/usuarios/:id         altera           usuario:editar
 *   PATCH  /api/usuarios/:id/ativo   habilita/desab.  usuario:editar
 *   POST   /api/usuarios/:id/senha   redefine senha   usuario:editar
 *   DELETE /api/usuarios/:id         exclui           usuario:excluir
 *   GET    /api/usuarios/:id/permissoes  perfil + extras   só administrador
 *   PUT    /api/usuarios/:id/permissoes  grava extras      só administrador
 * Erros: ErroValidacao/ErroSenha e erros do banco são respondidos pelo tratador global (hooks/erros.ts).
 */

const config = { entidade: 'usuário', falha: 'Não foi possível concluir. Tente novamente.' };
const id = (request: FastifyRequest) => (request.params as { id: string }).id;
const corpo = (request: FastifyRequest) => (request.body ?? {}) as Record<string, unknown>;
const operador = (request: FastifyRequest) => request.sessao!.user;

export async function rotasUsuarios(app: FastifyInstance) {
  app.get('/api/usuarios', { preHandler: exigirPermissao('usuario', 'visualizar') }, async (request) =>
    listarUsuarios(request.query as { busca?: string; situacao?: string }, operador(request)),
  );

  app.post('/api/usuarios', { preHandler: exigirPermissao('usuario', 'incluir'), config }, async (request, reply) =>
    reply.code(201).send(await cadastrarUsuario(corpo(request), contextoDaRequisicao(request))),
  );

  app.put('/api/usuarios/:id', { preHandler: exigirPermissao('usuario', 'editar'), config }, async (request) =>
    alterarUsuario(id(request), corpo(request), operador(request), contextoDaRequisicao(request)),
  );

  app.patch('/api/usuarios/:id/ativo', { preHandler: exigirPermissao('usuario', 'editar'), config }, async (request) =>
    alterarAtivo(id(request), (request.body as { ativo?: unknown } | undefined)?.ativo, operador(request), contextoDaRequisicao(request)),
  );

  app.post('/api/usuarios/:id/senha', { preHandler: exigirPermissao('usuario', 'editar'), config }, async (request) =>
    redefinirSenha(id(request), (request.body as { senha?: unknown } | undefined)?.senha, operador(request), contextoDaRequisicao(request)),
  );

  app.delete('/api/usuarios/:id', { preHandler: exigirPermissao('usuario', 'excluir'), config }, async (request, reply) => {
    await excluirUsuario(id(request), operador(request), contextoDaRequisicao(request));
    return reply.code(204).send();
  });

  // Liberações extras do usuário (07/12/2026): só o perfil Administrador vê e grava.
  app.get('/api/usuarios/:id/permissoes', { preHandler: exigirAdministrador }, async (request) => matrizDoUsuario(id(request)));

  app.put('/api/usuarios/:id/permissoes', { preHandler: exigirAdministrador }, async (request) =>
    gravarExtras(id(request), (request.body as { permissoes?: unknown } | undefined)?.permissoes, contextoDaRequisicao(request)),
  );

  // Cards do Início a mais para o usuário, somados aos do perfil (09/12/2026): só o administrador, como as liberações extras.
  app.get('/api/usuarios/:id/inicio', { preHandler: exigirAdministrador }, async (request) => cartoesDoUsuario(id(request)));
  app.put('/api/usuarios/:id/inicio', { preHandler: exigirAdministrador }, async (request) =>
    gravarCartoesDoUsuario(id(request), (request.body as { cartoes?: unknown } | undefined)?.cartoes, contextoDaRequisicao(request)),
  );
}
