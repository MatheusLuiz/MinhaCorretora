import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';

export type ContextoAuditoria = {
  /** id do usuário do Better Auth (auth.user.id) */
  usuarioId: string;
  /** IP de quem fez a requisição (opcional) */
  ip?: string | null;
};

/**
 * Executa operações de banco registrando QUEM fez, para a auditoria.
 *
 * Abre uma transação, grava app.usuario_id e app.ip com
 * set_config(..., true) — equivalente a SET LOCAL, mas aceita parâmetro
 * e vale só até o fim desta transação (não vaza para outra requisição
 * que reutilize a mesma conexão do pool). As triggers de auditoria leem
 * esses valores com current_setting('app.usuario_id', true).
 *
 * Toda escrita em tabela auditada deve passar por aqui; sem isso o log
 * fica com usuario_id vazio. Numa rota protegida:
 *
 *   await comUsuario(contextoDaRequisicao(request), (tx) =>
 *     tx.pessoa.update({ where: { id }, data: { nome } }),
 *   );
 */
export async function comUsuario<T>(
  contexto: ContextoAuditoria,
  operacoes: (tx: Prisma.TransactionClient) => Promise<T>,
  opcoes?: { timeout?: number; maxWait?: number },
): Promise<T> {
  if (!contexto.usuarioId) throw new Error('comUsuario: usuarioId obrigatório');

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.usuario_id', ${contexto.usuarioId}, true),
                                set_config('app.ip', ${contexto.ip ?? ''}, true)`;
    return operacoes(tx);
  }, opcoes);
}
