import { prisma } from '../config/prisma';

/** Ações de uma tela (acesso.permissao). */
export type Acao = 'visualizar' | 'incluir' | 'editar' | 'excluir';

/** O usuário pode fazer `acao` na tela `codigoTela`? (função acesso.fn_usuario_pode do banco: perfil + extras do usuário) */
export async function usuarioPode(usuarioId: string, codigoTela: string, acao: Acao): Promise<boolean> {
  const [linha] = await prisma.$queryRaw<{ pode: boolean }[]>`
    SELECT acesso.fn_usuario_pode(${usuarioId}, ${codigoTela}, ${acao}) AS pode`;
  return linha?.pode === true;
}

/**
 * O usuário tem perfil ADMINISTRADOR (acesso.perfil.administrador, ativo)? Só ele libera excluir e concede liberações extras
 * a usuários (usuário, 07/12/2026).
 */
export async function ehAdministrador(usuarioId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: usuarioId }, select: { ativo: true, perfil: { select: { administrador: true, ativo: true } } } });
  return u?.ativo === true && u.perfil?.ativo === true && u.perfil.administrador === true;
}
