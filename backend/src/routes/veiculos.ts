/**
 * Veículo da cotação de Auto: só HTTP. A regra fica em services/veiculos.ts (FIPE, placa/chassi) e
 * services/cotacao-auto.ts (dados de veículo e perfil gravados na cotação).
 *
 *   GET /api/veiculos/fipe/marcas?tipo=carros
 *   GET /api/veiculos/fipe/modelos?tipo&marca
 *   GET /api/veiculos/fipe/anos?tipo&marca&modelo
 *   GET /api/veiculos/fipe/valor?tipo&marca&modelo&ano
 *   GET /api/veiculos/consulta?placa=ABC1D23 | ?chassi=...
 *   GET /api/cotacoes/:id/auto      PUT /api/cotacoes/:id/auto
 *
 * Permissão na tela "cotacao": visualizar para ler; incluir OU editar para gravar.
 * Erros: ErroVeiculo/ErroAuto e erros do banco são respondidos pelo tratador global (hooks/erros.ts).
 */
import type { FastifyInstance } from 'fastify';
import { contextoDaRequisicao, exigirUmaDas } from '../hooks/permissao';
import { consultarParaTela, fipeAnos, fipeMarcas, fipeModelos, fipeValor } from '../services/veiculos';
import { dadosAutoDaCotacao, gravarAutoDaCotacao } from '../services/cotacao-auto';

const config = { entidade: 'dados do veículo', falha: 'Não foi possível concluir. Tente novamente.' };
const VER = { preHandler: exigirUmaDas('cotacao', ['visualizar'], 'Seu perfil não tem permissão para ver cotações.') };
const EDITAR = { preHandler: exigirUmaDas('cotacao', ['incluir', 'editar'], 'Seu perfil não tem permissão para editar cotações.'), config };

/** Rota GET de consulta de veículo: chama o serviço com a query e o usuário. */
function leitura(app: FastifyInstance, url: string, servico: (q: Record<string, string>, usuarioId: string) => Promise<unknown>) {
  app.get(url, { ...VER, config }, async (request) => servico(request.query as Record<string, string>, request.sessao!.user.id));
}

export async function rotasVeiculos(app: FastifyInstance) {
  leitura(app, '/api/veiculos/fipe/marcas', fipeMarcas);
  leitura(app, '/api/veiculos/fipe/modelos', fipeModelos);
  leitura(app, '/api/veiculos/fipe/anos', fipeAnos);
  leitura(app, '/api/veiculos/fipe/valor', fipeValor);
  leitura(app, '/api/veiculos/consulta', consultarParaTela);

  app.get('/api/cotacoes/:id/auto', VER, async (request, reply) => {
    const d = await dadosAutoDaCotacao((request.params as { id: string }).id);
    return d ?? reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cotação não encontrada.' });
  });

  app.put('/api/cotacoes/:id/auto', EDITAR, async (request) =>
    gravarAutoDaCotacao((request.params as { id: string }).id, (request.body ?? {}) as Record<string, unknown>, contextoDaRequisicao(request)),
  );
}
