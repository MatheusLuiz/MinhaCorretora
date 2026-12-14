/**
 * Atendimentos e sinistros: só HTTP. A regra fica em services/atendimentos.ts.
 *
 *   GET  /api/atendimentos/opcoes                  assuntos e tipos de sinistro    login
 *   GET  /api/atendimentos                         números + página da lista       atendimento:visualizar
 *   GET  /api/atendimentos/clientes?busca=         cliente para abrir              atendimento:incluir
 *   GET  /api/atendimentos/clientes/:id/produtos   cliente e produtos ativos       atendimento:incluir
 *   GET  /api/atendimentos/:id                     detalhe                         atendimento:visualizar
 *   POST /api/atendimentos                         abre (com sinistro opcional)    atendimento:incluir
 *   POST /api/atendimentos/:id/sinistro            abre o sinistro do atendimento  atendimento:editar
 *   POST /api/atendimentos/:id/andamentos          anotação / nova situação        atendimento:editar
 *
 * Erros previstos: ErroNegocio (400/404/409), respondidos pelo tratador global (hooks/erros.ts).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { contextoDaRequisicao, exigirLogin, exigirPermissao } from '../hooks/permissao';
import {
  abrirAtendimento,
  abrirSinistro,
  buscarClientesParaAtender,
  clienteComProdutos,
  detalheAtendimento,
  listarAtendimentos,
  opcoesAtendimento,
  registrarAndamento,
} from '../services/atendimentos';

const idDe = (request: FastifyRequest) => (request.params as { id: string }).id;
const corpo = (request: FastifyRequest) => (request.body ?? {}) as Record<string, unknown>;

export async function rotasAtendimentos(app: FastifyInstance) {
  app.get('/api/atendimentos/opcoes', { preHandler: exigirLogin }, async () => opcoesAtendimento());

  app.get('/api/atendimentos', { preHandler: exigirPermissao('atendimento', 'visualizar') }, async (request) =>
    listarAtendimentos(request.query as Parameters<typeof listarAtendimentos>[0]),
  );

  app.get('/api/atendimentos/clientes', { preHandler: exigirPermissao('atendimento', 'incluir') }, async (request) =>
    buscarClientesParaAtender((request.query as { busca?: string }).busca),
  );

  app.get('/api/atendimentos/clientes/:id/produtos', { preHandler: exigirPermissao('atendimento', 'incluir') }, async (request) =>
    clienteComProdutos(idDe(request)),
  );

  app.get('/api/atendimentos/:id', { preHandler: exigirPermissao('atendimento', 'visualizar') }, async (request) => detalheAtendimento(idDe(request)));

  app.post('/api/atendimentos', { preHandler: exigirPermissao('atendimento', 'incluir') }, async (request, reply) =>
    reply.code(201).send(await abrirAtendimento(corpo(request), contextoDaRequisicao(request))),
  );

  app.post('/api/atendimentos/:id/sinistro', { preHandler: exigirPermissao('atendimento', 'editar') }, async (request, reply) =>
    reply.code(201).send(await abrirSinistro(idDe(request), request.body, contextoDaRequisicao(request))),
  );

  app.post('/api/atendimentos/:id/andamentos', { preHandler: exigirPermissao('atendimento', 'editar') }, async (request) =>
    registrarAndamento(idDe(request), corpo(request), contextoDaRequisicao(request)),
  );
}
