/**
 * Ficha do cliente (abas Apólices, Atendimento, Sinistros e Financeiro): o que a tela mostra ao abrir um
 * cliente cadastrado e o atendimento registrado por ali. O cadastro em si fica em services/clientes.ts.
 */
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ehProdutoAtivo, produtosAtivos } from './produtos-ativos';
import { ErroCliente, naoEncontrado, exigirCliente, texto, dataOcorrencia } from './clientes';

const CANAIS_ATENDIMENTO = ['telefone', 'whatsapp', 'email', 'presencial', 'outro'];
const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Decimal do Prisma (ou null) → number */
const num = (v: { toString(): string } | null) => (v === null ? null : Number(v.toString()));

/** Ficha do cliente: apólices, atendimentos, cotações e a marcação de Especial. */
export async function fichaDoCliente(pessoaId: number) {
  const [apolices, atendimentos, cotacoes, pessoa] = await Promise.all([
    prisma.apolice.findMany({
      where: { pessoa_id: pessoaId },
      orderBy: [{ inicio_vigencia: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        numero: true,
        inicio_vigencia: true,
        fim_vigencia: true,
        emitida_em: true,
        premio_liquido: true,
        premio_total: true,
        veiculo_zero_km: true,
        corretor_origem: true,
        seguradora: { select: { nome: true } },
        ramo: { select: { nome: true } },
        tipo_seguro: { select: { nome: true } },
        status_apolice: { select: { nome: true, efeito: true } },
        grupo_producao: { select: { nome: true } },
        canal_venda: { select: { nome: true } },
        loja: { select: { nome: true } },
        pa_credi: { select: { nome: true } },
        funcionario: { select: { nome: true } },
        produtor_loja: { select: { nome: true } },
        // Detalhe da apólice na aba Seguros (25/11/2026): comissão, parcelamento e demais dados.
        comissao: true,
        comissao_correcao: true,
        origem: true,
        id_origem: true,
        criado_em: true,
        via_teleport: true,
        apolice_anterior: { select: { numero: true, seguradora: { select: { nome: true } } } },
        usuario: { select: { name: true } },
        pendencia_pagamento: { select: { vencimento: true, forma_pagamento: true, quantidade_parcelas: true, status: true, resolvido_em: true } },
        cotacao_seguradora: {
          select: {
            cotacao_id: true,
            premio: true,
            premio_liquido: true,
            comissao_percentual: true,
            comissao_cocorretor: true,
            agenciamento_percentual: true,
            parcelas: true,
            franquia: true,
            importancia_segurada: true,
            forma_recebimento: { select: { nome: true } },
          },
        },
      },
    }),
    prisma.atendimento.findMany({
      where: { pessoa_id: pessoaId },
      orderBy: { data_hora: 'desc' },
      select: {
        id: true,
        data_hora: true,
        canal: true,
        assunto: true,
        descricao: true,
        sinistro: { select: { data_ocorrencia: true, numero: true } },
        status: true,
        protocolo: true,
        usuario: { select: { name: true } },
      },
    }),
    prisma.cotacao.findMany({
      where: { pessoa_id: pessoaId },
      orderBy: [{ data: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        data: true,
        criado_em: true,
        status: true,
        observacao: true,
        ramo: { select: { nome: true } },
        tipo_seguro: { select: { nome: true } },
        usuario: { select: { name: true } },
        // Seção Cotações da aba Seguros (usuário, 14/12/2026: "quais cotações foram feitas no cliente e qual virou apólice")
        seguradoras: {
          orderBy: [{ premio: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
          select: { premio: true, status: true, seguradora: { select: { nome: true } } },
        },
        apolice: {
          orderBy: { id: 'asc' },
          select: { id: true, numero: true, seguradora: { select: { nome: true } }, status_apolice: { select: { nome: true, efeito: true } } },
        },
      },
    }),
    prisma.pessoa.findUnique({
      where: { id: pessoaId },
      select: { especial: true, especial_motivo: true, especial_em: true, especial_usuario: { select: { name: true } } },
    }),
  ]);
  return {
    apolices: apolices.map((a) => ({
      id: a.id,
      numero: a.numero,
      seguradora: a.seguradora.nome,
      ramo: a.ramo.nome,
      tipo: a.tipo_seguro.nome,
      status: a.status_apolice.nome,
      efeito: a.status_apolice.efeito,
      inicio: dia(a.inicio_vigencia),
      fim: dia(a.fim_vigencia),
      emitida: dia(a.emitida_em),
      premioLiquido: a.premio_liquido === null ? null : Number(a.premio_liquido),
      premioTotal: a.premio_total === null ? null : Number(a.premio_total),
      grupo: a.grupo_producao.nome,
      canal: a.canal_venda?.nome ?? null,
      local: a.loja?.nome ?? a.pa_credi?.nome ?? null,
      fechamento: a.funcionario?.nome ?? (a.produtor_loja ? `${a.produtor_loja.nome} (loja)` : a.corretor_origem),
      zeroKm: a.veiculo_zero_km,
      comissao: num(a.comissao),
      /** De onde veio a comissão prevista (ex.: "extrato da seguradora (32%)") */
      comissaoOrigem: a.comissao_correcao,
      origem: a.origem,
      idOrigem: a.id_origem === null ? null : String(a.id_origem),
      cadastradaEm: a.criado_em.toISOString(),
      viaTeleport: a.via_teleport,
      renovaDe: a.apolice_anterior ? { numero: a.apolice_anterior.numero, seguradora: a.apolice_anterior.seguradora.nome } : null,
      cadastradaPor: a.usuario?.name ?? null,
      primeiraParcela: a.pendencia_pagamento
        ? {
            vencimento: dia(a.pendencia_pagamento.vencimento),
            forma: a.pendencia_pagamento.forma_pagamento,
            parcelas: a.pendencia_pagamento.quantidade_parcelas,
            status: a.pendencia_pagamento.status,
            resolvidaEm: a.pendencia_pagamento.resolvido_em?.toISOString() ?? null,
          }
        : null,
      cotacao: a.cotacao_seguradora
        ? {
            id: a.cotacao_seguradora.cotacao_id,
            premio: num(a.cotacao_seguradora.premio),
            premioLiquido: num(a.cotacao_seguradora.premio_liquido),
            comissaoPercentual: num(a.cotacao_seguradora.comissao_percentual),
            cocorretorPercentual: num(a.cotacao_seguradora.comissao_cocorretor),
            agenciamentoPercentual: num(a.cotacao_seguradora.agenciamento_percentual),
            parcelas: a.cotacao_seguradora.parcelas,
            formaRecebimento: a.cotacao_seguradora.forma_recebimento?.nome ?? null,
            franquia: num(a.cotacao_seguradora.franquia),
            importanciaSegurada: num(a.cotacao_seguradora.importancia_segurada),
          }
        : null,
    })),
    atendimentos: atendimentos.map((x) => ({
      id: x.id,
      dataHora: x.data_hora.toISOString(),
      canal: x.canal,
      assunto: x.assunto,
      descricao: x.descricao ?? '',
      atendente: x.usuario.name,
      sinistro: x.sinistro ? { dataOcorrencia: dia(x.sinistro.data_ocorrencia), numero: x.sinistro.numero } : null,
      status: x.status,
      protocolo: x.protocolo,
    })),
    // Produtos ativos: o "Registrar atendimento" da ficha pede um deles (usuário, 13/11/2026).
    produtosAtivos: await produtosAtivos(pessoaId),
    cotacoes: cotacoes.map((c) => ({
      id: c.id,
      data: dia(c.data),
      dataHora: c.criado_em.toISOString(),
      status: c.status,
      ramo: c.ramo.nome,
      tipo: c.tipo_seguro.nome,
      responsavel: c.usuario.name,
      observacao: c.observacao ?? '',
      /** Seguradoras cotadas, da mais barata para a mais cara (sem prêmio no fim) */
      seguradoras: c.seguradoras.map((s) => ({ nome: s.seguradora.nome, premio: num(s.premio), status: s.status })),
      /** Apólice(s) que saíram desta cotação */
      apolices: c.apolice.map((a) => ({
        id: a.id,
        numero: a.numero,
        seguradora: a.seguradora.nome,
        status: a.status_apolice.nome,
        efeito: a.status_apolice.efeito,
      })),
    })),
    /** Marcação de Especial (11/11/2026): entra na linha do tempo do histórico */
    especial:
      pessoa?.especial && pessoa.especial_em
        ? { dataHora: pessoa.especial_em.toISOString(), motivo: pessoa.especial_motivo ?? '', por: pessoa.especial_usuario?.name ?? null }
        : null,
  };
}

/** Ficha do cliente; erro 404 se não existe. */
export async function fichaDoClienteExistente(id: number) {
  await exigirCliente(id);
  return fichaDoCliente(id);
}

/**
 * Aba Financeiro da ficha (usuário, 25/11/2026: "deve ter a aba de financeiro onde exibe as parcelas
 * pagas e as comissões pagas de cada parcela"). Fonte: `comissao_recebida` — hoje só o EXTRATO das
 * seguradoras (a comissão do Quiver foi zerada em 24/11/2026). Cada linha do extrato = uma parcela que
 * o cliente pagou e a comissão que a seguradora pagou por ela.
 * Casa a linha com o cliente pelo nº da apólice dele na seguradora do extrato (ou nas do grupo dela,
 * `comissao_por_id`; também no formato Quiver "sucursal/ramo/apólice-N", como o importador) ou pelo CPF/CNPJ.
 */
export async function financeiroDoCliente(id: number) {
  const pessoa = await prisma.pessoa.findUnique({ where: { id }, select: { cpf_cnpj: true } });
  if (!pessoa) throw naoEncontrado();
  const linhas = await prisma.$queryRaw<
    {
      id: number;
      apolice_id: number | null;
      apolice: string | null;
      seguradora: string;
      ramo: string | null;
      parcela: string | null;
      tipo_parcela: string | null;
      endosso: string | null;
      data_vencimento: Date | null;
      data_recebimento: Date;
      premio: string | null;
      percentual: string | null;
      valor: string;
      valor_liquido: string | null;
    }[]
  >`
    -- O extrato traz a MESMA parcela em várias linhas (uma por cobertura; ex.: Vida Sancor, 4 linhas que
    -- somam 5% do prêmio): soma por apólice + endosso + parcela + data do pagamento = uma parcela paga.
    SELECT min(c.id) AS id, a.id AS apolice_id, coalesce(a.numero, c.apolice) AS apolice,
           coalesce(s.nome, c.seguradora) AS seguradora, coalesce(r.nome, min(rc.nome)) AS ramo,
           c.parcela, string_agg(DISTINCT c.tipo_parcela, ' · ') AS tipo_parcela, c.endosso,
           min(c.data_vencimento) AS data_vencimento, c.data_recebimento,
           -- prêmio repetido em todas as linhas da parcela = o prêmio da parcela; senão a soma
           (CASE WHEN count(DISTINCT c.premio) = 1 THEN max(c.premio) ELSE sum(c.premio) END)::text AS premio,
           (CASE WHEN count(DISTINCT c.percentual) = 1 THEN max(c.percentual)
                 WHEN count(DISTINCT c.premio) = 1 AND max(c.premio) > 0 THEN round(sum(c.valor) / max(c.premio) * 100, 2) END)::text AS percentual,
           sum(c.valor)::text AS valor, sum(c.valor_liquido)::text AS valor_liquido
      FROM app.comissao_recebida c
      LEFT JOIN app.comissao_arquivo f ON f.id = c.arquivo_id
      LEFT JOIN LATERAL (
            -- a apólice com que a linha casou na importação (comissao_recebida.apolice_id), se for deste cliente
            SELECT a.id, a.numero, a.seguradora_id, a.ramo_id FROM app.apolice a
             WHERE a.id = c.apolice_id AND a.pessoa_id = ${id}) a ON true
      LEFT JOIN app.seguradora s ON s.id = a.seguradora_id
      LEFT JOIN app.ramo r ON r.id = a.ramo_id
      LEFT JOIN app.ramo rc ON rc.id = c.ramo_id
     WHERE a.id IS NOT NULL OR c.cliente_documento = ${pessoa.cpf_cnpj}
     GROUP BY a.id, coalesce(a.numero, c.apolice), coalesce(s.nome, c.seguradora), r.nome, c.endosso, c.parcela, c.data_recebimento
     ORDER BY c.data_recebimento DESC, min(c.id) DESC`;
  const numTexto = (v: string | null) => (v === null ? null : Number(v));
  return {
    parcelas: linhas.map((l) => ({
      id: l.id,
      apoliceId: l.apolice_id,
      apolice: l.apolice,
      seguradora: l.seguradora,
      ramo: l.ramo,
      parcela: l.parcela,
      tipo: l.tipo_parcela,
      endosso: l.endosso && /[1-9]/.test(l.endosso) ? l.endosso : null,
      vencimento: dia(l.data_vencimento),
      pagaEm: dia(l.data_recebimento),
      premio: numTexto(l.premio),
      percentual: numTexto(l.percentual),
      comissao: Number(l.valor),
      comissaoLiquida: numTexto(l.valor_liquido),
    })),
  };
}

/** Registra um atendimento (quem atendeu = usuário logado). Devolve a ficha atualizada. */
export async function registrarAtendimentoNaFicha(
  id: number,
  corpo: { canal?: unknown; assuntoId?: unknown; descricao?: unknown; produtoId?: unknown },
  contexto: ContextoAuditoria,
) {
  await exigirCliente(id);
  const canal = String(corpo.canal ?? '');
  if (!CANAIS_ATENDIMENTO.includes(canal)) throw new ErroCliente('Escolha por onde foi o atendimento.');
  const assuntoId = Number(corpo.assuntoId);
  const assunto = Number.isInteger(assuntoId)
    ? await prisma.assunto_atendimento.findFirst({ where: { id: assuntoId, ativo: true }, select: { id: true, nome: true } })
    : null;
  if (!assunto) throw new ErroCliente('Escolha o assunto do atendimento.');
  const descricao = texto(corpo.descricao, 4000);
  // Atendimento só com produto ativo (usuário, 13/11/2026). Na ficha é o registro de um contato já
  // resolvido: entra concluído; o que precisa de acompanhamento abre pelo menu Atendimentos.
  const apoliceId = Number(corpo.produtoId);
  if (!Number.isInteger(apoliceId) || !(await ehProdutoAtivo(id, apoliceId))) {
    throw new ErroCliente('Escolha um produto ativo do cliente: só é possível registrar atendimento com apólice vigente.');
  }
  const usuarioId = contexto.usuarioId;
  await comUsuario(contexto, (tx) =>
    tx.atendimento.create({
      data: {
        pessoa_id: id,
        apolice_id: apoliceId,
        canal,
        assunto_id: assunto.id,
        assunto: assunto.nome,
        descricao,
        usuario_id: usuarioId,
        status: 'concluido',
        encerrado_em: new Date(),
        encerrado_por: usuarioId,
        andamentos: { create: { usuario_id: usuarioId, status: 'concluido', texto: 'Registrado na ficha do cliente' } },
      },
    }),
  );
  return fichaDoCliente(id);
}
