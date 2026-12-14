import type { FastifyReply } from 'fastify';

/** Envia uma planilha .xlsx para download (sem cache). */
export function enviarPlanilha(reply: FastifyReply, p: { arquivo: Buffer; nome: string }) {
  return reply
    .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('content-disposition', `attachment; filename="${p.nome}"`)
    .header('cache-control', 'no-store')
    .send(p.arquivo);
}
