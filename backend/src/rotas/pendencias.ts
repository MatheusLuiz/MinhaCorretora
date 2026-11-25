import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { comUsuario } from '../lib/auditoria';
import { contextoDaRequisicao, exigirPermissao } from '../lib/permissao';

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

const naoEncontrada = (reply: FastifyReply) => reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Pendência não encontrada.' });
const dia = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/** Filtro de cliente por nome ou CPF/CNPJ. */
function buscaPessoa(busca: string): Prisma.pessoaWhereInput | undefined {
  if (!busca) return undefined;
  const digitos = busca.replace(/\D/g, '');
  return { OR: [{ nome: { contains: busca, mode: 'insensitive' } }, ...(digitos.length >= 3 ? [{ cpf_cnpj: { contains: digitos } }] : [])] };
}

const PESSOA = { select: { id: true, nome: true, cpf_cnpj: true, pessoa_telefone: { where: { principal: true }, select: { numero: true }, take: 1 } } } as const;
const cliente = (p: { id: number; nome: string; cpf_cnpj: string; pessoa_telefone: { numero: string }[] }) => ({
  id: p.id,
  nome: p.nome,
  documento: p.cpf_cnpj,
  telefone: p.pessoa_telefone[0]?.numero ?? null,
});

export async function rotasPendencias(app: FastifyInstance) {
  // ─── 1º pagamento ───
  app.get('/api/pendencias-pagamento', { preHandler: exigirPermissao('pendencia_pagamento', 'visualizar') }, async (request) => {
    const busca = String((request.query as { busca?: string }).busca ?? '').trim();
    const pessoa = buscaPessoa(busca);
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
      hoje: new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }),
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
  });

  app.put('/api/pendencias-pagamento/:id/status', { preHandler: exigirPermissao('pendencia_pagamento', 'editar') }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const status = String((request.body as { status?: unknown } | null)?.status ?? '');
    if (!Number.isInteger(id) || id <= 0) return naoEncontrada(reply);
    if (!(STATUS_PAGAMENTO as readonly string[]).includes(status)) return reply.code(400).send({ erro: 'invalido', mensagem: 'Situação inválida.' });
    if (!(await prisma.pendencia_pagamento.findUnique({ where: { id }, select: { id: true } }))) return naoEncontrada(reply);
    const usuario = request.sessao!.user.id;
    await comUsuario(contextoDaRequisicao(request), (tx) =>
      tx.pendencia_pagamento.update({
        where: { id },
        data: status === 'pendente' ? { status, resolvido_em: null, resolvido_por: null } : { status, resolvido_em: new Date(), resolvido_por: usuario },
      }),
    );
    return { id, status };
  });

  // ─── Documentais ───
  app.get('/api/pendencias-documentais', { preHandler: exigirPermissao('pendencia_documento', 'visualizar') }, async (request) => {
    const busca = String((request.query as { busca?: string }).busca ?? '').trim();
    const pessoa = buscaPessoa(busca);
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
        apolice: { select: { numero: true, inicio_vigencia: true, veiculo_zero_km: true, seguradora: { select: { nome: true } }, ramo: { select: { nome: true } } } },
      },
    });
    return {
      hoje: new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }),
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
  });

  app.post('/api/pendencias-documentais', { preHandler: exigirPermissao('pendencia_documento', 'incluir') }, async (request, reply) => {
    const corpo = (request.body ?? {}) as { pessoaId?: unknown; tipo?: unknown; descricao?: unknown; prazo?: unknown };
    const pessoaId = Number(corpo.pessoaId);
    const tipo = String(corpo.tipo ?? '');
    const descricao = String(corpo.descricao ?? '').trim();
    const prazo = String(corpo.prazo ?? '').trim();
    if (!Number.isInteger(pessoaId) || pessoaId <= 0) return reply.code(400).send({ erro: 'invalido', mensagem: 'Escolha o cliente.' });
    if (!(TIPOS_DOCUMENTO as readonly string[]).includes(tipo)) return reply.code(400).send({ erro: 'invalido', mensagem: 'Escolha o tipo (Documento ou Vistoria).' });
    if (!descricao) return reply.code(400).send({ erro: 'invalido', mensagem: 'Diga o que está faltando.' });
    if (descricao.length > 500) return reply.code(400).send({ erro: 'invalido', mensagem: 'A descrição passa de 500 caracteres.' });
    if (prazo && (!/^\d{4}-\d{2}-\d{2}$/.test(prazo) || Number.isNaN(Date.parse(prazo)))) return reply.code(400).send({ erro: 'invalido', mensagem: 'Prazo inválido.' });
    if (!(await prisma.pessoa.findUnique({ where: { id: pessoaId }, select: { id: true } }))) return reply.code(400).send({ erro: 'invalido', mensagem: 'Cliente não encontrado.' });
    const usuario = request.sessao!.user.id;
    const criada = await comUsuario(contextoDaRequisicao(request), (tx) =>
      tx.pendencia_documento.create({
        data: { pessoa_id: pessoaId, tipo, descricao, prazo: prazo ? new Date(`${prazo}T00:00:00Z`) : null, origem: 'manual', usuario_id: usuario },
        select: { id: true },
      }),
    );
    return reply.code(201).send({ id: criada.id });
  });

  app.put('/api/pendencias-documentais/:id/status', { preHandler: exigirPermissao('pendencia_documento', 'editar') }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const status = String((request.body as { status?: unknown } | null)?.status ?? '');
    if (!Number.isInteger(id) || id <= 0) return naoEncontrada(reply);
    if (!(STATUS_DOCUMENTO as readonly string[]).includes(status)) return reply.code(400).send({ erro: 'invalido', mensagem: 'Situação inválida.' });
    if (!(await prisma.pendencia_documento.findUnique({ where: { id }, select: { id: true } }))) return naoEncontrada(reply);
    const usuario = request.sessao!.user.id;
    const resolvida = status === 'concluida' || status === 'descartada';
    await comUsuario(contextoDaRequisicao(request), (tx) =>
      tx.pendencia_documento.update({
        where: { id },
        data: resolvida ? { status, resolvido_em: new Date(), resolvido_por: usuario } : { status, resolvido_em: null, resolvido_por: null },
      }),
    );
    return { id, status };
  });
}
