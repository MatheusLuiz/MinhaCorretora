import { prisma } from '../config/prisma';

/**
 * Situação do cliente, LIDA DO BANCO (usuário, 06/11/2026: a regra fica no
 * banco, só não aparece na tela).
 *
 * app.vw_pessoa_situacao calcula a regra da pessoa (apolice_vigente /
 * apolice_encerrada / sem_apolice, pelo Efeito do status de seguro) e liga ao
 * status de cliente que tem essa regra (app.status_cliente.regra). O nome e a
 * descrição vêm do cadastro (Configurações › Clientes › Status de cliente).
 * null = nenhum status com essa regra (ex.: sem apólice = ainda não é cliente).
 */

export interface SituacaoCliente {
  id: number;
  nome: string;
  descricao: string | null;
}

export async function situacaoDoCliente(pessoaId: number): Promise<SituacaoCliente | null> {
  const v = await prisma.vw_pessoa_situacao.findFirst({ where: { pessoa_id: pessoaId }, select: { status_cliente_id: true } });
  if (!v?.status_cliente_id) return null;
  const s = await prisma.status_cliente.findUnique({ where: { id: v.status_cliente_id }, select: { id: true, nome: true, descricao: true } });
  return s;
}
