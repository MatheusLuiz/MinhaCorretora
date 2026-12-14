import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';

/**
 * Pendências do financeiro e do administrativo (usuário, 16/11/2026: "crie outra parte de pendentes do
 * primeiro pagamento na parte de financeiro. Em administrativo deve criar um pendencias documentais, para os
 * casos que tiverem faltando realizar algum tipo de envio de documento/fazer a vistoria do carro").
 *
 * 1º PAGAMENTO (tela "pendencia_pagamento"): nasce na importação do Quiver, uma por apólice, com o vencimento
 * e a forma da 1ª parcela. O financeiro dá a baixa: paga / cancelada (não vai ser paga) / volta para pendente.
 *
 * DOCUMENTAIS (tela "pendencia_documento"): documento a enviar ou vistoria do carro. Cadastro manual no quadro
 * (incluir) e automática na importação (vistoria de Auto, seguro novo, não zero km). Situação: pendente ›
 * enviado (enviado/agendado, esperando retorno) › concluída; descartada sai do quadro.
 *
 * Nos dois quadros: tudo o que está em aberto + o resolvido nos últimos 30 dias.
 */

const STATUS_PAGAMENTO = ['pendente', 'paga', 'cancelada'] as const;
const STATUS_DOCUMENTO = ['pendente', 'enviado', 'concluida', 'descartada'] as const;
const TIPOS_DOCUMENTO = ['documento', 'vistoria'] as const;
const TRINTA_DIAS = 30 * 86_400_000;

const naoEncontrada = () => new ErroNegocio('Pendência não encontrada.', 404);
const dia = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

/** Filtro de cliente por nome ou CPF/CNPJ. */
function buscaPessoa(busca: string): Prisma.pessoaWhereInput | undefined {
  if (!busca) return undefined;
  const digitos = busca.replace(/\D/g, '');
  return { OR: [{ nome: { contains: busca, mode: 'insensitive' } }, ...(digitos.length >= 3 ? [{ cpf_cnpj: { contains: digitos } }] : [])] };
}

const PESSOA = {
  select: { id: true, nome: true, cpf_cnpj: true, pessoa_telefone: { where: { principal: true }, select: { numero: true }, take: 1 } },
} as const;
const cliente = (p: { id: number; nome: string; cpf_cnpj: string; pessoa_telefone: { numero: string }[] }) => ({
  id: p.id,
  nome: p.nome,
  documento: p.cpf_cnpj,
  telefone: p.pessoa_telefone[0]?.numero ?? null,
});

/** id da pendência e status pedido, já validados (404 / 400). */
function idEStatus(idBruto: unknown, statusBruto: unknown, validos: readonly string[]) {
  const id = Number(idBruto);
  const status = String(statusBruto ?? '');
  if (!Number.isInteger(id) || id <= 0) throw naoEncontrada();
  if (!validos.includes(status)) throw new ErroNegocio('Situação inválida.');
  return { id, status };
}

// ─── 1º pagamento ───

