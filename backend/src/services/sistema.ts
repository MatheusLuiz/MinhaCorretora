import { prisma } from '../config/prisma';
import { ErroNegocio } from '../util/erros';

/** Saúde da API e do banco. */
export async function saude() {
  await prisma.$queryRaw`SELECT 1`;
  return { ok: true, banco: 'ok', hora: new Date().toISOString() };
}

/** Telas e permissões do usuário logado (para o frontend montar o menu). */
export async function permissoesDoUsuario(u: { id: string; name: string; email: string; trocarSenha?: boolean | null }) {
  const [linhas, prefs, atalhos] = await Promise.all([
    prisma.vw_usuario_permissao.findMany({ where: { usuario_id: u.id }, orderBy: [{ ordem: 'asc' }, { tela: 'asc' }] }),
    prisma.user.findUnique({ where: { id: u.id }, select: { tema: true, perfil: { select: { administrador: true, ativo: true } } } }),
    prisma.usuario_atalho.findMany({ where: { usuario_id: u.id }, orderBy: { criado_em: 'asc' }, select: { para: true } }),
  ]);
  return {
    usuario: { id: u.id, nome: u.name, email: u.email, tema: prefs?.tema ?? null, trocarSenha: u.trocarSenha === true },
    perfil: linhas[0]?.perfil ?? null,
    /** Perfil administrador: só ele libera excluir e permissões extras para um usuário (07/12/2026). */
    administrador: prefs?.perfil?.ativo === true && prefs.perfil.administrador,
    setor: linhas[0]?.setor ?? null,
    /** Rotas marcadas com estrela no menu: os atalhos do Início, na ordem em que foram marcadas (09/12/2026). */
    atalhos: atalhos.map((a) => a.para),
    telas: linhas.map((l) => ({
      codigo: l.tela_codigo,
      nome: l.tela,
      rota: l.rota,
      grupo: l.grupo,
      visualizar: l.pode_visualizar,
      incluir: l.pode_incluir,
      editar: l.pode_editar,
      excluir: l.pode_excluir,
    })),
  };
}

export const gruposCliente = () => prisma.grupo_cliente.findMany({ orderBy: { id: 'asc' }, select: { id: true, nome: true } });

/** Tema da tela como preferência do usuário (04/12/2026): vale em qualquer computador em que ele entrar. */
export const TEMAS = ['claro', 'escuro', 'rosa'] as const;
export async function gravarTemaDoUsuario(usuarioId: string, tema: unknown) {
  if (!(TEMAS as readonly unknown[]).includes(tema)) throw new ErroNegocio('Tema inválido.');
  await prisma.user.update({ where: { id: usuarioId }, data: { tema: tema as string } });
  return { tema };
}

/**
 * Atalho do Início (usuário, 09/12/2026: estrela no menu lateral, salvo no banco): marca ou desmarca a rota da tela
 * para o usuário logado. Quais rotas têm estrela e a permissão de cada uma ficam no frontend (o Início só mostra
 * atalho de tela que o perfil pode ver).
 */
export async function gravarAtalhoDoUsuario(usuarioId: string, para: unknown, marcado: unknown) {
  if (typeof para !== 'string' || !/^\/[a-z0-9/-]{0,118}$/.test(para)) throw new ErroNegocio('Atalho inválido.');
  if (marcado === true) {
    await prisma.usuario_atalho.upsert({
      where: { usuario_id_para: { usuario_id: usuarioId, para } },
      create: { usuario_id: usuarioId, para },
      update: {},
    });
  } else {
    await prisma.usuario_atalho.deleteMany({ where: { usuario_id: usuarioId, para } });
  }
  const atalhos = await prisma.usuario_atalho.findMany({ where: { usuario_id: usuarioId }, orderBy: { criado_em: 'asc' }, select: { para: true } });
  return { atalhos: atalhos.map((a) => a.para) };
}
