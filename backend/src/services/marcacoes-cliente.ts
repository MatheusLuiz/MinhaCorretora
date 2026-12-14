/**
 * Marcações do cliente (usuário, 10/11/2026), mostradas em destaque na janela do cliente:
 *  - grupo de ORIGEM (11/11/2026: Escritório, Loja, Credi, Diretoria 1, Diretoria 2, VIP): Diretoria 1 / Diretoria 2
 *    (clientes da diretoria), Credi (atendido pela corretora, mas NÃO podemos vender outros
 *    seguros/serviços para ele);
 *  - grupo VIP: fica fora da lista de renovação da Porto Atendimento (filtro do relatório;
 *    o sistema não bloqueia o canal — usuário, 11/11/2026);
 *  - Especial (pessoa.especial, 11/11/2026): marcado uma vez, fica para sempre, com o motivo (trigger
 *    trg_especial). As ocorrências (app.pessoa_ocorrencia) continuam como registro, à parte.
 * As regras usam o NOME do grupo (sem coluna de configuração, como pedido pelo usuário).
 */
import { prisma } from '../config/prisma';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Grupo "Credi": não podemos vender outros seguros/serviços (só renovar o que já existe). */
export const grupoSemVenda = (nome: string | null | undefined) => !!nome && norm(nome) === 'credi';

export const grupoVip = (nome: string | null | undefined) => !!nome && norm(nome) === 'vip';
export const grupoDiretoria = (nome: string | null | undefined) => !!nome && ['diretoria 1', 'diretoria 2'].includes(norm(nome));

export const MENSAGEM_SEM_VENDA =
  'Cliente da Credi: a corretora atende, mas não pode vender outros seguros ou serviços para ele (só a renovação do que já existe).';

export interface Ocorrencia {
  id: number;
  data: string;
  descricao: string;
  ativo: boolean;
  apolice: string | null;
  criadoEm: string;
}

export async function marcacoesDoCliente(pessoaId: number) {
  const p = await prisma.pessoa.findUnique({
    where: { id: pessoaId },
    select: {
      especial: true,
      especial_motivo: true,
      especial_em: true,
      especial_usuario: { select: { name: true } },
      grupo_cliente: { select: { nome: true, descricao: true } },
      pessoa_ocorrencia: {
        orderBy: [{ ativo: 'desc' }, { data_ocorrencia: 'desc' }, { id: 'desc' }],
        select: { id: true, data_ocorrencia: true, descricao: true, ativo: true, criado_em: true, apolice: { select: { numero: true } } },
      },
    },
  });
  if (!p) return null;
  const ocorrencias: Ocorrencia[] = p.pessoa_ocorrencia.map((o) => ({
    id: o.id,
    data: o.data_ocorrencia.toISOString().slice(0, 10),
    descricao: o.descricao,
    ativo: o.ativo,
    apolice: o.apolice?.numero ?? null,
    criadoEm: o.criado_em.toISOString(),
  }));
  const grupo = p.grupo_cliente.nome;
  return {
    grupo,
    grupoDescricao: p.grupo_cliente.descricao,
    vip: grupoVip(grupo),
    diretoria: grupoDiretoria(grupo),
    semVenda: grupoSemVenda(grupo),
    /** Especial (11/11/2026): marcação definitiva com motivo, quando e quem */
    especial: p.especial,
    especialMotivo: p.especial_motivo,
    especialEm: p.especial_em?.toISOString() ?? null,
    especialPor: p.especial_usuario?.name ?? null,
    ocorrencias,
  };
}

/** Nome do grupo de origem pelo id (para checar antes de gravar). */
export async function nomeDoGrupo(grupoClienteId: number | null | undefined) {
  if (!grupoClienteId) return null;
  return (await prisma.grupo_cliente.findUnique({ where: { id: grupoClienteId }, select: { nome: true } }))?.nome ?? null;
}
