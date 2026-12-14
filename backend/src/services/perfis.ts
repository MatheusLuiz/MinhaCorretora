import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';

/**
 * Configurações › Acessos › Perfis e permissões: a árvore perfil × tela (usuário, 07/12/2026: módulos à esquerda;
 * à direita, "Opção disponível" com Visualizar, Criar, Editar e Excluir do item).
 * (O cadastro do perfil em si — nome, descrição, ativo — é o motor genérico, recurso "perfis".)
 *
 * Regras:
 *  - criar/editar/excluir implicam visualizar (marcado sozinho);
 *  - EXCLUIR só o administrador libera ("outros perfis não devem ter a permissão de excluir, a não ser que o
 *    administrador libere isso"): quem não é administrador grava as outras ações e o excluir fica como estava;
 *  - no SEU próprio perfil não dá para tirar "ver" e "editar" de Perfis e permissões
 *    (você se trancaria fora desta tela).
 */

/** Ordem da árvore: grupos em blocos de 100 (acesso.tela.ordem). */
export const ORDEM_ARVORE = [{ ordem: 'asc' as const }, { nome: 'asc' as const }];

/** Normaliza uma linha recebida. `excluirAtual` != undefined = quem grava não é administrador: o excluir fica como estava. */
export function normalizarLinha(p: Record<string, unknown>, excluirAtual?: boolean) {
  const incluir = p.incluir === true,
    editar = p.editar === true,
    excluir = excluirAtual ?? p.excluir === true;
  return { visualizar: p.visualizar === true || incluir || editar || excluir, incluir, editar, excluir };
}

const naoEncontrado = () => new ErroNegocio('Perfil não encontrado.', 404);

export async function matrizDoPerfil(idBruto: unknown) {
  const id = Number(idBruto);
  const perfil = await prisma.perfil.findUnique({ where: { id }, select: { id: true, nome: true, administrador: true } });
  if (!perfil) throw naoEncontrado();

  const telas = await prisma.tela.findMany({
    orderBy: ORDEM_ARVORE,
    select: { id: true, codigo: true, nome: true, grupo: true, permissoes: { where: { perfil_id: id } } },
  });
  return {
    perfil,
    telas: telas.map((t) => {
      const p = t.permissoes[0];
      return {
        telaId: t.id,
        codigo: t.codigo,
        nome: t.nome,
        grupo: t.grupo,
        visualizar: p?.pode_visualizar ?? false,
        incluir: p?.pode_incluir ?? false,
        editar: p?.pode_editar ?? false,
        excluir: p?.pode_excluir ?? false,
      };
    }),
  };
}

/**
 * Grava a matriz do perfil. perfilDoUsuario = perfil de quem está gravando (trava contra se trancar fora);
 * operadorAdministrador = quem grava tem perfil administrador (só ele muda o excluir).
 */
export async function gravarMatriz(
  idBruto: unknown,
  listaBruta: unknown,
  perfilDoUsuario: number | null | undefined,
  operadorAdministrador: boolean,
  contexto: ContextoAuditoria,
) {
  const id = Number(idBruto);
  const lista = (listaBruta ?? []) as Record<string, unknown>[];
  if (!Array.isArray(lista)) throw new ErroNegocio('Lista de permissões inválida.');

  const perfil = await prisma.perfil.findUnique({ where: { id }, select: { id: true } });
  if (!perfil) throw naoEncontrado();

  const telas = new Map((await prisma.tela.findMany({ select: { id: true, codigo: true } })).map((t) => [t.id, t]));
  const excluirAtual = new Map(
    (await prisma.perfil_tela_permissao.findMany({ where: { perfil_id: id }, select: { tela_id: true, pode_excluir: true } })).map((x) => [
      x.tela_id,
      x.pode_excluir,
    ]),
  );
  const normalizadas = lista.flatMap((p) => {
    const tela = telas.get(Number(p.telaId));
    if (!tela) return [];
    return [{ telaId: tela.id, codigo: tela.codigo, ...normalizarLinha(p, operadorAdministrador ? undefined : (excluirAtual.get(tela.id) ?? false)) }];
  });

  // Trava contra se trancar fora.
  if (id === perfilDoUsuario) {
    const minha = normalizadas.find((p) => p.codigo === 'perfil');
    if (minha && (!minha.visualizar || !minha.editar)) {
      throw new ErroNegocio(
        'Este é o seu perfil: ele precisa continuar podendo ver e editar "Perfis e permissões", senão você perde acesso a esta tela.',
        400,
        'regra',
      );
    }
  }

  await comUsuario(contexto, async (tx) => {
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
}
