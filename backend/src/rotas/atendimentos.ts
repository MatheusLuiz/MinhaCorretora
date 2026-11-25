import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { comUsuario } from '../lib/auditoria';
import { contextoDaRequisicao, exigirLogin, exigirPermissao } from '../lib/permissao';
import { ehProdutoAtivo, hojeSaoPaulo, ondeProdutoAtivo, produtosAtivos } from '../lib/produtos-ativos';

/**
 * Atendimentos (usuário, 13/11/2026: "crie agora a opção de atendimentos, dentro dessa opção eu tenho
 * uma opção para listar atendimentos e outra para criar atendimento, lembrando que na tela de listar
 * atendimentos eu também posso abrir por ali um atendimento [...] lembrando que para abrir o sinistro
 * ou atendimento eu tenho que ter um produto ativado no cliente").
 *
 * O SINISTRO É DO ATENDIMENTO ("somente será possível abrir o sinistro por dentro do atendimento ou
 * quando estiver abrindo o atendimento, não à parte"): app.sinistro, no máximo um por atendimento,
 * criado no POST do atendimento (campo `sinistro`) ou em POST /:id/sinistro com o atendimento em aberto.
 *
 * Atendimento sempre ligado a um PRODUTO ATIVO do cliente (lib/produtos-ativos). Status: aberto ›
 * em_andamento › concluido | cancelado; cada mudança/anotação vira um andamento. integracao_status do
 * sinistro fica reservado para o envio direto às seguradoras.
 * Tela "atendimento": visualizar = lista/detalhe; incluir = abrir; editar = andamentos e abrir sinistro.
 */

export const STATUS_ATENDIMENTO = ['aberto', 'em_andamento', 'concluido', 'cancelado'] as const;
const EM_ABERTO = ['aberto', 'em_andamento'];
const CANAIS = ['telefone', 'whatsapp', 'email', 'presencial', 'outro'];
const TAMANHO_PAGINA = 50;

const erro = (mensagem: string, statusCode = 400) => Object.assign(new Error(mensagem), { statusCode });
const texto = (v: unknown, max: number) => {
  const t = String(v ?? '').trim();
  return t ? t.slice(0, max) : null;
};
const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const usuario = (request: FastifyRequest) => request.sessao!.user.id;