export async function listarPendenciasPagamento(buscaBruta: unknown) {
  const pessoa = buscaPessoa(String(buscaBruta ?? '').trim());
  const itens = await prisma.pendencia_pagamento.findMany({
    where: {
      OR: [{ status: 'pendente' }, { resolvido_em: { gte: new Date(Date.now() - TRINTA_DIAS) } }],
      ...(pessoa ? { apolice: { pessoa } } : {}),
    },
    orderBy: [{ vencimento: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    include: {
      resolvedor: { select: { name: true } },
      apolice: {
        select: {
          numero: true,
          inicio_vigencia: true,
          premio_total: true,
          pessoa: PESSOA,
          seguradora: { select: { nome: true } },
          ramo: { select: { nome: true } },
          tipo_seguro: { select: { nome: true } },
        },
      },
    },
  });
  return {
    hoje: hoje(),
    itens: itens.map((x) => ({
      id: x.id,
      status: x.status,
      vencimento: dia(x.vencimento),
      forma: x.forma_pagamento,
      parcelas: x.quantidade_parcelas,
      cliente: cliente(x.apolice.pessoa),
      apolice: {
        numero: x.apolice.numero,
        seguradora: x.apolice.seguradora.nome,
        ramo: x.apolice.ramo.nome,
        tipo: x.apolice.tipo_seguro.nome,
        inicio: dia(x.apolice.inicio_vigencia),
        premioTotal: x.apolice.premio_total === null ? null : Number(x.apolice.premio_total),
      },
      resolvidoEm: x.resolvido_em?.toISOString() ?? null,
      resolvidoPor: x.resolvedor?.name ?? null,
    })),
  };
}

export async function mudarStatusPagamento(idBruto: unknown, statusBruto: unknown, contexto: ContextoAuditoria) {
  const { id, status } = idEStatus(idBruto, statusBruto, STATUS_PAGAMENTO);
  if (!(await prisma.pendencia_pagamento.findUnique({ where: { id }, select: { id: true } }))) throw naoEncontrada();
  await comUsuario(contexto, (tx) =>
    tx.pendencia_pagamento.update({
      where: { id },
      data:
        status === 'pendente' ? { status, resolvido_em: null, resolvido_por: null } : { status, resolvido_em: new Date(), resolvido_por: contexto.usuarioId },
    }),
  );
  return { id, status };
}

// ─── Documentais ───

export async function listarPendenciasDocumentais(buscaBruta: unknown) {
  const pessoa = buscaPessoa(String(buscaBruta ?? '').trim());
  const itens = await prisma.pendencia_documento.findMany({
    where: {
      status: { not: 'descartada' },
      OR: [{ status: { in: ['pendente', 'enviado'] } }, { resolvido_em: { gte: new Date(Date.now() - TRINTA_DIAS) } }],
      ...(pessoa ? { pessoa } : {}),
    },
    orderBy: [{ prazo: { sort: 'asc', nulls: 'last' } }, { criado_em: 'asc' }],
    include: {
      pessoa: PESSOA,
      usuario: { select: { name: true } },
      apolice: {
        select: { numero: true, inicio_vigencia: true, veiculo_zero_km: true, seguradora: { select: { nome: true } }, ramo: { select: { nome: true } } },
      },
    },
  });
  return {
    hoje: hoje(),
    itens: itens.map((x) => ({
      id: x.id,
      status: x.status,
      tipo: x.tipo,
      descricao: x.descricao,
      prazo: dia(x.prazo),
      origem: x.origem,
      data: x.criado_em.toISOString(),
      responsavel: x.usuario?.name ?? null,
      cliente: cliente(x.pessoa),
      apolice: x.apolice
        ? { numero: x.apolice.numero, seguradora: x.apolice.seguradora.nome, ramo: x.apolice.ramo.nome, inicio: dia(x.apolice.inicio_vigencia) }
        : null,
      resolvidoEm: x.resolvido_em?.toISOString() ?? null,
    })),
  };
}

/** Pendência documental cadastrada à mão no quadro. Devolve o id. */
export async function criarPendenciaDocumental(
  corpo: { pessoaId?: unknown; tipo?: unknown; descricao?: unknown; prazo?: unknown },
  contexto: ContextoAuditoria,
): Promise<{ id: number }> {
  const pessoaId = Number(corpo.pessoaId);
  const tipo = String(corpo.tipo ?? '');
  const descricao = String(corpo.descricao ?? '').trim();
  const prazo = String(corpo.prazo ?? '').trim();
  if (!Number.isInteger(pessoaId) || pessoaId <= 0) throw new ErroNegocio('Escolha o cliente.');
  if (!(TIPOS_DOCUMENTO as readonly string[]).includes(tipo)) throw new ErroNegocio('Escolha o tipo (Documento ou Vistoria).');
  if (!descricao) throw new ErroNegocio('Diga o que está faltando.');
  if (descricao.length > 500) throw new ErroNegocio('A descrição passa de 500 caracteres.');
  if (prazo && (!/^\d{4}-\d{2}-\d{2}$/.test(prazo) || Number.isNaN(Date.parse(prazo)))) throw new ErroNegocio('Prazo inválido.');
  if (!(await prisma.pessoa.findUnique({ where: { id: pessoaId }, select: { id: true } }))) throw new ErroNegocio('Cliente não encontrado.');
  const criada = await comUsuario(contexto, (tx) =>
    tx.pendencia_documento.create({
      data: { pessoa_id: pessoaId, tipo, descricao, prazo: prazo ? new Date(`${prazo}T00:00:00Z`) : null, origem: 'manual', usuario_id: contexto.usuarioId },
      select: { id: true },
    }),
  );
  return { id: criada.id };
}

export async function mudarStatusDocumental(idBruto: unknown, statusBruto: unknown, contexto: ContextoAuditoria) {
  const { id, status } = idEStatus(idBruto, statusBruto, STATUS_DOCUMENTO);
  if (!(await prisma.pendencia_documento.findUnique({ where: { id }, select: { id: true } }))) throw naoEncontrada();
  const resolvida = status === 'concluida' || status === 'descartada';
  await comUsuario(contexto, (tx) =>
    tx.pendencia_documento.update({
      where: { id },
      data: resolvida ? { status, resolvido_em: new Date(), resolvido_por: contexto.usuarioId } : { status, resolvido_em: null, resolvido_por: null },
    }),
  );
  return { id, status };
}
