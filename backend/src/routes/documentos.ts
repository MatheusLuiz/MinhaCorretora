import type { FastifyInstance } from 'fastify';
import { testarIntegracao } from '../integrations/cotadores';
import { consultarDocumento, type TipoDocumento } from '../integrations/documentos';
import { chamarIntegracao, chaveConfigurada, integracaoPorId, mascarar, urlConsulta } from '../integrations/api-externa';
import { exigirLogin, exigirPermissao } from '../hooks/permissao';

export async function rotasDocumentos(app: FastifyInstance) {
  /**
   * Consulta de CPF/CNPJ (dígitos -> controle -> cache -> APIs).
   * GET /api/documentos/cpf/52998224725   ?forcar=1 ignora o cache
   */
  app.get('/api/documentos/:tipo/:documento', { preHandler: exigirLogin }, async (request, reply) => {
    const { tipo, documento } = request.params as { tipo: string; documento: string };
    const t = tipo.toUpperCase();
    if (t !== 'CPF' && t !== 'CNPJ')
      return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Use /api/documentos/cpf/... ou /api/documentos/cnpj/...' });
    const forcar = (request.query as { forcar?: string }).forcar === '1';
    return consultarDocumento(t as TipoDocumento, documento, { usuarioId: request.sessao!.user.id, forcar });
  });

  /**
   * Teste de UMA integração (Configurações › Integrações › Testar).
   * Chama exatamente aquela API (ignora prioridade, cache e variáveis de
   * controle) e devolve a resposta crua. Registra em integracao_log.
   * A chave nunca volta: só se a variável de ambiente está preenchida.
   */
  app.post('/api/integracoes/:id/testar', { preHandler: exigirPermissao('integracao', 'editar') }, async (request, reply) => {
    const integ = await integracaoPorId(Number((request.params as { id: string }).id));
    if (!integ) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Integração não encontrada.' });
    if (!integ.base_url) return reply.code(400).send({ erro: 'invalido', mensagem: 'Esta integração não tem URL base.' });

    // Seguradora (24/11/2026): testa a autenticação/URL pelo cotador dela, sem cotar.
    if (integ.tipo === 'SEGURADORA') {
      const inicio = Date.now();
      const t = await testarIntegracao(integ.id, request.sessao!.user.id);
      return {
        integracao: integ.codigo,
        url: integ.base_url,
        variavelAmbiente: integ.variavel_ambiente ? `${integ.variavel_ambiente}_*` : null,
        chaveConfigurada: !t.mensagem.startsWith('Faltam no .env'),
        chaveEnviada: false,
        status: t.ok ? 200 : null,
        duracaoMs: Date.now() - inicio,
        erro: t.ok ? null : t.mensagem,
        resposta: { mensagem: t.mensagem },
      };
    }

    const bruto = String((request.body as { valor?: unknown } | undefined)?.valor ?? '').trim();
    const valor = integ.tipo === 'CNPJ' ? bruto.replace(/[^0-9A-Za-z]/g, '').toUpperCase() : bruto.replace(/\D/g, '');
    if (!valor) return reply.code(400).send({ erro: 'invalido', mensagem: 'Informe o valor para testar.' });

    const url = urlConsulta(integ, valor);
    const paraLog = integ.tipo === 'CPF' || integ.tipo === 'CNPJ' ? { teste: true, documento: mascarar(valor) } : { teste: true, valor };
    const r = await chamarIntegracao(integ, url, paraLog, request.sessao!.user.id);
    return {
      integracao: integ.codigo,
      url,
      variavelAmbiente: integ.variavel_ambiente,
      chaveConfigurada: chaveConfigurada(integ),
      chaveEnviada: r.chaveEnviada,
      status: r.status,
      duracaoMs: r.duracaoMs,
      erro: r.erro,
      resposta: r.corpo,
    };
  });
}
