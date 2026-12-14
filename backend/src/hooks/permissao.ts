import type { FastifyReply, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { auth, type Sessao } from '../config/auth';
import { env } from '../config/env';
import { registrarAcesso } from '../util/log-acesso';
import type { ContextoAuditoria } from '../util/auditoria';
import { ehAdministrador, usuarioPode, type Acao } from '../services/permissoes';

// A consulta de permissão é regra (services/permissoes.ts); aqui ficam só os preHandlers que a usam.
export { ehAdministrador, usuarioPode, type Acao } from '../services/permissoes';

declare module 'fastify' {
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
  // Prazo fixo desde o login (env.SESSAO_HORAS). Vale também para sessões criadas antes da regra (que o
  // banco ainda guarda com 7 dias): passou do prazo, 401 e a tela manda para o login.
  if (sessao && Date.now() - new Date(sessao.session.createdAt).getTime() > env.SESSAO_HORAS * 3_600_000) return null;
  return sessao;
}

/**
 * Senha provisória (04/12/2026): enquanto o usuário não troca a senha criada/redefinida pelo administrador, só passam
 * as rotas da troca (exigirSessao); o resto responde 403 { erro: 'trocar_senha' } e a tela manda para /trocar-senha.
 */
function barrarSenhaProvisoria(sessao: Sessao, reply: FastifyReply): boolean {
  if (!sessao.user.trocarSenha) return false;
  void reply.code(403).send({ erro: 'trocar_senha', mensagem: 'Troque a sua senha provisória para continuar.' });
  return true;
}

/** preHandler: exige sessão válida, mesmo com senha provisória (só as rotas da troca de senha e do menu). */
export async function exigirSessao(request: FastifyRequest, reply: FastifyReply) {
  const sessao = await obterSessao(request);
  if (!sessao) return reply.code(401).send({ erro: 'nao_autenticado' });
  request.sessao = sessao;
}

/** preHandler: exige sessão válida. 401 se não houver; 403 se a senha ainda é provisória. */
export async function exigirLogin(request: FastifyRequest, reply: FastifyReply) {
  const sessao = await obterSessao(request);
  if (!sessao) return reply.code(401).send({ erro: 'nao_autenticado' });
  if (barrarSenhaProvisoria(sessao, reply)) return;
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
    if (!sessao) return reply.code(401).send({ erro: 'nao_autenticado' });
    if (barrarSenhaProvisoria(sessao, reply)) return;

    if (!(await usuarioPode(sessao.user.id, codigoTela, acao))) {
      await registrarAcesso({
        evento: 'acesso_negado',
        usuarioId: sessao.user.id,
        email: sessao.user.email,
        headers: headersWeb(request),
        detalhe: `${codigoTela}:${acao} ${request.method} ${request.url}`,
      });
      return reply.code(403).send({ erro: 'acesso_negado', tela: codigoTela, acao });
    }
    request.sessao = sessao;
  };
}

/** Usuário e IP da requisição, para comUsuario() (auditoria). */
export function contextoDaRequisicao(request: FastifyRequest): ContextoAuditoria {
  if (!request.sessao) throw new Error('contextoDaRequisicao: rota sem exigirLogin/exigirPermissao');
  return { usuarioId: request.sessao.user.id, ip: request.ip };
}

/**
 * preHandler: exige sessão e AO MENOS UMA das ações na tela; senão 403 { erro: "acesso_negado", mensagem }.
 * Para telas que respondem com a própria mensagem (cotação: "incluir OU editar" lança valores).
 * Diferente de exigirPermissao, não grava acesso_negado no log (o comportamento dessas rotas era esse).
 */
export function exigirUmaDas(codigoTela: string, acoes: Acao[], mensagem: string) {
  return async function (request: FastifyRequest, reply: FastifyReply) {
    await exigirLogin(request, reply);
    if (reply.sent) return;
    const usuarioId = request.sessao!.user.id;
    const pode = await Promise.all(acoes.map((a) => usuarioPode(usuarioId, codigoTela, a)));
    if (!pode.some(Boolean)) return reply.code(403).send({ erro: 'acesso_negado', mensagem });
  };
}

/**
 * preHandler: exige sessão e perfil ADMINISTRADOR (acesso.perfil.administrador). Para as liberações extras de um
 * usuário (07/12/2026: "somente pessoas com o perfil de administrador conseguem liberar essas permissões").
 */
export async function exigirAdministrador(request: FastifyRequest, reply: FastifyReply) {
  await exigirLogin(request, reply);
  if (reply.sent) return;
  const sessao = request.sessao!;
  if (await ehAdministrador(sessao.user.id)) return;
  await registrarAcesso({
    evento: 'acesso_negado',
    usuarioId: sessao.user.id,
    email: sessao.user.email,
    headers: headersWeb(request),
    detalhe: `administrador ${request.method} ${request.url}`,
  });
  return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Só o perfil Administrador libera permissões para um usuário.' });
}
