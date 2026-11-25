import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { comUsuario } from '../lib/auditoria';
import { contextoDaRequisicao, exigirPermissao } from '../lib/permissao';

/**
 * Configurações › Acessos › Perfis e permissões: a matriz perfil × tela.
 * (O cadastro do perfil em si — nome, descrição, ativo — é o motor genérico, recurso "perfis".)
 *
 * Regras:
 *  - incluir/editar/excluir implicam visualizar (marcado sozinho);
 *  - no SEU próprio perfil não dá para tirar "ver" e "editar" de Perfis e permissões
 *    (você se trancaria fora desta tela).
 */
export async function rotasPerfis(app: FastifyInstance) {
  app.get('/api/perfis/:id/permissoes', { preHandler: exigirPermissao('perfil', 'visualizar') }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const perfil = await prisma.perfil.findUnique({ where: { id }, select: { id: true, nome: true } });
    if (!perfil) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Perfil não encontrado.' });

    const telas = await prisma.tela.findMany({
      orderBy: { nome: 'asc' },
      select: { id: true, codigo: true, nome: true, rota: true, permissoes: { where: { perfil_id: id } } },
    });
    return {
      perfil,
      telas: telas.map((t) => {
        const p = t.permissoes[0];
        return {
          telaId: t.id, codigo: t.codigo, nome: t.nome, configuracao: t.rota === null,
          visualizar: p?.pode_visualizar ?? false, incluir: p?.pode_incluir ?? false, editar: p?.pode_editar ?? false, excluir: p?.pode_excluir ?? false,
        };
      }),
    };
  });

  app.put('/api/perfis/:id/permissoes', { preHandler: exigirPermissao('perfil', 'editar') }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const lista = ((request.body as { permissoes?: unknown } | undefined)?.permissoes ?? []) as Record<string, unknown>[];
    if (!Array.isArray(lista)) return reply.code(400).send({ erro: 'invalido', mensagem: 'Lista de permissões inválida.' });

    const normalizadas = lista
      .map((p) => {
        const incluir = p.incluir === true, editar = p.editar === true, excluir = p.excluir === true;
        return { telaId: Number(p.telaId), visualizar: p.visualizar === true || incluir || editar || excluir, incluir, editar, excluir };
      })
      .filter((p) => Number.isInteger(p.telaId) && p.telaId > 0);

    // Trava contra se trancar fora.
    if (id === request.sessao!.user.perfilId) {
      const telaPerfil = await prisma.tela.findUnique({ where: { codigo: 'perfil' }, select: { id: true } });
      const minha = normalizadas.find((p) => p.telaId === telaPerfil?.id);
      if (minha && (!minha.visualizar || !minha.editar)) {
        return reply.code(400).send({
          erro: 'regra',
          mensagem: 'Este é o seu perfil: ele precisa continuar podendo ver e editar "Perfis e permissões", senão você perde acesso a esta tela.',
        });
      }
    }

    const perfil = await prisma.perfil.findUnique({ where: { id }, select: { id: true } });
    if (!perfil) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Perfil não encontrado.' });

    await comUsuario(contextoDaRequisicao(request), async (tx) => {
      for (const p of normalizadas) {
        const valores = { pode_visualizar: p.visualizar, pode_incluir: p.incluir, pode_editar: p.editar, pode_excluir: p.excluir };
        await tx.perfil_tela_permissao.upsert({
          where: { perfil_id_tela_id: { perfil_id: id, tela_id: p.telaId } },
          create: { perfil_id: id, tela_id: p.telaId, ...valores },
          update: valores,
        });
      }
    });
    return { ok: true };
  });
}
