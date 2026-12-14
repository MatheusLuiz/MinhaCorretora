/**
 * Quem está operando o sistema como PRODUTOR da cotação (usuário, 11/11/2026: "o produtor deve
 * preencher automático e travado de quem está operando o sistema, a não ser que seja algum cargo
 * específico tipo administrador, gestão ou supervisor").
 *
 *  - funcionário do usuário: app.funcionario.usuario_id; sem ligação, o funcionário com o mesmo e-mail;
 *  - podeEscolher: o perfil do usuário tem acesso.perfil.escolhe_produtor (Configurações › Perfis).
 *
 * Exceção: no grupo Teleport - Loja o produtor é o produtor DE LOJA (quem opera é da corretora),
 * então ele é escolhido por qualquer um.
 */
import { prisma } from '../config/prisma';

export interface Operador {
  /** chave do produtor (f<id>) do funcionário do usuário, ou null se ele não tem funcionário */
  produtor: string | null;
  nome: string | null;
  podeEscolher: boolean;
}

export async function operadorProdutor(usuarioId: string): Promise<Operador> {
  const u = await prisma.user.findUnique({ where: { id: usuarioId }, select: { email: true, perfil: { select: { escolhe_produtor: true } } } });
  const f =
    (await prisma.funcionario.findFirst({ where: { usuario_id: usuarioId, ativo: true }, select: { id: true, nome: true } })) ??
    (u?.email
      ? await prisma.funcionario.findFirst({ where: { email: { equals: u.email, mode: 'insensitive' }, ativo: true }, select: { id: true, nome: true } })
      : null);
  return { produtor: f ? `f${f.id}` : null, nome: f?.nome ?? null, podeEscolher: !!u?.perfil?.escolhe_produtor };
}

export const MENSAGEM_SEM_FUNCIONARIO =
  'Seu usuário não está ligado a um funcionário, então não dá para preencher o produtor. Peça para cadastrar você em Configurações › Funcionários (com o mesmo e-mail do login).';
