import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';
import { normalizarLinha, ORDEM_ARVORE } from './perfis';

/**
 * Configurações › Acessos › Usuários › aba Permissões (usuário, 07/12/2026: "fica no perfil. porém no usuário é possível
 * liberar certas permissões somente para ele que no perfil dele não tenha. Somente pessoas com o perfil de
 * administrador conseguem liberar essas permissões").
 *
 * A base é o perfil (só leitura aqui); o usuário ganha liberações EXTRAS (acesso.usuario_tela_permissao), que somam ao
 * perfil — inclusive excluir, que só o administrador libera. Quem chama: só administrador (exigirAdministrador).
 */

const naoEncontrado = () => new ErroNegocio('Usuário não encontrado.', 404);

export async function matrizDoUsuario(id: string) {
  const usuario = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, perfilId: true, perfil: { select: { nome: true, ativo: true } } },
  });
  if (!usuario) throw naoEncontrado();
  const perfilId = usuario.perfil?.ativo ? usuario.perfilId : null;

  const telas = await prisma.tela.findMany({
    orderBy: ORDEM_ARVORE,
    select: {
      id: true,
      codigo: true,
      nome: true,
      grupo: true,
      permissoes: { where: { perfil_id: perfilId ?? -1 } },
      extras: { where: { usuario_id: id } },
    },
  });

  return {
    usuario: { id: usuario.id, nome: usuario.name, perfil: usuario.perfil?.nome ?? null },
    telas: telas.map((t) => {
      const p = t.permissoes[0];
      const x = t.extras[0];
      return {
        telaId: t.id,
        codigo: t.codigo,
        nome: t.nome,
        grupo: t.grupo,
        /** O que o perfil já dá (não muda aqui). */
        doPerfil: {
          visualizar: p?.pode_visualizar ?? false,
          incluir: p?.pode_incluir ?? false,
          editar: p?.pode_editar ?? false,
          excluir: p?.pode_excluir ?? false,
        },
        visualizar: x?.pode_visualizar ?? false,
        incluir: x?.pode_incluir ?? false,
        editar: x?.pode_editar ?? false,
        excluir: x?.pode_excluir ?? false,
      };
    }),
  };
}

/** Grava as liberações extras do usuário (a lista inteira: o que não vier marcado deixa de ser extra). */
export async function gravarExtras(id: string, listaBruta: unknown, contexto: ContextoAuditoria) {
  if (!Array.isArray(listaBruta)) throw new ErroNegocio('Lista de permissões inválida.');
  const usuario = await prisma.user.findUnique({ where: { id }, select: { id: true } });
  if (!usuario) throw naoEncontrado();

  const telas = new Set((await prisma.tela.findMany({ select: { id: true } })).map((t) => t.id));
  const normalizadas = (listaBruta as Record<string, unknown>[]).flatMap((p) => {
    const telaId = Number(p.telaId);
    return telas.has(telaId) ? [{ telaId, ...normalizarLinha(p) }] : [];
  });

  await comUsuario(contexto, async (tx) => {
    for (const p of normalizadas) {
      if (!p.visualizar) {
        await tx.usuario_tela_permissao.deleteMany({ where: { usuario_id: id, tela_id: p.telaId } });
        continue;
      }
      const valores = { pode_visualizar: p.visualizar, pode_incluir: p.incluir, pode_editar: p.editar, pode_excluir: p.excluir };
      await tx.usuario_tela_permissao.upsert({
        where: { usuario_id_tela_id: { usuario_id: id, tela_id: p.telaId } },
        create: { usuario_id: id, tela_id: p.telaId, ...valores },
        update: valores,
      });
    }
  });
  return { ok: true };
}
