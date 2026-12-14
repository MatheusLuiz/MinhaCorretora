/**
 * Dashboard COMPARATIVO (ciclo × ciclo anterior): só HTTP. A regra fica em services/dashboard-comparativo.ts.
 *
 *   GET /api/dashboard/comparativo                ?periodo=AAAA[-MM]&ramo=&grupo=  cards e gráficos
 *   GET /api/dashboard/comparativo/sem-comissao   ?periodo=                    Excel das apólices sem comissão
 *   GET /api/dashboard/comparativo/excel          mesmos filtros da tela     Excel do comparativo
 *
 * Permissão: dashboard_comparativo:visualizar.
 */
import type { FastifyInstance } from 'fastify';
import { enviarPlanilha } from './respostas';
import { exigirPermissao } from '../hooks/permissao';
import { comparativo, planilhaComparativo, planilhaSemComissao, type FiltrosComparativo } from '../services/dashboard-comparativo';

export async function rotasDashboardComparativo(app: FastifyInstance) {
  const ver = { preHandler: exigirPermissao('dashboard_comparativo', 'visualizar') };

  app.get('/api/dashboard/comparativo', ver, async (request) => comparativo(request.query as FiltrosComparativo));

  app.get('/api/dashboard/comparativo/sem-comissao', ver, async (request, reply) =>
    enviarPlanilha(reply, await planilhaSemComissao(request.query as { periodo?: string })),
  );

  app.get('/api/dashboard/comparativo/excel', ver, async (request, reply) =>
    enviarPlanilha(reply, await planilhaComparativo(request.query as Record<string, string | undefined>)),
  );
}
