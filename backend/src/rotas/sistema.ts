import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma";
import { exigirLogin, exigirPermissao } from "../lib/permissao";

export async function rotasSistema(app: FastifyInstance) {
  /** Saúde da API e do banco (sem login). */
  app.get("/api/saude", async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, banco: "ok", hora: new Date().toISOString() };
  });

  /** Telas e permissões do usuário logado (para o frontend montar o menu). */
  app.get("/api/permissoes/minhas", { preHandler: exigirLogin }, async (request) => {
    const linhas = await prisma.vw_usuario_permissao.findMany({
      where: { usuario_id: request.sessao!.user.id },
      orderBy: { tela: "asc" },
    });
    return {
      usuario: { id: request.sessao!.user.id, nome: request.sessao!.user.name, email: request.sessao!.user.email },
      perfil: linhas[0]?.perfil ?? null,
      setor: linhas[0]?.setor ?? null,
      telas: linhas.map((l) => ({
        codigo: l.tela_codigo,
        nome: l.tela,
        rota: l.rota,
        visualizar: l.pode_visualizar,
        incluir: l.pode_incluir,
        editar: l.pode_editar,
        excluir: l.pode_excluir,
      })),
    };
  });

  /** Exemplo de rota protegida por permissão de tela. */
  app.get(
    "/api/grupos-cliente",
    { preHandler: exigirPermissao("grupo_cliente", "visualizar") },
    async () => prisma.grupo_cliente.findMany({ orderBy: { id: "asc" }, select: { id: true, nome: true } }),
  );
}
