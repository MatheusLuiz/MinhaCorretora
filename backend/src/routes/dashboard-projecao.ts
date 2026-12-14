/**
 * Dashboard de PROJEÇÃO DE RENOVAÇÃO: só HTTP. A regra fica em services/dashboard-projecao.ts.
 *
 *   GET /api/dashboard/projecao            ?ciclo=&verPor=          cards e tabela "Ver por"
 *   GET /api/dashboard/projecao/exportar   ?ciclo=&verPor=&valor=   Excel das apólices a renovar
 *
 * Permissão: dashboard_projecao:visualizar.
 */
import type { FastifyInstance } from 'fastify';
import { exigirPermissao } from '../hooks/permissao';
import { enviarPlanilha } from './respostas';
import { planilhaARenovar, projecao } from '../services/dashboard-projecao';

export async function rotasDashboardProjecao(app: FastifyInstance) {
  const ver = { preHandler: exigirPermissao('dashboard_projecao', 'visualizar') };

  app.get('/api/dashboard/projecao', ver, async (request) => projecao(request.query as { ciclo?: string; verPor?: string }));

  app.get('/api/dashboard/projecao/exportar', ver, async (request, reply) => {
    const p = await planilhaARenovar(request.query as { ciclo?: string; verPor?: string; valor?: string });
    if (!p) return reply.code(400).send({ erro: 'Ciclo inválido.' });
    return enviarPlanilha(reply, { arquivo: p.arquivo, nome: p.nome });
  });
}
