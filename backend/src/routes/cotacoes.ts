/**
 * Cotações (tela Clientes › Cotações e valores por seguradora): só HTTP. A regra fica em services/cotacoes.ts.
 *
 *   GET    /api/cotacoes                       lista / quadro (?quadro=1)       visualizar
 *   GET    /api/cotacoes/renovar               coluna "A renovar"               visualizar
 *   POST   /api/cotacoes/renovar/:apoliceId    inicia a renovação               incluir
 *   DELETE /api/cotacoes/:id/renovacao         volta para "A renovar"           incluir OU editar
 *   PUT    /api/cotacoes/:id/status            muda a situação (quadro)         incluir OU editar
 *   POST   /api/cotacoes                       nova cotação (cliente existente) incluir
 *   GET    /api/cotacoes/:id                   cotação com valores e ranking    visualizar
 *   POST   /api/cotacoes/:id/calcular          cálculo pela API da seguradora   incluir OU editar
 *   PUT    /api/cotacoes/:id/valores           grava os valores                 incluir OU editar
 *
 * Permissão na tela "cotacao". "incluir OU editar": quem abre a cotação no cadastro já lança os
 * valores em seguida. Cada rota responde 403 com a sua mensagem (a tela mostra o texto).
 * Erros: ErroCotacao e erros do banco são respondidos pelo tratador global (hooks/erros.ts).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { contextoDaRequisicao, exigirUmaDas } from '../hooks/permissao';
import {
  abrirCotacoes,
  apolicesARenovar,
  calcular,
  carregarCotacao,
  desfazerRenovacao,
  gravarValores,
  iniciarRenovacao,
  listarCotacoes,
  mudarStatus,
  type NovaCotacaoEntrada,
  type ValoresEntrada,
} from '../services/cotacoes';

const VER = exigirUmaDas('cotacao', ['visualizar'], 'Seu perfil não tem permissão para ver cotações.');
const ABRIR = exigirUmaDas('cotacao', ['incluir'], 'Seu perfil não tem permissão para abrir cotações.');
const MUDAR = (mensagem: string) => exigirUmaDas('cotacao', ['incluir', 'editar'], mensagem);

/** Gravações: erro do banco traduzido e falha inesperada com mensagem. */
const GRAVA = { entidade: 'cotação', falha: 'Não foi possível salvar os valores. Tente novamente.' };

const param = (request: FastifyRequest, nome: string) => (request.params as Record<string, string>)[nome];

export async function rotasCotacoes(app: FastifyInstance) {
  app.get('/api/cotacoes', { preHandler: VER }, async (request) => listarCotacoes(request.query as Parameters<typeof listarCotacoes>[0]));

  app.get('/api/cotacoes/renovar', { preHandler: VER }, async (request) => apolicesARenovar((request.query as { busca?: string }).busca));

  app.post('/api/cotacoes/renovar/:apoliceId', { preHandler: ABRIR, config: GRAVA }, async (request, reply) =>
    reply.code(201).send({ id: await iniciarRenovacao(param(request, 'apoliceId'), contextoDaRequisicao(request)) }),
  );

  app.delete(
    '/api/cotacoes/:id/renovacao',
    { preHandler: MUDAR('Seu perfil não tem permissão para desfazer a renovação.'), config: GRAVA },
    async (request, reply) => {
      await desfazerRenovacao(param(request, 'id'), contextoDaRequisicao(request));
      return reply.code(204).send();
    },
  );

  app.put('/api/cotacoes/:id/status', { preHandler: MUDAR('Seu perfil não tem permissão para mudar a situação da cotação.'), config: GRAVA }, async (request) =>
    mudarStatus(param(request, 'id'), (request.body as { status?: unknown } | null)?.status, contextoDaRequisicao(request)),
  );

  app.post('/api/cotacoes', { preHandler: ABRIR, config: GRAVA }, async (request, reply) =>
    reply.code(201).send({ ids: await abrirCotacoes((request.body ?? {}) as NovaCotacaoEntrada, contextoDaRequisicao(request)) }),
  );

  app.get('/api/cotacoes/:id', { preHandler: VER }, async (request, reply) => {
    const c = await carregarCotacao(param(request, 'id'), request.sessao!.user.id);
    return c ?? reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cotação não encontrada.' });
  });

  app.post('/api/cotacoes/:id/calcular', { preHandler: MUDAR('Seu perfil não tem permissão para calcular cotações.'), config: GRAVA }, async (request) =>
    calcular(param(request, 'id'), (request.body as { seguradoraIds?: unknown } | null)?.seguradoraIds, contextoDaRequisicao(request)),
  );

  app.put('/api/cotacoes/:id/valores', { preHandler: MUDAR('Seu perfil não tem permissão para lançar valores de cotação.'), config: GRAVA }, async (request) =>
    gravarValores(param(request, 'id'), request.body as ValoresEntrada | null, contextoDaRequisicao(request)),
  );
}
