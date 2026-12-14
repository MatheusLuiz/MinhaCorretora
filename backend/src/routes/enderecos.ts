import type { FastifyInstance } from 'fastify';
import { contextoDaRequisicao, exigirLogin, exigirPermissao } from '../hooks/permissao';
import { alterarControle, listarControles } from '../services/controles';
import { cepParaTela, municipioPorIbge, municipiosDoEstado } from '../services/enderecos';

/**
 * Variáveis de controle e endereços (regra em services/controles.ts e services/enderecos.ts).
 *   GET /api/controles                             lista (logado: o frontend precisa saber se o CEP está ligado)
 *   PUT /api/controles/:chave                      liga/desliga (variavel_controle:editar)
 *   GET /api/enderecos/estados/:id/municipios      municípios de um estado
 *   GET /api/enderecos/ibge/municipio/:codigo      município pelo código IBGE
 *   GET /api/enderecos/cep/:cep?registrar=0        consulta de CEP (0 = não cadastra o logradouro da API)
 * Erros: ErroNegocio/ErroEndereco pelo tratador global; nas consultas externas, falha inesperada = 500 com mensagem.
 */

const CONSULTA = { preHandler: exigirLogin, config: { falha: 'Não foi possível concluir. Tente novamente.' } };

export async function rotasEnderecos(app: FastifyInstance) {
  app.get('/api/controles', { preHandler: exigirLogin }, async () => listarControles());

  app.put('/api/controles/:chave', { preHandler: exigirPermissao('variavel_controle', 'editar') }, async (request) =>
    alterarControle((request.params as { chave: string }).chave, (request.body as { valor?: unknown } | undefined)?.valor, contextoDaRequisicao(request)),
  );

  app.get('/api/enderecos/estados/:id/municipios', { preHandler: exigirLogin }, async (request) =>
    municipiosDoEstado(Number((request.params as { id: string }).id)),
  );

  app.get('/api/enderecos/ibge/municipio/:codigo', CONSULTA, async (request) =>
    municipioPorIbge((request.params as { codigo: string }).codigo, request.sessao!.user.id),
  );

  app.get('/api/enderecos/cep/:cep', CONSULTA, async (request) =>
    cepParaTela((request.params as { cep: string }).cep, contextoDaRequisicao(request), (request.query as { registrar?: string }).registrar !== '0'),
  );
}