/** Dados do sinistro vindos da tela (tipo cadastrado e ativo; data da ocorrência obrigatória, não no futuro). */
async function lerSinistro(v: unknown) {
  const s = (v ?? {}) as Record<string, unknown>;
  const tipoId = Number(s.tipoSinistroId);
  if (!Number.isInteger(tipoId) || !(await prisma.tipo_sinistro.findFirst({ where: { id: tipoId, ativo: true }, select: { id: true } }))) {
    throw erro('Escolha o tipo do sinistro.');
  }
  const data = String(s.dataOcorrencia ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw erro('Informe a data da ocorrência do sinistro.');
  const dataOcorrencia = new Date(`${data}T00:00:00Z`);
  if (dataOcorrencia > hojeSaoPaulo()) throw erro('A data da ocorrência não pode ser no futuro.');
  return {
    tipo_sinistro_id: tipoId,
    data_ocorrencia: dataOcorrencia,
    local_ocorrencia: texto(s.localOcorrencia, 300),
    descricao: texto(s.descricao, 4000),
    numero: texto(s.numero, 60),
  };
}

/** Assunto cadastrado e ativo (Configurações › Atendimento › Assuntos). Usado também pela ficha do cliente. */
export async function assuntoAtivo(v: unknown): Promise<{ id: number; nome: string }> {
  const id = Number(v);
  const a = Number.isInteger(id) ? await prisma.assunto_atendimento.findFirst({ where: { id, ativo: true }, select: { id: true, nome: true } }) : null;
  if (!a) throw erro('Escolha o assunto do atendimento.');
  return a;
}

/** Filtro da lista: situação (abertos = padrão), com/sem sinistro e busca. */
function ondeLista(q: { busca?: string; sinistro?: string; situacao?: string; assunto?: string }): Prisma.atendimentoWhereInput {
  const busca = String(q.busca ?? '')
    .trim()
    .slice(0, 100);
  const digitos = busca.replace(/\D/g, '');
  const situacao = q.situacao ?? 'abertos';
  return {
    ...(q.sinistro === 'com' ? { sinistro: { isNot: null } } : q.sinistro === 'sem' ? { sinistro: { is: null } } : {}),
    ...(Number(q.assunto) > 0 ? { assunto_id: Number(q.assunto) } : {}),
    ...(situacao === 'abertos' ? { status: { in: EM_ABERTO } } : (STATUS_ATENDIMENTO as readonly string[]).includes(situacao) ? { status: situacao } : {}),
    ...(busca
      ? {
          OR: [
            { pessoa: { nome: { contains: busca, mode: 'insensitive' } } },
            { assunto: { contains: busca, mode: 'insensitive' } },
            { protocolo: { contains: busca, mode: 'insensitive' } },
            { sinistro: { is: { numero: { contains: busca, mode: 'insensitive' } } } },
            { apolice: { numero: busca } },
            ...(digitos.length >= 3 ? [{ pessoa: { cpf_cnpj: { contains: digitos } } }] : []),
            ...(/^\d{1,9}$/.test(busca) ? [{ id: Number(busca) }] : []),
          ],
        }
      : {}),
  };
}

async function detalhe(id: number) {
  const a = await prisma.atendimento.findUnique({
    where: { id },
    include: {
      pessoa: { select: { id: true, nome: true, cpf_cnpj: true, pessoa_telefone: { where: { principal: true }, select: { numero: true }, take: 1 } } },
      usuario: { select: { name: true } },
      encerrador: { select: { name: true } },
      apolice: {
        select: { id: true, numero: true, inicio_vigencia: true, fim_vigencia: true, seguradora: { select: { nome: true } }, ramo: { select: { nome: true } } },
      },
      andamentos: { orderBy: { data_hora: 'asc' }, include: { usuario: { select: { name: true } } } },
      sinistro: { include: { usuario: { select: { name: true } }, tipo: { select: { nome: true } } } },
    },
  });
  if (!a) return null;
  const s = a.sinistro;
  return {
    id: a.id,
    status: a.status,
    canal: a.canal,
    assunto: a.assunto,
    descricao: a.descricao ?? '',
    dataHora: a.data_hora.toISOString(),
    abertoPor: a.usuario.name,
    protocolo: a.protocolo,
    encerradoEm: a.encerrado_em?.toISOString() ?? null,
    encerradoPor: a.encerrador?.name ?? null,
    cliente: { id: a.pessoa.id, nome: a.pessoa.nome, documento: a.pessoa.cpf_cnpj, telefone: a.pessoa.pessoa_telefone[0]?.numero ?? null },
    produto: a.apolice
      ? {
          id: a.apolice.id,
          numero: a.apolice.numero,
          seguradora: a.apolice.seguradora.nome,
          ramo: a.apolice.ramo.nome,
          inicio: dia(a.apolice.inicio_vigencia),
          fim: dia(a.apolice.fim_vigencia),
        }
      : null,
    sinistro: s
      ? {
          id: s.id,
          tipo: s.tipo.nome,
          dataOcorrencia: dia(s.data_ocorrencia),
          local: s.local_ocorrencia,
          descricao: s.descricao,
          numero: s.numero,
          integracao: s.integracao_status,
          abertoEm: s.criado_em.toISOString(),
          abertoPor: s.usuario.name,
        }
      : null,
    andamentos: a.andamentos.map((x) => ({ id: x.id, dataHora: x.data_hora.toISOString(), usuario: x.usuario.name, texto: x.texto, status: x.status })),
  };
}

export async function rotasAtendimentos(app: FastifyInstance) {
  /** Lista: números (em aberto, com sinistro em aberto, concluídos em 30 dias) + página da tabela. */
  /** Listas cadastradas (Configurações › Atendimento): assuntos e tipos de sinistro ativos. Também usadas na ficha do cliente. */
  app.get('/api/atendimentos/opcoes', { preHandler: exigirLogin }, async () => {
    const [assuntos, tipos] = await Promise.all([
      prisma.assunto_atendimento.findMany({
        where: { ativo: true },
        orderBy: { nome: 'asc' },
        select: { id: true, nome: true, descricao: true, abre_sinistro: true },
      }),
      prisma.tipo_sinistro.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    ]);
    return {
      assuntos: assuntos.map((a) => ({ id: a.id, nome: a.nome, descricao: a.descricao, abreSinistro: a.abre_sinistro })),
      tiposSinistro: tipos,
    };
  });

  app.get('/api/atendimentos', { preHandler: exigirPermissao('atendimento', 'visualizar') }, async (request) => {
    const q = request.query as { busca?: string; sinistro?: string; situacao?: string; assunto?: string; pagina?: string };
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const onde = ondeLista(q);
    const corte = new Date(Date.now() - 30 * 86400000);
    const [itens, total, abertos, sinistros, concluidos] = await Promise.all([
      prisma.atendimento.findMany({
        where: onde,
        orderBy: [{ data_hora: 'desc' }, { id: 'desc' }],
        skip: (pagina - 1) * TAMANHO_PAGINA,
        take: TAMANHO_PAGINA,
        select: {
          id: true,
          status: true,
          assunto: true,
          data_hora: true,
          protocolo: true,
          pessoa: { select: { id: true, nome: true } },
          usuario: { select: { name: true } },
          apolice: { select: { numero: true, seguradora: { select: { nome: true } }, ramo: { select: { nome: true } } } },
          sinistro: { select: { numero: true } },
        },
      }),
      prisma.atendimento.count({ where: onde }),
      prisma.atendimento.count({ where: { status: { in: EM_ABERTO } } }),
      prisma.atendimento.count({ where: { status: { in: EM_ABERTO }, sinistro: { isNot: null } } }),
      prisma.atendimento.count({ where: { status: 'concluido', encerrado_em: { gte: corte } } }),
    ]);
    return {
      numeros: { abertos, sinistros, concluidos },
      itens: itens.map((a) => ({
        id: a.id,
        status: a.status,
        assunto: a.assunto,
        dataHora: a.data_hora.toISOString(),
        protocolo: a.protocolo,
        sinistro: a.sinistro ? { numero: a.sinistro.numero } : null,
        cliente: a.pessoa.nome,
        clienteId: a.pessoa.id,
        produto: a.apolice ? `${a.apolice.ramo.nome} · ${a.apolice.seguradora.nome}${a.apolice.numero ? ` · ${a.apolice.numero}` : ''}` : null,
        responsavel: a.usuario.name,
      })),
      total,
      pagina,
      tamanhoPagina: TAMANHO_PAGINA,
    };
  });

  /** Busca de cliente para abrir: só quem tem produto ativo pode ser escolhido (os outros vêm marcados). */
  app.get('/api/atendimentos/clientes', { preHandler: exigirPermissao('atendimento', 'incluir') }, async (request) => {
    const busca = String((request.query as { busca?: string }).busca ?? '')
      .trim()
      .slice(0, 100);
    if (busca.length < 2) return { itens: [] };
    const digitos = busca.replace(/\D/g, '');
    const pessoas = await prisma.pessoa.findMany({
      where: {
        OR: [
          { nome: { contains: busca, mode: 'insensitive' } },
          { apolice: { some: { numero: busca } } },
          ...(digitos.length >= 3 ? [{ cpf_cnpj: { contains: digitos } }, { pessoa_telefone: { some: { numero: { contains: digitos } } } }] : []),
        ],
      },
      orderBy: { nome: 'asc' },
      take: 12,
      select: { id: true, nome: true, cpf_cnpj: true, _count: { select: { apolice: { where: ondeProdutoAtivo() } } } },
    });
    return { itens: pessoas.map((p) => ({ id: p.id, nome: p.nome, documento: p.cpf_cnpj, produtosAtivos: p._count.apolice })) };
  });

  app.get('/api/atendimentos/clientes/:id/produtos', { preHandler: exigirPermissao('atendimento', 'incluir') }, async (request) => {
    const id = Number((request.params as { id: string }).id);
    // Dados do cliente para o cartão da aba Cliente (mesmo desenho da Nova cotação).
    const p = Number.isInteger(id)
      ? await prisma.pessoa.findUnique({
          where: { id },
          select: {
            id: true,
            nome: true,
            cpf_cnpj: true,
            tipo_pessoa: true,
            data_nascimento: true,
            pessoa_telefone: { orderBy: [{ principal: 'desc' }, { id: 'asc' }], take: 1, select: { numero: true, whatsapp: true } },
            pessoa_email: { orderBy: [{ principal: 'desc' }, { id: 'asc' }], take: 1, select: { email: true } },
          },
        })
      : null;
    if (!p) throw erro('Cliente não encontrado.', 404);
    const situacao = await prisma.vw_pessoa_situacao.findFirst({ where: { pessoa_id: id }, select: { situacao: true } });
    return {
      cliente: {
        id: p.id,
        nome: p.nome,
        documento: p.cpf_cnpj,
        tipoPessoa: p.tipo_pessoa,
        nascimento: p.data_nascimento ? p.data_nascimento.toISOString().slice(0, 10) : null,
        telefone: p.pessoa_telefone[0]?.numero ?? null,
        whatsapp: p.pessoa_telefone[0]?.whatsapp ?? false,
        email: p.pessoa_email[0]?.email ?? null,
        situacao: situacao?.situacao ?? null,
      },
      produtos: await produtosAtivos(id),
    };
  });

  app.get('/api/atendimentos/:id', { preHandler: exigirPermissao('atendimento', 'visualizar') }, async (request) => {
    const id = Number((request.params as { id: string }).id);
    const d = Number.isInteger(id) ? await detalhe(id) : null;
    if (!d) throw erro('Atendimento não encontrado.', 404);
    return d;
  });

  /** Abre um atendimento (e, se vier `sinistro`, o sinistro junto). Exige produto ATIVO do próprio cliente. */
  app.post('/api/atendimentos', { preHandler: exigirPermissao('atendimento', 'incluir') }, async (request, reply) => {
    const c = (request.body ?? {}) as Record<string, unknown>;
    const pessoaId = Number(c.clienteId);
    const apoliceId = Number(c.produtoId);
    const canal = String(c.canal ?? '');
    if (!Number.isInteger(pessoaId) || !(await prisma.pessoa.findUnique({ where: { id: pessoaId }, select: { id: true } }))) throw erro('Escolha o cliente.');
    if (!Number.isInteger(apoliceId) || !(await ehProdutoAtivo(pessoaId, apoliceId))) {
      throw erro('Escolha um produto ativo do cliente: só é possível abrir atendimento com apólice vigente.');
    }
    if (!CANAIS.includes(canal)) throw erro('Escolha por onde o cliente entrou em contato.');
    const assunto = await assuntoAtivo(c.assuntoId);
    const sinistro = c.sinistro ? await lerSinistro(c.sinistro) : null;
    const quem = usuario(request);
    const criado = await comUsuario(contextoDaRequisicao(request), (tx) =>
      tx.atendimento.create({
        data: {
          pessoa_id: pessoaId,
          apolice_id: apoliceId,
          canal,
          assunto_id: assunto.id,
          assunto: assunto.nome,
          descricao: texto(c.descricao, 4000),
          usuario_id: quem,
          status: 'aberto',
          protocolo: texto(c.protocolo, 60),
          andamentos: { create: { usuario_id: quem, status: 'aberto', texto: sinistro ? 'Atendimento aberto com sinistro' : 'Atendimento aberto' } },
          ...(sinistro ? { sinistro: { create: { ...sinistro, usuario_id: quem } } } : {}),
        },
        select: { id: true },
      }),
    );
    return reply.code(201).send(await detalhe(criado.id));
  });

  /** Abre o sinistro DE DENTRO de um atendimento em aberto (no máximo um por atendimento). */
  app.post('/api/atendimentos/:id/sinistro', { preHandler: exigirPermissao('atendimento', 'editar') }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const atual = Number.isInteger(id)
      ? await prisma.atendimento.findUnique({ where: { id }, select: { status: true, sinistro: { select: { id: true } } } })
      : null;
    if (!atual) throw erro('Atendimento não encontrado.', 404);
    if (atual.sinistro) throw erro('Este atendimento já tem sinistro.', 409);
    if (!EM_ABERTO.includes(atual.status)) throw erro('O atendimento está encerrado: reabra-o (situação "Em andamento") para abrir o sinistro.');
    const sinistro = await lerSinistro(request.body);
    const quem = usuario(request);
    await comUsuario(contextoDaRequisicao(request), async (tx) => {
      await tx.sinistro.create({ data: { ...sinistro, atendimento_id: id, usuario_id: quem } });
      await tx.atendimento_andamento.create({ data: { atendimento_id: id, usuario_id: quem, texto: 'Sinistro aberto' } });
    });
    return reply.code(201).send(await detalhe(id));
  });

  /** Andamento: anotação e/ou novo status (e o protocolo / nº do sinistro na seguradora, se informados). */
  app.post('/api/atendimentos/:id/andamentos', { preHandler: exigirPermissao('atendimento', 'editar') }, async (request) => {
    const id = Number((request.params as { id: string }).id);
    const atual = Number.isInteger(id)
      ? await prisma.atendimento.findUnique({ where: { id }, select: { status: true, protocolo: true, sinistro: { select: { numero: true } } } })
      : null;
    if (!atual) throw erro('Atendimento não encontrado.', 404);
    const c = (request.body ?? {}) as Record<string, unknown>;
    const anotacao = texto(c.texto, 4000);
    const statusNovo = c.status ? String(c.status) : null;
    if (statusNovo && !(STATUS_ATENDIMENTO as readonly string[]).includes(statusNovo)) throw erro('Situação inválida.');
    const mudou = statusNovo && statusNovo !== atual.status ? statusNovo : null;
    const protocolo = c.protocolo === undefined ? undefined : texto(c.protocolo, 60);
    const mudouProtocolo = protocolo !== undefined && protocolo !== atual.protocolo;
    const numero = c.numeroSinistro === undefined || !atual.sinistro ? undefined : texto(c.numeroSinistro, 60);
    const mudouNumero = numero !== undefined && numero !== atual.sinistro!.numero;
    if (!anotacao && !mudou && !mudouProtocolo && !mudouNumero) throw erro('Escreva o andamento ou mude a situação.');
    const encerra = mudou === 'concluido' || mudou === 'cancelado';
    await comUsuario(contextoDaRequisicao(request), async (tx) => {
      await tx.atendimento.update({
        where: { id },
        data: {
          ...(mudou ? { status: mudou, encerrado_em: encerra ? new Date() : null, encerrado_por: encerra ? usuario(request) : null } : {}),
          ...(mudouProtocolo ? { protocolo } : {}),
        },
      });
      if (mudouNumero) await tx.sinistro.update({ where: { atendimento_id: id }, data: { numero } });
      const nota = [
        anotacao,
        mudouProtocolo ? `Protocolo do atendimento: ${protocolo ?? '(apagado)'}` : null,
        mudouNumero ? `Nº do sinistro na seguradora: ${numero ?? '(apagado)'}` : null,
      ]
        .filter(Boolean)
        .join('\n');
      await tx.atendimento_andamento.create({ data: { atendimento_id: id, usuario_id: usuario(request), texto: nota || null, status: mudou } });
    });
    return detalhe(id);
  });
}
