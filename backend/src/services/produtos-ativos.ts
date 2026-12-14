import { prisma } from '../config/prisma';

/**
 * PRODUTO ATIVO do cliente (usuário, 13/11/2026: "para abrir o sinistro ou atendimento eu tenho que ter
 * um produto ativado no cliente"): apólice com status de efeito "vigente" e fim de vigência a partir
 * de hoje (a apólice "Vigente" que já passou do fim não conta).
 */

/** Hoje em São Paulo, como data (meia-noite UTC), para comparar com colunas date. */
export function hojeSaoPaulo(): Date {
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  return new Date(`${iso}T00:00:00Z`);
}

export const ondeProdutoAtivo = () => ({ status_apolice: { efeito: 'vigente' }, fim_vigencia: { gte: hojeSaoPaulo() } });

export interface ProdutoAtivo {
  id: number;
  numero: string | null;
  seguradora: string;
  ramo: string;
  inicio: string;
  fim: string;
}

export async function produtosAtivos(pessoaId: number): Promise<ProdutoAtivo[]> {
  const aps = await prisma.apolice.findMany({
    where: { pessoa_id: pessoaId, ...ondeProdutoAtivo() },
    orderBy: [{ fim_vigencia: 'asc' }, { id: 'asc' }],
    select: { id: true, numero: true, inicio_vigencia: true, fim_vigencia: true, seguradora: { select: { nome: true } }, ramo: { select: { nome: true } } },
  });
  return aps.map((a) => ({
    id: a.id,
    numero: a.numero,
    seguradora: a.seguradora.nome,
    ramo: a.ramo.nome,
    inicio: a.inicio_vigencia.toISOString().slice(0, 10),
    fim: a.fim_vigencia.toISOString().slice(0, 10),
  }));
}

/** A apólice é um produto ativo DESTE cliente? */
export async function ehProdutoAtivo(pessoaId: number, apoliceId: number): Promise<boolean> {
  return !!(await prisma.apolice.findFirst({ where: { id: apoliceId, pessoa_id: pessoaId, ...ondeProdutoAtivo() }, select: { id: true } }));
}
