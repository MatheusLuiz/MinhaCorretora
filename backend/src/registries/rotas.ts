import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { contextoDaRequisicao, exigirLogin, exigirPermissao, usuarioPode, type Acao } from '../hooks/permissao';
import { recurso as acharRecurso, RECURSOS, type Recurso } from './definicoes';
import { alterarAtivo, criar, definicao, editar, excluir, listar, opcoes, type Operador } from './servico';

/**
 * Cadastros genéricos de Configurações: só HTTP. A regra fica em registries/servico.ts e os campos de
 * cada cadastro em registries/definicoes.ts.
 *
 *   GET    /api/cadastros/:recurso/definicao   campos + permissões do usuário   (visualizar)
 *   GET    /api/cadastros/:recurso             lista (busca, situação, página)  (visualizar)
 *   GET    /api/cadastros/:recurso/opcoes      {id, rotulo} dos ativos (selects) (login)
 *   POST   /api/cadastros/:recurso             criar                            (incluir)
 *   PUT    /api/cadastros/:recurso/:id         editar                           (editar)
 *   PATCH  /api/cadastros/:recurso/:id/ativo   desabilitar / habilitar          (editar)
 *   DELETE /api/cadastros/:recurso/:id         excluir (bloqueado se em uso)    (excluir)
 *
 * A permissão depende do :recurso (cada um tem a sua tela), por isso é conferida dentro da rota.
 * Erros: ErroNegocio (validação e banco já traduzido) pelo tratador global; falha inesperada nas gravações = 500 com mensagem.
 */

const GRAVA = { config: { falha: 'Não foi possível concluir. Tente novamente.' } };

/** Resolve :recurso e confere a permissão da tela dele. Responde 404/401/403 se for o caso. */
async function prepararRecurso(request: FastifyRequest, reply: FastifyReply, acao: Acao | null): Promise<Recurso | null> {
  const r = acharRecurso((request.params as { recurso: string }).recurso);
  if (!r) {
    reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cadastro inexistente.' });
    return null;
  }
  if (acao) await exigirPermissao(r.tela, acao)(request, reply);
  else await exigirLogin(request, reply);
  return reply.sent ? null : r;
}

const operador = (request: FastifyRequest): Operador => ({ usuarioId: request.sessao!.user.id, perfilId: request.sessao!.user.perfilId ?? null });
const id = (request: FastifyRequest) => (request.params as { id?: string }).id;

export async function rotasCadastros(app: FastifyInstance) {
  /** Lista de cadastros (para documentação/depuração). */
  app.get('/api/cadastros', { preHandler: exigirLogin }, async () => RECURSOS.map((r) => ({ chave: r.chave, titulo: r.titulo, tela: r.tela })));

  app.get('/api/cadastros/:recurso/definicao', async (request, reply) => {
    const r = await prepararRecurso(request, reply, 'visualizar');
    if (!r) return;
    const uid = request.sessao!.user.id;
    const [incluir, editar, excluir] = await Promise.all([
      usuarioPode(uid, r.tela, 'incluir'),
      usuarioPode(uid, r.tela, 'editar'),
      usuarioPode(uid, r.tela, 'excluir'),
    ]);
    return definicao(r, { incluir, editar, excluir });
  });

  app.get('/api/cadastros/:recurso', async (request, reply) => {
    const r = await prepararRecurso(request, reply, 'visualizar');
    if (!r) return;
    return listar(r, request.query as { busca?: string; situacao?: string; pagina?: string });
  });

  app.get('/api/cadastros/:recurso/opcoes', async (request, reply) => {
    const r = await prepararRecurso(request, reply, null);
    if (!r) return;
    return opcoes(r);
  });

  app.post('/api/cadastros/:recurso', GRAVA, async (request, reply) => {
    const r = await prepararRecurso(request, reply, 'incluir');
    if (!r) return;
    return reply.code(201).send(await criar(r, request.body, operador(request), contextoDaRequisicao(request)));
  });

  app.put('/api/cadastros/:recurso/:id', GRAVA, async (request, reply) => {
    const r = await prepararRecurso(request, reply, 'editar');
    if (!r) return;
    return editar(r, id(request), request.body, operador(request), contextoDaRequisicao(request));
  });

  app.patch('/api/cadastros/:recurso/:id/ativo', GRAVA, async (request, reply) => {
    const r = await prepararRecurso(request, reply, 'editar');
    if (!r) return;
    const ativo = (request.body as { ativo?: unknown } | undefined)?.ativo === true;
    return alterarAtivo(r, id(request), ativo, operador(request), contextoDaRequisicao(request));
  });

  app.delete('/api/cadastros/:recurso/:id', GRAVA, async (request, reply) => {
    const r = await prepararRecurso(request, reply, 'excluir');
    if (!r) return;
    await excluir(r, id(request), operador(request), contextoDaRequisicao(request));
    return reply.code(204).send();
  });
}
