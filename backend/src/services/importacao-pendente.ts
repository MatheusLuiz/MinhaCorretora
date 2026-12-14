import { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';

/**
 * Pendências de importação (app.importacao_pendente; routes/importacao-pendente.ts tem a tela).
 * A apólice que resolve a pendência: mesmo cliente e ramo, chegou depois do cadastro (ou começou a
 * vigência a partir de 15 dias antes dele).
 */
const APOLICE_DA_PENDENCIA = Prisma.sql`
  SELECT a.id FROM app.apolice a
  WHERE a.pessoa_id = p.pessoa_id AND a.ramo_id = p.ramo_id
    AND (a.criado_em >= p.criado_em OR a.inicio_vigencia >= (p.criado_em AT TIME ZONE 'America/Sao_Paulo')::date - 15)
  ORDER BY a.inicio_vigencia DESC, a.id DESC LIMIT 1`;

/** Casa as pendências com as apólices que já chegaram pela importação (quadro e relatório). Auditado. */
export async function casarPendencias(contexto: ContextoAuditoria): Promise<void> {
  await comUsuario(
    contexto,
    (tx) =>
      tx.$executeRaw`
      UPDATE app.importacao_pendente p
      SET status = 'importada', apolice_id = (${APOLICE_DA_PENDENCIA}), resolvido_em = now(), resolvido_por = NULL
      WHERE p.status = 'pendente' AND EXISTS (${APOLICE_DA_PENDENCIA})`,
  );
}

/*
 * Quadro de pendências de importação (usuário, 13/11/2026: Teleport - loja, Teleport escritório e Porto
 * Atendimento cadastram o cliente sem seguir com uma cotação). O cadastro de cliente grava
 * app.importacao_pendente no lugar da cotação quando o grupo de produção tem sem_cotacao.
 * Quadro: Aguardando importação › Importadas › Descartadas.
 *  - Ao abrir o quadro, a pendência que já tem apólice do MESMO cliente e ramo passa sozinha para "importada";
 *  - O administrativo também marca à mão (importada / descartada / volta para pendente);
 *  - Importadas e descartadas: últimos 30 dias.
 */

const STATUS = ['pendente', 'importada', 'descartada'] as const;

/** O quadro: casa as pendências com as apólices já importadas e lista (pendentes + resolvidas em 30 dias). */
export async function quadroPendencias(buscaBruta: unknown, contexto: ContextoAuditoria) {
  await casarPendencias(contexto);

  const busca = String(buscaBruta ?? '').trim();
  const digitos = busca.replace(/\D/g, '');
  const corte = new Date(Date.now() - 30 * 86400000);
  const itens = await prisma.importacao_pendente.findMany({
    where: {
      OR: [{ status: 'pendente' }, { resolvido_em: { gte: corte } }],
      ...(busca
        ? {
            pessoa: {
              OR: [{ nome: { contains: busca, mode: 'insensitive' } }, ...(digitos.length >= 3 ? [{ cpf_cnpj: { contains: digitos } }] : [])],
            },
          }
        : {}),
    },
    orderBy: [{ criado_em: 'asc' }],
    include: {
      pessoa: { select: { id: true, nome: true, cpf_cnpj: true, pessoa_telefone: { where: { principal: true }, select: { numero: true }, take: 1 } } },
      usuario: { select: { name: true } },
      tipo_seguro: { select: { nome: true } },
      ramo: { select: { nome: true } },
      grupo_producao: { select: { nome: true } },
      loja: { select: { nome: true } },
      pa_credi: { select: { nome: true } },
      funcionario: { select: { nome: true } },
      produtor_loja: { select: { nome: true } },
      apolice: { select: { numero: true, inicio_vigencia: true, seguradora: { select: { nome: true } } } },
    },
  });
  return {
    itens: itens.map((x) => ({
      id: x.id,
      status: x.status,
      data: x.criado_em.toISOString(),
      cliente: { id: x.pessoa.id, nome: x.pessoa.nome, documento: x.pessoa.cpf_cnpj, telefone: x.pessoa.pessoa_telefone[0]?.numero ?? null },
      tipo: x.tipo_seguro.nome,
      ramo: x.ramo.nome,
      grupo: x.grupo_producao.nome,
      local: x.loja?.nome ?? x.pa_credi?.nome ?? null,
      produtor: x.funcionario?.nome ?? x.produtor_loja?.nome ?? null,
      responsavel: x.usuario.name,
      observacao: x.observacao,
      apolice: x.apolice
        ? { numero: x.apolice.numero, seguradora: x.apolice.seguradora.nome, inicio: x.apolice.inicio_vigencia.toISOString().slice(0, 10) }
        : null,
      resolvidoEm: x.resolvido_em?.toISOString() ?? null,
    })),
  };
}

/** Marca à mão (importada / descartada) ou volta para pendente (solta a apólice ligada). */
export async function mudarStatusPendencia(idBruto: unknown, statusBruto: unknown, contexto: ContextoAuditoria) {
  const id = Number(idBruto);
  const status = String(statusBruto ?? '');
  if (!Number.isInteger(id) || id <= 0) throw new ErroNegocio('Pendência não encontrada.', 404);
  if (!(STATUS as readonly string[]).includes(status)) throw new ErroNegocio('Situação inválida.');
  if (!(await prisma.importacao_pendente.findUnique({ where: { id }, select: { id: true } }))) throw new ErroNegocio('Pendência não encontrada.', 404);
  await comUsuario(contexto, (tx) =>
    tx.importacao_pendente.update({
      where: { id },
      // Voltar para pendente solta a apólice ligada; marcar à mão guarda quem resolveu.
      data:
        status === 'pendente'
          ? { status, apolice_id: null, resolvido_em: null, resolvido_por: null }
          : { status, resolvido_em: new Date(), resolvido_por: contexto.usuarioId },
    }),
  );
  return { id, status };
}
