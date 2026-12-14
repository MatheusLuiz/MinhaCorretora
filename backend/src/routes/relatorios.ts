/**
 * Relatórios (menu Relatórios e Financeiro › Parcelas pendentes): só HTTP. A regra fica em services/relatorios.ts.
 *
 *   GET  /api/relatorios/<chave>              a tabela da tela (até 300 linhas), resumo e filtros
 *   GET  /api/relatorios/<chave>/exportar     a planilha .xlsx com todas as linhas
 *   POST /api/financeiro/pendentes/importar   envio do relatório de comissões pendentes do Quiver
 *
 * <chave> = clientes | comissao | pendencias | pendentes; cada um com a permissão (visualizar) da sua tela.
 */
import type { FastifyInstance } from 'fastify';
import { contextoDaRequisicao, exigirPermissao } from '../hooks/permissao';
import { enviarPlanilha } from './respostas';
import { ErroNegocio } from '../util/erros';
import { importarPendentes } from '../services/comissao-pendente';
import { LIMITE_PLANILHA, LIMITE_TELA, paraTela, planilhaDoRelatorio, RELATORIOS, type Q } from '../services/relatorios';

export async function rotasRelatorios(app: FastifyInstance) {
  /**
   * Financeiro › enviar o relatório de comissões PENDENTES do Quiver (RptComissaoPend, CSV ou XLSX).
   * Corpo: { arquivo: { nome, conteudo (base64) }, simular? }. Substitui a carga anterior inteira.
   */
  app.post(
    '/api/financeiro/pendentes/importar',
    { preHandler: exigirPermissao('parcelas_pendentes', 'incluir'), bodyLimit: 60 * 1024 * 1024 },
    async (request) => {
      const corpo = request.body as { arquivo?: { nome?: unknown; conteudo?: unknown }; simular?: unknown } | null;
      const a = corpo?.arquivo;
      if (!a || typeof a.nome !== 'string' || typeof a.conteudo !== 'string') throw new ErroNegocio('Arquivo inválido.');
      return importarPendentes(Buffer.from(a.conteudo, 'base64'), a.nome, request.sessao!.user.id, corpo?.simular === true);
    },
  );

  for (const [chave, r] of Object.entries(RELATORIOS)) {
    app.get(`/api/relatorios/${chave}`, { preHandler: exigirPermissao(r.tela, 'visualizar') }, async (request) =>
      paraTela(await r.gerar(contextoDaRequisicao(request), request.query as Q, LIMITE_TELA)),
    );

    app.get(`/api/relatorios/${chave}/exportar`, { preHandler: exigirPermissao(r.tela, 'visualizar') }, async (request, reply) => {
      const rel = await r.gerar(contextoDaRequisicao(request), request.query as Q, LIMITE_PLANILHA);
      const { arquivo, nome } = planilhaDoRelatorio(rel, r.aba);
      return enviarPlanilha(reply, { arquivo: arquivo, nome: nome });
    });
  }
}
