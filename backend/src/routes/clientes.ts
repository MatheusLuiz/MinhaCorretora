/**
 * Cadastro de cliente (tela "pessoa"): só HTTP. A regra fica em services/clientes.ts.
 *
 *   GET   /api/clientes/opcoes                         listas da modal
 *   GET   /api/clientes/documento/:documento           já é cliente? + consulta CPF/CNPJ
 *   POST  /api/clientes                                cadastra
 *   GET   /api/clientes/:id                            cliente completo (modal)
 *   PUT   /api/clientes/:id                            altera
 *   POST  /api/clientes/:id/ocorrencias                ocorrência (cliente Especial)
 *   PATCH /api/clientes/:id/ocorrencias/:ocorrenciaId  altera / encerra ocorrência
 *   GET   /api/clientes/:id/ficha                      apólices, atendimentos, cotações
 *   GET   /api/clientes/:id/financeiro                 parcelas e comissões pagas
 *   POST  /api/clientes/:id/atendimentos               registra atendimento na ficha
 *
 * Erros: ErroCliente e erros do banco são respondidos pelo tratador global (hooks/erros.ts).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { contextoDaRequisicao, exigirLogin, exigirPermissao } from '../hooks/permissao';
import {
  alterarOcorrencia,
  atualizarCliente,
  carregarCliente,
  criarCliente,
  opcoesDoCadastro,
  registrarOcorrencia,
  verificarDocumento,
  type ClienteEntrada,
} from '../services/clientes';
import { fichaDoClienteExistente, financeiroDoCliente, registrarAtendimentoNaFicha } from '../services/cliente-ficha';

/** Gravações: erro do banco traduzido; CPF/CNPJ repetido com mensagem própria; falha inesperada com a mensagem. */
const GRAVA = {
  entidade: 'cliente',
  duplicado: { padrao: /cpf_cnpj/, mensagem: 'Já existe um cliente com este CPF/CNPJ.' },
  falha: 'Não foi possível salvar o cliente. Tente novamente.',
};

const idDe = (request: FastifyRequest) => Number((request.params as { id: string }).id);
const corpo = (request: FastifyRequest) => (request.body ?? {}) as object;

export async function rotasClientes(app: FastifyInstance) {
  app.get('/api/clientes/opcoes', { preHandler: exigirLogin }, async (request) => opcoesDoCadastro(request.sessao!.user.id));

  app.get('/api/clientes/documento/:documento', { preHandler: exigirPermissao('pessoa', 'incluir') }, async (request) =>
    verificarDocumento((request.params as { documento: string }).documento, request.sessao!.user.id),
  );

  app.post('/api/clientes', { preHandler: exigirPermissao('pessoa', 'incluir'), config: GRAVA }, async (request, reply) =>
    reply.code(201).send(await criarCliente(corpo(request) as ClienteEntrada, contextoDaRequisicao(request))),
  );

  app.get('/api/clientes/:id', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request, reply) => {
    const c = await carregarCliente(idDe(request));
    return c ?? reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cliente não encontrado.' });
  });

  app.put('/api/clientes/:id', { preHandler: exigirPermissao('pessoa', 'editar'), config: GRAVA }, async (request) =>
    atualizarCliente(idDe(request), corpo(request) as ClienteEntrada, contextoDaRequisicao(request)),
  );

  app.post('/api/clientes/:id/ocorrencias', { preHandler: exigirPermissao('pessoa', 'editar'), config: GRAVA }, async (request, reply) =>
    reply.code(201).send(await registrarOcorrencia(idDe(request), corpo(request), contextoDaRequisicao(request))),
  );

  app.patch('/api/clientes/:id/ocorrencias/:ocorrenciaId', { preHandler: exigirPermissao('pessoa', 'editar'), config: GRAVA }, async (request) =>
    alterarOcorrencia(idDe(request), Number((request.params as { ocorrenciaId: string }).ocorrenciaId), corpo(request), contextoDaRequisicao(request)),
  );

  app.get('/api/clientes/:id/ficha', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request) => fichaDoClienteExistente(idDe(request)));

  app.get('/api/clientes/:id/financeiro', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request) => financeiroDoCliente(idDe(request)));

  app.post('/api/clientes/:id/atendimentos', { preHandler: exigirPermissao('pessoa', 'editar'), config: GRAVA }, async (request, reply) =>
    reply.code(201).send(await registrarAtendimentoNaFicha(idDe(request), corpo(request), contextoDaRequisicao(request))),
  );
}
