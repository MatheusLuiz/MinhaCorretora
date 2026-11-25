import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../lib/prisma';
import { comUsuario } from '../lib/auditoria';
import { traduzirErroBanco } from '../lib/erros-banco';
import { contextoDaRequisicao, exigirPermissao } from '../lib/permissao';
import { criarUsuario, definirSenha, ErroSenha, validarSenha } from '../lib/usuarios';

/**
 * Configurações › Acessos › Usuários (tela "usuario").
 * Regras de segurança:
 *  - ninguém desabilita, exclui ou troca o perfil de si mesmo (evita se trancar fora);
 *  - desabilitar encerra as sessões abertas do usuário na hora;
 *  - a senha nunca volta para a tela (só o hash fica em auth.account).
 */

class ErroValidacao extends Error {}

function texto(v: unknown, rotulo: string, max: number, obrigatorio = true): string | null {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (!t) {
    if (obrigatorio) throw new ErroValidacao(`Preencha "${rotulo}".`);
    return null;
  }
  if (t.length > max) throw new ErroValidacao(`"${rotulo}" pode ter no máximo ${max} caracteres.`);
  return t;
}

function email(v: unknown): string {
  const e = texto(v, 'E-mail', 254)!.toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new ErroValidacao('E-mail inválido.');
  return e;
}

function idOpcional(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErroValidacao('Seleção inválida.');
  return n;
}

function responder(reply: FastifyReply, request: FastifyRequest, erro: unknown) {
  if (erro instanceof ErroValidacao || erro instanceof ErroSenha) {
    return reply.code(400).send({ erro: 'invalido', mensagem: erro.message });
  }
  const t = traduzirErroBanco(erro, 'usuário');
  if (t) return reply.code(t.status).send(t.corpo);
  request.log.error({ err: erro }, 'falha em usuários');
  return reply.code(500).send({ erro: 'interno', mensagem: 'Não foi possível concluir. Tente novamente.' });
}

const idParam = (request: FastifyRequest) => (request.params as { id: string }).id;

function proibirSiMesmo(request: FastifyRequest, acao: string) {
  if (idParam(request) === request.sessao!.user.id) throw new ErroValidacao(`Você não pode ${acao} o seu próprio usuário.`);
}

export async function rotasUsuarios(app: FastifyInstance) {
  app.get('/api/usuarios', { preHandler: exigirPermissao('usuario', 'visualizar') }, async (request) => {
    const q = request.query as { busca?: string; situacao?: string };
    const where: Record<string, unknown> = {};
    if (q.situacao === 'ativos') where.ativo = true;
    if (q.situacao === 'desabilitados') where.ativo = false;
    const busca = q.busca?.trim();
    if (busca) where.OR = [{ name: { contains: busca, mode: 'insensitive' } }, { email: { contains: busca, mode: 'insensitive' } }];

    const usuarios = await prisma.user.findMany({
      where,
      orderBy: { name: 'asc' },
      select: {
        id: true, name: true, email: true, ativo: true, perfilId: true, setorId: true, createdAt: true,
        perfil: { select: { nome: true } },
        setor: { select: { nome: true } },
      },
    });
    return {
      eu: request.sessao!.user.id,
      itens: usuarios.map((u) => ({
        id: u.id, nome: u.name, email: u.email, ativo: u.ativo, perfilId: u.perfilId, setorId: u.setorId, criadoEm: u.createdAt,
        perfil: u.perfil?.nome ?? null, setor: u.setor?.nome ?? null,
      })),
    };
  });

  app.post('/api/usuarios', { preHandler: exigirPermissao('usuario', 'incluir') }, async (request, reply) => {
    try {
      const b = (request.body ?? {}) as Record<string, unknown>;
      const dados = {
        nome: texto(b.nome, 'Nome', 120)!,
        email: email(b.email),
        senha: validarSenha(b.senha),
        perfilId: idOpcional(b.perfilId),
        setorId: idOpcional(b.setorId),
      };
      const u = await comUsuario(contextoDaRequisicao(request), (tx) => criarUsuario(tx, dados));
      return reply.code(201).send({ id: u.id });
    } catch (erro) {
      return responder(reply, request, erro);
    }
  });

  app.put('/api/usuarios/:id', { preHandler: exigirPermissao('usuario', 'editar') }, async (request, reply) => {
    try {
      const b = (request.body ?? {}) as Record<string, unknown>;
      const dados = { name: texto(b.nome, 'Nome', 120)!, email: email(b.email), perfilId: idOpcional(b.perfilId), setorId: idOpcional(b.setorId) };
      const id = idParam(request);
      if (id === request.sessao!.user.id && dados.perfilId !== (request.sessao!.user.perfilId ?? null)) {
        throw new ErroValidacao('Você não pode trocar o seu próprio perfil.');
      }
      await comUsuario(contextoDaRequisicao(request), (tx) => tx.user.update({ where: { id }, data: dados }));
      return { ok: true };
    } catch (erro) {
      return responder(reply, request, erro);
    }
  });

  app.patch('/api/usuarios/:id/ativo', { preHandler: exigirPermissao('usuario', 'editar') }, async (request, reply) => {
    try {
      const ativo = (request.body as { ativo?: unknown } | undefined)?.ativo === true;
      if (!ativo) proibirSiMesmo(request, 'desabilitar');
      const id = idParam(request);
      await comUsuario(contextoDaRequisicao(request), async (tx) => {
        await tx.user.update({ where: { id }, data: { ativo } });
        if (!ativo) await tx.session.deleteMany({ where: { userId: id } }); // sai de todas as sessões
      });
      return { ok: true };
    } catch (erro) {
      return responder(reply, request, erro);
    }
  });

  app.post('/api/usuarios/:id/senha', { preHandler: exigirPermissao('usuario', 'editar') }, async (request, reply) => {
    try {
      const senha = validarSenha((request.body as { senha?: unknown } | undefined)?.senha);
      const id = idParam(request);
      await comUsuario(contextoDaRequisicao(request), async (tx) => {
        const existe = await tx.user.findUnique({ where: { id }, select: { id: true } });
        if (!existe) throw Object.assign(new Error('não encontrado'), { code: 'P2025' });
        await definirSenha(tx, id, senha);
        // Senha redefinida por outra pessoa: derruba as sessões antigas desse usuário.
        if (id !== request.sessao!.user.id) await tx.session.deleteMany({ where: { userId: id } });
      });
      return { ok: true };
    } catch (erro) {
      return responder(reply, request, erro);
    }
  });

  app.delete('/api/usuarios/:id', { preHandler: exigirPermissao('usuario', 'excluir') }, async (request, reply) => {
    try {
      proibirSiMesmo(request, 'excluir');
      const id = idParam(request);
      // Sessões e conta de senha caem junto (ON DELETE CASCADE). Com apólices/cotações, o banco bloqueia (em uso).
      await comUsuario(contextoDaRequisicao(request), (tx) => tx.user.delete({ where: { id } }));
      return reply.code(204).send();
    } catch (erro) {
      return responder(reply, request, erro);
    }
  });
}
