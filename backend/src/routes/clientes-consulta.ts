/**
 * Buscar cliente e dashboard de produção: só HTTP. A regra fica em services/clientes-consulta.ts e
 * services/dashboard-producao.ts (critérios de produção em services/producao.ts). Só leitura.
 *
 *   GET /api/clientes                     lista (busca, situação, drill do dashboard)   pessoa:visualizar
 *   GET /api/clientes/exportar            a lista em Excel                              pessoa:visualizar
 *   GET /api/dashboard/producao           cards e tabela "Ver por"                      dashboard_producao:visualizar
 *   GET /api/dashboard/producao/exportar  apólices do período/recorte em Excel          dashboard_producao:visualizar
 */
import type { FastifyInstance } from 'fastify';
import { enviarPlanilha } from './respostas';
import { exigirPermissao } from '../hooks/permissao';
import { listarClientes, planilhaClientes, type FiltrosClientes } from '../services/clientes-consulta';
import { dashboardProducao, planilhaProducao } from '../services/dashboard-producao';

export async function rotasClientesConsulta(app: FastifyInstance) {
  app.get('/api/clientes', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request) =>
    listarClientes(request.query as FiltrosClientes & { pagina?: string }),
  );

  app.get('/api/clientes/exportar', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request, reply) =>
    enviarPlanilha(reply, await planilhaClientes(request.query as FiltrosClientes & { nome?: string })),
  );

  app.get('/api/dashboard/producao/exportar', { preHandler: exigirPermissao('dashboard_producao', 'visualizar') }, async (request, reply) => {
    const p = await planilhaProducao(request.query as { periodo?: string; recorte?: string; data?: string; produto?: string; ramo?: string });
    return p ? enviarPlanilha(reply, p) : reply.code(400).send({ erro: 'Período inválido.' });
  });

  app.get('/api/dashboard/producao', { preHandler: exigirPermissao('dashboard_producao', 'visualizar') }, async (request) =>
    dashboardProducao(request.query as { verPor?: string; periodo?: string; recorte?: string; data?: string; produto?: string; ramo?: string }),
  );
}
