/**
 * Dashboard COMISSÃO SEM VÍNCULO: só HTTP. A regra fica em services/dashboard-sem-vinculo.ts.
 *
 *   GET /api/dashboard/sem-vinculo          ?ciclo=&seguradora=   cards, por seguradora, por mês e apólices
 *   GET /api/dashboard/sem-vinculo/excel    mesmos filtros        Excel de todas as apólices sem vínculo
 *
 * Permissão: dashboard_sem_vinculo:visualizar.
 */
import type { FastifyInstance } from 'fastify';
import { enviarPlanilha } from './respostas';
import { exigirPermissao } from '../hooks/permissao';
import { planilhaSemVinculo, semVinculo, type FiltrosSemVinculo } from '../services/dashboard-sem-vinculo';

export async function rotasDashboardSemVinculo(app: FastifyInstance) {
  const ver = { preHandler: exigirPermissao('dashboard_sem_vinculo', 'visualizar') };

  app.get('/api/dashboard/sem-vinculo', ver, async (request) => semVinculo(request.query as FiltrosSemVinculo));

  app.get('/api/dashboard/sem-vinculo/excel', ver, async (request, reply) =>
    enviarPlanilha(reply, await planilhaSemVinculo(request.query as FiltrosSemVinculo)),
  );
}
