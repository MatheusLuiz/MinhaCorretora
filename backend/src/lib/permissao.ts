import type { FastifyReply, FastifyRequest } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { auth, type Sessao } from "./auth";
import { prisma } from "./prisma";
import { registrarAcesso } from "./log-acesso";
import type { ContextoAuditoria } from "./auditoria";

export type Acao = "visualizar" | "incluir" | "editar" | "excluir";

declare module "fastify" {
  interface FastifyRequest {
    /** Preenchida por exigirLogin/exigirPermissao */
    sessao?: Sessao;
  }
}

/** Cabeçalhos da requisição no formato Web (Headers), para Better Auth e logs. */
export function headersWeb(request: FastifyRequest): Headers {
  return fromNodeHeaders(request.headers);
}

export async function obterSessao(request: FastifyRequest): Promise<Sessao | null> {
  const sessao = await auth.api.getSession({ headers: headersWeb(request) });
  // Desabilitar já apaga as sessões; isto cobre a janela entre uma coisa e outra.
  if (sessao && sessao.user.ativo === false) return null;
  return sessao;
}

/** Consulta acesso.fn_usuario_pode no banco. */
export async function usuarioPode(usuarioId: string, codigoTela: string, acao: Acao): Promise<boolean> {
  const [linha] = await prisma.$queryRaw<{ pode: boolean }[]>`
    SELECT acesso.fn_usuario_pode(${usuarioId}, ${codigoTela}, ${acao}) AS pode`;
  return linha?.pode === true;
}

/** preHandler: exige sessão válida. 401 se não houver. */
export async function exigirLogin(request: FastifyRequest, reply: FastifyReply) {
  const sessao = await obterSessao(request);
  if (!sessao) return reply.code(401).send({ erro: "nao_autenticado" });
  request.sessao = sessao;
}

/**
 * preHandler: exige sessão E permissão na tela. Uso:
 *
 *   app.get("/api/pessoas", { preHandler: exigirPermissao("pessoa", "visualizar") }, handler)
 *
 * 401 sem sessão; 403 sem permissão (e grava "acesso_negado" em auditoria.log_acesso).
 */
export function exigirPermissao(codigoTela: string, acao: Acao) {
  return async function (request: FastifyRequest, reply: FastifyReply) {
    const sessao = await obterSessao(request);
    if (!sessao) return reply.code(401).send({ erro: "nao_autenticado" });

    if (!(await usuarioPode(sessao.user.id, codigoTela, acao))) {
      await registrarAcesso({
        evento: "acesso_negado",
        usuarioId: sessao.user.id,
        email: sessao.user.email,
        headers: headersWeb(request),
        detalhe: `${codigoTela}:${acao} ${request.method} ${request.url}`,
      });
      return reply.code(403).send({ erro: "acesso_negado", tela: codigoTela, acao });
    }
    request.sessao = sessao;
  };
}

/** Usuário e IP da requisição, para comUsuario() (auditoria). */
export function contextoDaRequisicao(request: FastifyRequest): ContextoAuditoria {
  if (!request.sessao) throw new Error("contextoDaRequisicao: rota sem exigirLogin/exigirPermissao");
  return { usuarioId: request.sessao.user.id, ip: request.ip };
}
