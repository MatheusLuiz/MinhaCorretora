import type { FastifyInstance } from 'fastify';
import { contextoDaRequisicao, exigirPermissao, exigirSessao } from '../hooks/permissao';
import { trocarMinhaSenha } from '../services/usuarios';
import { gravarAtalhoDoUsuario, gravarTemaDoUsuario, gruposCliente, permissoesDoUsuario, saude } from '../services/sistema';

/**
 *   GET /api/saude              saúde da API e do banco (sem login)
 *   GET /api/permissoes/minhas  telas e permissões do usuário logado (menu)
 *   PUT /api/preferencias/tema  { tema } grava o tema como preferência do usuário logado
 *   PUT /api/preferencias/atalhos { para, marcado } marca/desmarca a tela como atalho do Início (estrela do menu)
 *   PUT /api/minha-senha        { senhaAtual, novaSenha } o usuário troca a própria senha (obrigatório com senha provisória)
 *   GET /api/grupos-cliente     exemplo de rota protegida por permissão de tela
 */
export async function rotasSistema(app: FastifyInstance) {
  app.get('/api/saude', async () => saude());
  app.get('/api/permissoes/minhas', { preHandler: exigirSessao }, async (request) => permissoesDoUsuario(request.sessao!.user));
  app.put('/api/preferencias/tema', { preHandler: exigirSessao }, async (request) =>
    gravarTemaDoUsuario(request.sessao!.user.id, (request.body as { tema?: unknown } | null)?.tema),
  );
  app.put('/api/preferencias/atalhos', { preHandler: exigirSessao }, async (request) => {
    const b = (request.body ?? {}) as { para?: unknown; marcado?: unknown };
    return gravarAtalhoDoUsuario(request.sessao!.user.id, b.para, b.marcado);
  });
  app.put('/api/minha-senha', { preHandler: exigirSessao }, async (request) => {
    const b = (request.body ?? {}) as { senhaAtual?: unknown; novaSenha?: unknown };
    return trocarMinhaSenha(request.sessao!.user.id, request.sessao!.session.id, b.senhaAtual, b.novaSenha, contextoDaRequisicao(request));
  });
  app.get('/api/grupos-cliente', { preHandler: exigirPermissao('grupo_cliente', 'visualizar') }, async () => gruposCliente());
}
