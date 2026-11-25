import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { comUsuario } from '../lib/auditoria';
import { traduzirErroBanco } from '../lib/erros-banco';
import { contextoDaRequisicao, exigirLogin, usuarioPode } from '../lib/permissao';
import { MENSAGEM_SEM_VENDA, grupoSemVenda } from '../lib/marcacoes-cliente';
import { operadorProdutor } from '../lib/operador';
import { calcularCotacao, situacoesPorSeguradora, ultimosCalculos } from '../lib/cotadores';

/**
 * Valores da cotação por seguradora (usuário, 09/11/2026): depois de salvar o
 * cliente com cotação, lança o prêmio de cada seguradora; a tela mostra
 * sempre as 3 melhores (menor prêmio entre as "Cotada").
 *
 * Tabelas: cotacao_seguradora (premio, status Pendente/Cotada/Recusada,
 * observacao). Sem migration: os campos já existiam.
 *
 * Permissão: visualizar em "cotacao" para ver; incluir OU editar para lançar
 * valores (quem abre a cotação no cadastro já lança os valores em seguida).
 *
 * Tela Clientes › Cotações (usuário, 09/11/2026): é diferente do cadastro de
 * cliente — lista de cotações (GET /api/cotacoes) e "Nova cotação" para um
 * cliente já cadastrado (POST /api/cotacoes), que segue para os valores.
 *
 * Comissão e produtores (usuário, 09/11/2026): por seguradora, a comissão %
 * escolhida no cálculo, prêmio líquido e total, franquia (ramos com veículo)
 * ou importância segurada (demais); na cotação, os produtores e a % de cada
 * um na comissão (app.cotacao_produtor, soma 100%). A tela mostra o resumo
 * conforme o ramo: apólice atual (renovação) e veículo (Auto).
 */

const TAMANHO_PAGINA = 50;
const LIMITE_QUADRO = 500;
const STATUS_COTACAO = ['Em andamento', 'Aguardando retorno', 'Fechada', 'Perdida'] as const;
/** Cotação ainda aberta (valores podem mudar). "Em andamento" aparece como "Em cotação". */
const ABERTAS = ['Em andamento', 'Aguardando retorno'];
/** Coluna "A renovar": apólices vigentes que vencem nos próximos N dias. */
const DIAS_RENOVAR = 60;

const STATUS = ['Pendente', 'Cotada', 'Recusada'] as const;
type Status = (typeof STATUS)[number];

class ErroCotacao extends Error {
  constructor(
    mensagem: string,
    public status = 400,
  ) {
    super(mensagem);
  }
}

const idValido = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v));

/** Valor em R$ ou % vindo da tela: vazio -> null; inválido -> erro com o nome do campo. */
function valorOpcional(v: unknown, campo: string, maximo = 1e12): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.round(Number(v) * 100) / 100;
  if (!Number.isFinite(n) || n < 0 || n > maximo) throw new ErroCotacao(`${campo} inválido.`);
  return n;
}

/** Produtor na tela: "f<id>" = funcionário da corretora; "l<id>" = produtor de loja (app.produtor_loja). */
const chaveProdutor = (p: { funcionario_id: number | null; produtor_loja_id: number | null }) =>
  p.funcionario_id !== null ? `f${p.funcionario_id}` : p.produtor_loja_id !== null ? `l${p.produtor_loja_id}` : null;

/** A cotação no formato da tela de valores, com o ranking (3 melhores). */
/** operadorId = usuário logado: a produção é de quem está cotando (usuário, 10/11/2026). */
async function carregar(id: number, operadorId: string) {
  const c = await prisma.cotacao.findUnique({
    where: { id },
    include: {
      pessoa: { select: { id: true, nome: true, grupo_cliente: { select: { nome: true } } } },
      canal_venda: { select: { id: true, nome: true } },
      ramo: { select: { id: true, nome: true, dados_veiculo: true } },
      tipo_seguro: { select: { nome: true } },
      usuario: { select: { name: true } },
      seguradoras: { include: { seguradora: { select: { nome: true } } }, orderBy: { seguradora: { nome: 'asc' } } },
      produtores: { include: { funcionario: { select: { nome: true } }, produtor_loja: { select: { nome: true } } }, orderBy: [{ percentual: 'desc' }, { id: 'asc' }] },
      auto: { select: { placa: true, marca: true, modelo: true, ano_fabricacao: true, ano_modelo: true, fipe_valor: true, zero_km: true, cep_pernoite: true, uso: true } },
      apolice_renovada: {
        select: {
          id: true,
          numero: true,
          seguradora_id: true,
          inicio_vigencia: true,
          fim_vigencia: true,
          premio_liquido: true,
          premio_total: true,
          funcionario_id: true,
          produtor_loja_id: true,
          seguradora: { select: { nome: true } },
          grupo_producao: { select: { nome: true } },
          canal_venda: { select: { id: true, nome: true, exige_local: true } },
          loja: { select: { id: true, nome: true } },
          pa_credi: { select: { id: true, nome: true } },
          funcionario: { select: { nome: true } },
          produtor_loja: { select: { nome: true } },
        },
      },
    },
  });
  if (!c) return null;

  const jaTem = new Set(c.seguradoras.map((s) => s.seguradora_id));
  // Para adicionar: as que operam o ramo; se nenhuma estiver configurada, todas as ativas.
  const ativas = await prisma.seguradora.findMany({
    where: { ativo: true },
    orderBy: { nome: 'asc' },
    select: { id: true, nome: true, seguradora_ramo: { where: { ramo_id: c.ramo_id }, select: { ramo_id: true } } },
  });
  const doRamo = ativas.filter((s) => s.seguradora_ramo.length > 0);
  const disponiveis = (doRamo.length ? doRamo : ativas).filter((s) => !jaTem.has(s.id)).map((s) => ({ id: s.id, nome: s.nome }));

  const atualId = c.apolice_renovada?.seguradora_id ?? null;
  const seguradoras = c.seguradoras.map((s) => ({
    seguradoraId: s.seguradora_id,
    nome: s.seguradora.nome,
    /** prêmio total */
    premio: num(s.premio),
    premioLiquido: num(s.premio_liquido),
    /** comissão do negócio % */
    comissao: num(s.comissao_percentual),
    /** % do co-corretor (sai da comissão do negócio) */
    cocorretor: num(s.comissao_cocorretor),
    agenciamento: num(s.agenciamento_percentual),
    /** parcelas do prêmio (à vista = 1) */
    parcelas: s.parcelas,
    formaRecebimentoId: s.forma_recebimento_id,
    franquia: num(s.franquia),
    importanciaSegurada: num(s.importancia_segurada),
    status: s.status as Status,
    observacao: s.observacao ?? '',
    /** seguradora da apólice que está sendo renovada */
    atual: s.seguradora_id === atualId,
  }));
  // Cálculo pela API da seguradora (24/11/2026): situação da integração e o último cálculo de cada uma.
  const [situacoes, calculos] = await Promise.all([situacoesPorSeguradora(c.seguradoras.map((s) => s.seguradora_id), c.ramo.nome), ultimosCalculos(c.id)]);
  const melhores = seguradoras
    .filter((s) => s.status === 'Cotada' && s.premio !== null)
    .sort((a, b) => a.premio! - b.premio! || a.nome.localeCompare(b.nome))
    .slice(0, 3)
    .map((s) => s.seguradoraId);

  // Produtores: os gravados; sem nenhum, sugere o da apólice renovada ou o funcionário do responsável.
  const [funcionarios, lojas, canais, lojasLocal, pasCredi, formas] = await Promise.all([
    prisma.funcionario.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, cargo: true, usuario_id: true } }),
    prisma.produtor_loja.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, loja: { select: { nome: true } } } }),
    prisma.canal_venda.findMany({
      where: { ativo: true },
      orderBy: { nome: 'asc' },
      select: { id: true, nome: true, exige_local: true },
    }),
    // Locais que o canal pede (usuário, 10/11/2026): loja (Teleport/Concessionária) ou PA da Credi.
    prisma.loja.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    prisma.pa_credi.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    prisma.forma_recebimento.findMany({ orderBy: { nome: 'asc' }, select: { id: true, nome: true, ativo: true } }),
  ]);

  const produtores = c.produtores.map((p) => ({
    chave: chaveProdutor(p)!,
    nome: p.funcionario?.nome ?? p.produtor_loja?.nome ?? '',
    percentual: Number(p.percentual),
  }));
  const a = c.apolice_renovada;
  // Sem produtor gravado, sugere SEMPRE o operador que está cotando (mesmo na renovação):
  // a produção é da apólice; o cliente é da corretora.
  // Quem não tem perfil que escolhe o produtor vê os produtores travados (lib/operador.ts, 11/11/2026).
  const operador = await operadorProdutor(operadorId);
  let sugeridos: { chave: string; nome: string; percentual: number }[] = [];
  if (produtores.length === 0 && operador.produtor) sugeridos = [{ chave: operador.produtor, nome: operador.nome ?? '', percentual: 100 }];
  // Canal de venda: o gravado; sem nenhum, na renovação sugere o canal e o local da apólice atual
  // (Teleport + loja, Credi + PA, Porto Atendimento). Renovação / seguro novo / prospecção é o TIPO,
  // não canal (usuário, 11/11/2026): sem canal = Escritório.
  let canalSugerido: { canalId: number; localId: number | null } | null = null;
  if (!c.canal_venda_id && a?.canal_venda) canalSugerido = { canalId: a.canal_venda.id, localId: a.loja?.id ?? a.pa_credi?.id ?? null };
  const hoje = new Date(new Date().toISOString().slice(0, 10));

  return {
    id: c.id,
    data: c.data.toISOString().slice(0, 10),
    status: c.status,
    cliente: c.pessoa,
    ramo: c.ramo,
    tipo: c.tipo_seguro.nome,
    responsavel: c.usuario.name,
    observacao: c.observacao ?? '',
    /** Renovação: a apólice atual (para comparar) */
    renovacao: a
      ? {
          apoliceId: a.id,
          numero: a.numero,
          seguradora: a.seguradora.nome,
          seguradoraId: a.seguradora_id,
          inicioVigencia: a.inicio_vigencia.toISOString().slice(0, 10),
          fimVigencia: a.fim_vigencia.toISOString().slice(0, 10),
          diasParaVencer: Math.round((a.fim_vigencia.getTime() - hoje.getTime()) / 86_400_000),
          premioLiquido: num(a.premio_liquido),
          premioTotal: num(a.premio_total),
          produtor: a.funcionario?.nome ?? a.produtor_loja?.nome ?? null,
          grupo: a.grupo_producao.nome,
          canal: a.canal_venda ? [a.canal_venda.nome, a.loja?.nome ?? a.pa_credi?.nome].filter(Boolean).join(' · ') : null,
        }
      : null,
    /** Ramo com veículo: resumo do que foi preenchido em "Veículo e perfil" */
    veiculo:
      c.ramo.dados_veiculo && c.auto
        ? {
            placa: c.auto.placa,
            descricao: [c.auto.marca, c.auto.modelo].filter(Boolean).join(' ') || null,
            ano: c.auto.ano_modelo ? `${c.auto.ano_fabricacao ?? c.auto.ano_modelo}/${c.auto.ano_modelo}` : null,
            fipe: num(c.auto.fipe_valor),
            zeroKm: c.auto.zero_km,
            cepPernoite: c.auto.cep_pernoite,
            uso: c.auto.uso,
          }
        : null,
    /** Grupo de origem do cliente */
    grupoCliente: c.pessoa.grupo_cliente.nome,
    /** Canal de venda e o local que ele pede (loja ou PA da Credi) — a apólice herda */
    canal: c.canal_venda_id ? { canalId: c.canal_venda_id, localId: c.loja_id ?? c.pa_credi_id } : null,
    canalSugerido,
    opcoesCanais: canais.map((k) => ({
      id: k.id,
      nome: k.nome,
      exige: k.exige_local as 'loja' | 'pa' | null,
      locais: k.exige_local === 'loja' ? lojasLocal : k.exige_local === 'pa' ? pasCredi : [],
    })),
    produtores,
    /** sugestão quando a cotação ainda não tem produtor gravado */
    produtoresSugeridos: sugeridos,
    /** o perfil do usuário pode trocar os produtores (senão: travados) */
    podeEscolherProdutor: operador.podeEscolher,
    opcoesProdutores: [
      ...funcionarios.map((x) => ({ chave: `f${x.id}`, nome: x.nome, detalhe: x.cargo ?? 'Corretora' })),
      ...lojas.map((x) => ({ chave: `l${x.id}`, nome: x.nome, detalhe: x.loja ? `Loja · ${x.loja.nome}` : 'Loja' })),
    ],
    seguradoras: seguradoras.map((s) => {
      const sit = situacoes.get(s.seguradoraId) ?? null;
      const u = calculos.get(s.seguradoraId);
      return {
        ...s,
        /** integração com a API da seguradora (null = sem integração) */
        api: sit && {
          pronta: sit.pronta,
          motivo: sit.motivo,
          ultimo: u ? { situacao: u.situacao, mensagem: u.mensagem, protocolo: u.protocolo, ofertas: u.ofertas, escolhida: u.oferta_escolhida, dataHora: u.data_hora.toISOString() } : null,
        },
      };
    }),
    /** ids das seguradoras, do menor prêmio para o maior (até 3) */
    melhores,
    disponiveis,
    /** Formas de recebimento da comissão: as ativas + as desabilitadas que esta cotação ainda usa */
    formasRecebimento: formas
      .filter((f) => f.ativo || c.seguradoras.some((s) => s.forma_recebimento_id === f.id))
      .map((f) => ({ id: f.id, nome: f.ativo ? f.nome : `${f.nome} (desabilitada)` })),
  };
}

function responderErro(reply: FastifyReply, request: FastifyRequest, erro: unknown) {
  if (erro instanceof ErroCotacao) return reply.code(erro.status).send({ erro: 'invalido', mensagem: erro.message });
  const t = traduzirErroBanco(erro, 'cotação');
  if (t) return reply.code(t.status).send(t.corpo);
  request.log.error({ err: erro }, 'falha ao gravar valores da cotação');
  return reply.code(500).send({ erro: 'interno', mensagem: 'Não foi possível salvar os valores. Tente novamente.' });
}

export async function rotasCotacoes(app: FastifyInstance) {
  /**
   * Lista de cotações. Busca: nome do cliente (sem acento), CPF/CNPJ ou nº da
   * cotação. Filtros: situação e ramo. Cada linha traz a melhor (menor prêmio
   * entre as Cotada) e quantas seguradoras já têm valor.
   */
  app.get('/api/cotacoes', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await usuarioPode(request.sessao!.user.id, 'cotacao', 'visualizar'))) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para ver cotações.' });
    }
    const q = request.query as { busca?: string; status?: string; ramo?: string; pagina?: string };
    const pagina = idValido(q.pagina) ?? 1;
    const busca = String(q.busca ?? '').trim().slice(0, 100);
    const digitos = busca.replace(/\D/g, '');
    const filtros: Prisma.Sql[] = [];
    if (busca) {
      const partes = [Prisma.sql`public.unaccent(p.nome) ILIKE public.unaccent(${`%${busca}%`})`];
      if (digitos.length >= 3) partes.push(Prisma.sql`p.cpf_cnpj LIKE ${`%${digitos}%`}`);
      if (/^\d{1,9}$/.test(busca)) partes.push(Prisma.sql`c.id = ${Number(busca)}`);
      filtros.push(Prisma.sql`(${Prisma.join(partes, ' OR ')})`);
    }
    if ((STATUS_COTACAO as readonly string[]).includes(String(q.status))) filtros.push(Prisma.sql`c.status = ${q.status}`);
    const ramo = idValido(q.ramo);
    if (ramo) filtros.push(Prisma.sql`c.ramo_id = ${ramo}`);
    // Quadro (Kanban; usuário, 09/11/2026): todas em andamento + fechadas/perdidas dos últimos 30 dias, sem paginar.
    const quadro = (q as { quadro?: string }).quadro === '1';
    if (quadro) filtros.push(Prisma.sql`(c.status IN ('Em andamento', 'Aguardando retorno') OR c.atualizado_em >= now() - interval '30 days')`);
    const limite = quadro ? LIMITE_QUADRO : TAMANHO_PAGINA;
    const deslocamento = quadro ? 0 : (pagina - 1) * TAMANHO_PAGINA;
    const onde = filtros.length ? Prisma.sql`WHERE ${Prisma.join(filtros, ' AND ')}` : Prisma.empty;

    const [linhas, total, contagem, ramos] = await Promise.all([
      prisma.$queryRaw<
        { id: number; data: Date; status: string; renovacao: boolean; pessoa_id: number; cliente: string; documento: string; ramo: string; tipo: string; responsavel: string; seguradoras: number; cotadas: number; melhor_seguradora: string | null; melhor_premio: string | null }[]
      >`
        SELECT c.id, c.data, c.status, (c.apolice_renovada_id IS NOT NULL) AS renovacao, p.id AS pessoa_id, p.nome AS cliente, p.cpf_cnpj AS documento, r.nome::text AS ramo, t.nome::text AS tipo, u.name AS responsavel,
               (SELECT count(*)::int FROM app.cotacao_seguradora cs WHERE cs.cotacao_id = c.id) AS seguradoras,
               (SELECT count(*)::int FROM app.cotacao_seguradora cs WHERE cs.cotacao_id = c.id AND cs.status = 'Cotada') AS cotadas,
               m.nome AS melhor_seguradora, m.premio::text AS melhor_premio
        FROM app.cotacao c
        JOIN app.pessoa p ON p.id = c.pessoa_id
        JOIN app.ramo r ON r.id = c.ramo_id
        JOIN app.tipo_seguro t ON t.id = c.tipo_seguro_id
        JOIN auth."user" u ON u.id = c.usuario_id
        LEFT JOIN LATERAL (
          SELECT s.nome::text AS nome, cs.premio FROM app.cotacao_seguradora cs JOIN app.seguradora s ON s.id = cs.seguradora_id
          WHERE cs.cotacao_id = c.id AND cs.status = 'Cotada' AND cs.premio IS NOT NULL
          ORDER BY cs.premio, s.nome LIMIT 1
        ) m ON true
        ${onde}
        ORDER BY c.id DESC
        LIMIT ${limite} OFFSET ${deslocamento}`,
      prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM app.cotacao c JOIN app.pessoa p ON p.id = c.pessoa_id ${onde}`,
      prisma.cotacao.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.ramo.findMany({ where: { cotacao: { some: {} } }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    ]);

    return {
      itens: linhas.map((l) => ({
        id: l.id,
        data: l.data.toISOString().slice(0, 10),
        status: l.status,
        cliente: { id: l.pessoa_id, nome: l.cliente, documento: l.documento },
        ramo: l.ramo,
        tipo: l.tipo,
        responsavel: l.responsavel,
        seguradoras: l.seguradoras,
        cotadas: l.cotadas,
        melhor: l.melhor_premio === null ? null : { seguradora: l.melhor_seguradora, premio: Number(l.melhor_premio) },
        /** Cotação de renovação (ligada a uma apólice): pode voltar para "A renovar". */
        renovacao: l.renovacao,
      })),
      total: total[0]?.total ?? 0,
      pagina,
      tamanhoPagina: TAMANHO_PAGINA,
      porStatus: Object.fromEntries(STATUS_COTACAO.map((s) => [s, contagem.find((x) => x.status === s)?._count._all ?? 0])),
      ramos,
    };
  });

  /**
   * Coluna "A renovar" do quadro (usuário, 09/11/2026): apólices VIGENTES que
   * vencem nos próximos 60 dias e ainda não têm cotação de renovação ligada
   * (cotacao.apolice_renovada_id). Ramos que não contam na produção (cartões)
   * ficam de fora. Busca: cliente, CPF/CNPJ ou nº da apólice.
   */
  app.get('/api/cotacoes/renovar', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await usuarioPode(request.sessao!.user.id, 'cotacao', 'visualizar'))) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para ver cotações.' });
    }
    const busca = String((request.query as { busca?: string }).busca ?? '').trim().slice(0, 100);
    const digitos = busca.replace(/\D/g, '');
    const filtroBusca = busca
      ? Prisma.sql`AND (public.unaccent(p.nome) ILIKE public.unaccent(${`%${busca}%`}) OR a.numero = ${busca}${digitos.length >= 3 ? Prisma.sql` OR p.cpf_cnpj LIKE ${`%${digitos}%`}` : Prisma.empty})`
      : Prisma.empty;
    const linhas = await prisma.$queryRaw<
      { id: number; numero: string | null; pessoa_id: number; cliente: string; documento: string; ramo_id: number; ramo: string; seguradora: string; fim: Date; premio: string | null; responsavel: string | null; grupo: string | null }[]
    >`
      SELECT a.id, a.numero, p.id AS pessoa_id, p.nome AS cliente, p.cpf_cnpj AS documento, r.id AS ramo_id, r.nome::text AS ramo, s.nome::text AS seguradora,
             a.fim_vigencia AS fim, a.premio_total::text AS premio,
             coalesce(f.nome, fl.nome || ' (loja)', a.corretor_origem) AS responsavel, g.nome::text AS grupo
      FROM app.apolice a
      JOIN app.status_apolice st ON st.id = a.status_apolice_id
      JOIN app.pessoa p ON p.id = a.pessoa_id
      JOIN app.ramo r ON r.id = a.ramo_id
      JOIN app.seguradora s ON s.id = a.seguradora_id
      LEFT JOIN app.grupo_producao g ON g.id = a.grupo_producao_id
      LEFT JOIN app.funcionario f ON f.id = a.funcionario_id
      LEFT JOIN app.produtor_loja fl ON fl.id = a.produtor_loja_id
      WHERE st.efeito = 'vigente' AND r.conta_producao
        AND a.fim_vigencia BETWEEN (now() AT TIME ZONE 'America/Sao_Paulo')::date AND (now() AT TIME ZONE 'America/Sao_Paulo')::date + ${DIAS_RENOVAR}::int
        AND NOT EXISTS (SELECT 1 FROM app.cotacao c WHERE c.apolice_renovada_id = a.id)
        ${filtroBusca}
      ORDER BY a.fim_vigencia, p.nome
      LIMIT 500`;
    return {
      dias: DIAS_RENOVAR,
      itens: linhas.map((l) => ({
        apoliceId: l.id,
        numero: l.numero,
        cliente: { id: l.pessoa_id, nome: l.cliente, documento: l.documento },
        ramo: l.ramo,
        seguradora: l.seguradora,
        fimVigencia: l.fim.toISOString().slice(0, 10),
        premio: l.premio === null ? null : Number(l.premio),
        responsavel: l.responsavel,
        grupo: l.grupo,
      })),
    };
  });

  /**
   * Inicia a renovação de uma apólice (arrastar de "A renovar" para "Em
   * cotação"): cotação do tipo que exige apólice anterior (Renovação), mesmo
   * cliente e ramo, ligada à apólice; seguradoras = as que operam o ramo
   * (mais a atual). Devolve o id para abrir os valores.
   */
  app.post('/api/cotacoes/renovar/:apoliceId', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await usuarioPode(request.sessao!.user.id, 'cotacao', 'incluir'))) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para abrir cotações.' });
    }
    try {
      const apoliceId = idValido((request.params as { apoliceId: string }).apoliceId);
      const a = apoliceId
        ? await prisma.apolice.findUnique({ where: { id: apoliceId }, select: { id: true, numero: true, pessoa_id: true, ramo_id: true, seguradora_id: true, fim_vigencia: true } })
        : null;
      if (!a) throw new ErroCotacao('Apólice não encontrada.', 404);
      const ja = await prisma.cotacao.findFirst({ where: { apolice_renovada_id: a.id }, select: { id: true } });
      if (ja) throw new ErroCotacao(`Esta apólice já tem a cotação de renovação nº ${ja.id}.`, 409);
      const tipo = await prisma.tipo_seguro.findFirst({ where: { exige_apolice_anterior: true, ativo: true }, orderBy: { id: 'asc' }, select: { id: true } });
      if (!tipo) throw new ErroCotacao('Cadastre o tipo de seguro "Renovação" (Configurações › Seguradoras › Tipos de seguro).');
      const doRamo = await prisma.seguradora_ramo.findMany({ where: { ramo_id: a.ramo_id, seguradora: { ativo: true } }, select: { seguradora_id: true } });
      const seguradoras = [...new Set([a.seguradora_id, ...doRamo.map((s) => s.seguradora_id)])];
      const fim = a.fim_vigencia.toISOString().slice(0, 10).split('-').reverse().join('/');

      const id = await comUsuario(contextoDaRequisicao(request), async (tx) => {
        const c = await tx.cotacao.create({
          data: {
            pessoa_id: a.pessoa_id,
            usuario_id: request.sessao!.user.id,
            ramo_id: a.ramo_id,
            tipo_seguro_id: tipo.id,
            apolice_renovada_id: a.id,
            observacao: `Renovação da apólice ${a.numero ?? `id ${a.id}`} (vence em ${fim}).`,
            seguradoras: { create: seguradoras.map((seguradora_id) => ({ seguradora_id })) },
          },
          select: { id: true },
        });
        await tx.pessoa_ramo.createMany({ data: [{ pessoa_id: a.pessoa_id, ramo_id: a.ramo_id }], skipDuplicates: true });
        return c.id;
      });
      return reply.code(201).send({ id });
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  /**
   * Desfaz o início de uma renovação (arrastar o cartão de volta para "A
   * renovar"; usuário, 09/11/2026): APAGA a cotação de renovação — valores,
   * seguradoras e dados do veículo juntos — e a apólice volta para "A
   * renovar". Só para cotação de renovação ainda aberta e sem apólice gerada.
   * Mesma permissão de iniciar/mudar (incluir OU editar). Auditado.
   */
  app.delete('/api/cotacoes/:id/renovacao', { preHandler: exigirLogin }, async (request, reply) => {
    const usuario = request.sessao!.user.id;
    const [incluir, editar] = await Promise.all([usuarioPode(usuario, 'cotacao', 'incluir'), usuarioPode(usuario, 'cotacao', 'editar')]);
    if (!incluir && !editar) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para desfazer a renovação.' });
    }
    try {
      const id = idValido((request.params as { id: string }).id);
      const c = id
        ? await prisma.cotacao.findUnique({ where: { id }, select: { status: true, apolice_renovada_id: true, _count: { select: { apolice: true } } } })
        : null;
      if (!c) throw new ErroCotacao('Cotação não encontrada.', 404);
      if (c.apolice_renovada_id === null) throw new ErroCotacao('Esta cotação não veio de "A renovar" (não está ligada a uma apólice), então não tem para onde voltar. Para encerrá-la, use "Perdida".', 409);
      if (!ABERTAS.includes(c.status)) throw new ErroCotacao(`Esta cotação está "${c.status}". Reabra antes de voltar para "A renovar".`, 409);
      if (c._count.apolice > 0) throw new ErroCotacao('Esta cotação já gerou apólice e não pode ser desfeita.', 409);
      await comUsuario(contextoDaRequisicao(request), async (tx) => {
        await tx.cotacao_auto.deleteMany({ where: { cotacao_id: id! } });
        await tx.cotacao_seguradora.deleteMany({ where: { cotacao_id: id! } });
        await tx.cotacao_produtor.deleteMany({ where: { cotacao_id: id! } });
        await tx.cotacao.delete({ where: { id: id! } });
      });
      return reply.code(204).send();
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  /**
   * Muda a situação da cotação (arrastar no quadro): Em andamento, Fechada ou
   * Perdida. Mesma permissão de lançar valores (incluir OU editar).
   */
  app.put('/api/cotacoes/:id/status', { preHandler: exigirLogin }, async (request, reply) => {
    const usuario = request.sessao!.user.id;
    const [incluir, editar] = await Promise.all([usuarioPode(usuario, 'cotacao', 'incluir'), usuarioPode(usuario, 'cotacao', 'editar')]);
    if (!incluir && !editar) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para mudar a situação da cotação.' });
    }
    const id = idValido((request.params as { id: string }).id);
    const status = String((request.body as { status?: unknown } | null)?.status ?? '');
    try {
      if (!id || !(await prisma.cotacao.findUnique({ where: { id }, select: { id: true } }))) throw new ErroCotacao('Cotação não encontrada.', 404);
      if (!(STATUS_COTACAO as readonly string[]).includes(status)) throw new ErroCotacao('Situação inválida.');
      await comUsuario(contextoDaRequisicao(request), (tx) => tx.cotacao.update({ where: { id }, data: { status } }));
      return { id, status };
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  /**
   * Nova cotação para cliente JÁ cadastrado: uma cotação por ramo (do usuário
   * logado, Em andamento). O ramo entra nos ramos de interesse do cliente.
   * Devolve os ids, para a tela seguir direto para os valores.
   */
  app.post('/api/cotacoes', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await usuarioPode(request.sessao!.user.id, 'cotacao', 'incluir'))) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para abrir cotações.' });
    }
    const corpo = (request.body ?? {}) as { pessoaId?: unknown; tipoSeguroId?: unknown; observacao?: unknown; ramos?: { ramoId?: unknown; seguradoras?: unknown }[] };
    try {
      const pessoaId = idValido(corpo.pessoaId);
      const pessoa = pessoaId ? await prisma.pessoa.findUnique({ where: { id: pessoaId }, select: { grupo_cliente: { select: { nome: true } } } }) : null;
      if (!pessoaId || !pessoa) throw new ErroCotacao('Escolha o cliente da cotação.');
      // Cliente da Credi: não podemos vender outros seguros/serviços (renovação segue pelo "A renovar").
      if (grupoSemVenda(pessoa.grupo_cliente.nome)) throw new ErroCotacao(MENSAGEM_SEM_VENDA);
      const tipoSeguroId = idValido(corpo.tipoSeguroId);
      if (!tipoSeguroId) throw new ErroCotacao('Informe o tipo de seguro (Prospecção, Seguro novo ou Renovação).');
      if (!Array.isArray(corpo.ramos) || corpo.ramos.length === 0) throw new ErroCotacao('Escolha ao menos um ramo para cotar.');
      if (corpo.ramos.length > 20) throw new ErroCotacao('No máximo 20 ramos por vez.');
      const observacao = String(corpo.observacao ?? '').trim().slice(0, 2000) || null;
      const ramos = corpo.ramos.map((r) => {
        const ramoId = idValido(r.ramoId);
        if (!ramoId) throw new ErroCotacao('Ramo inválido.');
        const seguradoras = Array.isArray(r.seguradoras) ? [...new Set(r.seguradoras.map(idValido).filter((x): x is number => x !== null))] : [];
        return { ramoId, seguradoras };
      });
      if (new Set(ramos.map((r) => r.ramoId)).size !== ramos.length) throw new ErroCotacao('Ramo repetido.');

      const ids = await comUsuario(contextoDaRequisicao(request), async (tx) => {
        const criadas: number[] = [];
        for (const r of ramos) {
          const c = await tx.cotacao.create({
            data: {
              pessoa_id: pessoaId,
              usuario_id: request.sessao!.user.id,
              ramo_id: r.ramoId,
              tipo_seguro_id: tipoSeguroId,
              observacao,
              seguradoras: { create: r.seguradoras.map((seguradora_id) => ({ seguradora_id })) },
            },
            select: { id: true },
          });
          criadas.push(c.id);
        }
        await tx.pessoa_ramo.createMany({ data: ramos.map((r) => ({ pessoa_id: pessoaId, ramo_id: r.ramoId })), skipDuplicates: true });
        return criadas;
      });
      return reply.code(201).send({ ids });
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  app.get('/api/cotacoes/:id', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await usuarioPode(request.sessao!.user.id, 'cotacao', 'visualizar'))) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para ver cotações.' });
    }
    const id = idValido((request.params as { id: string }).id);
    const c = id ? await carregar(id, request.sessao!.user.id) : null;
    if (!c) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cotação não encontrada.' });
    return c;
  });

  /**
   * Calcula pela API das seguradoras integradas (24/11/2026). Corpo opcional { seguradoraIds }: sem
   * ele, calcula em todas as seguradoras da cotação que têm integração pronta. A tela deve salvar os
   * valores antes (a comissão % de cada seguradora vai no cálculo). Devolve a cotação atualizada e o
   * resultado de cada seguradora.
   */
  app.post('/api/cotacoes/:id/calcular', { preHandler: exigirLogin }, async (request, reply) => {
    const usuario = request.sessao!.user.id;
    const [incluir, editar] = await Promise.all([usuarioPode(usuario, 'cotacao', 'incluir'), usuarioPode(usuario, 'cotacao', 'editar')]);
    if (!incluir && !editar) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para calcular cotações.' });
    }
    const id = idValido((request.params as { id: string }).id);
    const corpo = request.body as { seguradoraIds?: unknown } | null;
    try {
      if (!id) throw new ErroCotacao('Cotação inválida.', 404);
      const cotacao = await prisma.cotacao.findUnique({ where: { id }, select: { status: true } });
      if (!cotacao) throw new ErroCotacao('Cotação não encontrada.', 404);
      if (!ABERTAS.includes(cotacao.status)) throw new ErroCotacao(`Esta cotação está "${cotacao.status}": não dá para recalcular.`, 409);
      let ids: number[] | null = null;
      if (Array.isArray(corpo?.seguradoraIds)) {
        ids = corpo.seguradoraIds.map(idValido).filter((x): x is number => x !== null);
        if (!ids.length) throw new ErroCotacao('Escolha ao menos uma seguradora.');
      }
      const resultados = await calcularCotacao(id, ids, contextoDaRequisicao(request));
      if (!resultados.length) throw new ErroCotacao('Nenhuma seguradora desta cotação está com a integração pronta.', 409);
      return {
        resultados: resultados.map((r) => ({ seguradoraId: r.seguradoraId, seguradora: r.seguradora, situacao: r.situacao, mensagem: r.mensagem, protocolo: r.protocolo })),
        cotacao: await carregar(id, usuario),
      };
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  /**
   * Grava os valores: uma linha por seguradora (inclui as novas). Valor
   * informado sem situação vira "Cotada"; "Recusada" pode ficar sem valor.
   */
  app.put('/api/cotacoes/:id/valores', { preHandler: exigirLogin }, async (request, reply) => {
    const usuario = request.sessao!.user.id;
    const [incluir, editar] = await Promise.all([usuarioPode(usuario, 'cotacao', 'incluir'), usuarioPode(usuario, 'cotacao', 'editar')]);
    if (!incluir && !editar) {
      return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para lançar valores de cotação.' });
    }
    const id = idValido((request.params as { id: string }).id);
    const corpo = request.body as {
      itens?: {
        seguradoraId?: unknown;
        premio?: unknown;
        premioLiquido?: unknown;
        comissao?: unknown;
        cocorretor?: unknown;
        agenciamento?: unknown;
        parcelas?: unknown;
        formaRecebimentoId?: unknown;
        franquia?: unknown;
        importanciaSegurada?: unknown;
        status?: unknown;
        observacao?: unknown;
      }[];
      produtores?: { chave?: unknown; percentual?: unknown }[];
      /** Observações da cotação (ao lado da classificação) */
      observacao?: unknown;
      /** Canal de venda e o local que ele pede: loja ou PA da Credi (opcional no corpo) */
      canal?: { canalId?: unknown; localId?: unknown } | null;
    } | null;

    try {
      if (!id) throw new ErroCotacao('Cotação inválida.', 404);
      const cotacao = await prisma.cotacao.findUnique({ where: { id }, select: { status: true, ramo_id: true, pessoa: { select: { grupo_cliente: { select: { nome: true } } } } } });
      if (!cotacao) throw new ErroCotacao('Cotação não encontrada.', 404);
      if (!ABERTAS.includes(cotacao.status)) throw new ErroCotacao(`Esta cotação está "${cotacao.status}": os valores não podem mais mudar.`, 409);
      if (!Array.isArray(corpo?.itens)) throw new ErroCotacao('Envie os valores das seguradoras.');
      const nomes = new Map((await prisma.seguradora.findMany({ where: { id: { in: corpo.itens.map((i) => idValido(i.seguradoraId)).filter((x): x is number => x !== null) } }, select: { id: true, nome: true } })).map((s) => [s.id, s.nome]));

      const vistos = new Set<number>();
      const itens = corpo.itens.map((i) => {
        const seguradoraId = idValido(i.seguradoraId);
        if (!seguradoraId) throw new ErroCotacao('Seguradora inválida.');
        if (vistos.has(seguradoraId)) throw new ErroCotacao('Seguradora repetida na cotação.');
        vistos.add(seguradoraId);
        let premio: number | null = null;
        if (i.premio !== null && i.premio !== undefined && i.premio !== '') {
          premio = Math.round(Number(i.premio) * 100) / 100;
          if (!Number.isFinite(premio) || premio < 0 || premio >= 1e12) throw new ErroCotacao('Prêmio inválido.');
        }
        let status = (STATUS as readonly string[]).includes(String(i.status)) ? (i.status as Status) : 'Pendente';
        if (premio !== null && status === 'Pendente') status = 'Cotada';
        if (status === 'Cotada' && premio === null) throw new ErroCotacao('Informe o prêmio das seguradoras marcadas como "Cotada".');
        const observacao = String(i.observacao ?? '').trim().slice(0, 2000) || null;
        const premioLiquido = valorOpcional(i.premioLiquido, 'Prêmio líquido');
        if (premioLiquido !== null && premio !== null && premioLiquido > premio) throw new ErroCotacao('O prêmio líquido não pode ser maior que o prêmio total.');
        const nome = nomes.get(seguradoraId) ?? 'Seguradora';
        // A comissão é a que o produtor declara na cotação (usuário, 24/11/2026): não há comissão fixa por seguradora.
        const comissao = valorOpcional(i.comissao, `${nome}: comissão %`, 100);
        const agenciamento = valorOpcional(i.agenciamento, `${nome}: agenciamento %`, 1000);
        const cocorretor = valorOpcional(i.cocorretor, `${nome}: % do co-corretor`, 100);
        if (cocorretor !== null && cocorretor > (comissao ?? 0)) throw new ErroCotacao(`${nome}: a % do co-corretor não pode passar da comissão do negócio.`);
        let parcelas: number | null = null;
        if (i.parcelas !== null && i.parcelas !== undefined && i.parcelas !== '') {
          parcelas = Number(i.parcelas);
          if (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > 48) throw new ErroCotacao(`${nome}: parcelas vai de 1 (à vista) a 48.`);
        }
        const formaRecebimentoId = i.formaRecebimentoId === null || i.formaRecebimentoId === undefined || i.formaRecebimentoId === '' ? null : idValido(i.formaRecebimentoId);
        if (i.formaRecebimentoId && !formaRecebimentoId) throw new ErroCotacao(`${nome}: forma de recebimento inválida.`);
        return {
          seguradoraId,
          premio,
          status,
          observacao,
          premio_liquido: premioLiquido,
          comissao_percentual: comissao,
          comissao_cocorretor: cocorretor,
          agenciamento_percentual: agenciamento,
          parcelas,
          forma_recebimento_id: formaRecebimentoId,
          franquia: valorOpcional(i.franquia, 'Franquia'),
          importancia_segurada: valorOpcional(i.importanciaSegurada, 'Importância segurada'),
        };
      });

      // Produtores (opcional no corpo): substitui todos; a soma tem que dar 100%.
      let produtores: { funcionario_id: number | null; produtor_loja_id: number | null; percentual: number }[] | null = null;
      if (Array.isArray(corpo.produtores)) {
        const chaves = new Set<string>();
        produtores = corpo.produtores.map((p) => {
          const m = /^([fl])(\d+)$/.exec(String(p.chave ?? ''));
          if (!m) throw new ErroCotacao('Escolha o produtor.');
          if (chaves.has(m[0])) throw new ErroCotacao('Produtor repetido na cotação.');
          chaves.add(m[0]);
          const percentual = valorOpcional(p.percentual, 'Percentual do produtor', 100);
          if (!percentual) throw new ErroCotacao('Informe a % de cada produtor (maior que zero).');
          const pid = Number(m[2]);
          return { funcionario_id: m[1] === 'f' ? pid : null, produtor_loja_id: m[1] === 'l' ? pid : null, percentual };
        });
        const soma = Math.round(produtores.reduce((t, p) => t + p.percentual, 0) * 100) / 100;
        if (produtores.length && soma !== 100) throw new ErroCotacao(`A soma das % dos produtores tem que dar 100% (está ${String(soma).replace('.', ',')}%).`);
      }

      // Perfil que não escolhe o produtor (11/11/2026): os produtores gravados não mudam; sem nenhum,
      // entra o funcionário de quem está operando.
      const operador = await operadorProdutor(request.sessao!.user.id);
      if (!operador.podeEscolher) {
        const jaTem = await prisma.cotacao_produtor.count({ where: { cotacao_id: id } });
        produtores = jaTem || !operador.produtor ? null : [{ funcionario_id: Number(operador.produtor.slice(1)), produtor_loja_id: null, percentual: 100 }];
      }

      // Canal de venda (opcional no corpo): o canal que pede loja (Teleport) ou PA (Credi) precisa do local.
      let canal: { canal_venda_id: number | null; loja_id: number | null; pa_credi_id: number | null } | null = null;
      if (corpo.canal !== undefined) {
        const canalId = corpo.canal ? idValido(corpo.canal.canalId) : null;
        let localId = corpo.canal ? idValido(corpo.canal.localId) : null;
        let exige: string | null = null;
        if (canalId) {
          const k = await prisma.canal_venda.findUnique({ where: { id: canalId }, select: { nome: true, exige_local: true } });
          if (!k) throw new ErroCotacao('Canal de venda inválido.');
          exige = k.exige_local;
          if (!exige) localId = null;
          const qual = exige === 'pa' ? 'o PA da Credi' : 'a loja';
          if (exige && !localId) throw new ErroCotacao(`Informe ${qual} do canal "${k.nome}".`);
          if (localId && exige === 'loja' && !(await prisma.loja.findUnique({ where: { id: localId }, select: { id: true } }))) throw new ErroCotacao('Loja inválida.');
          if (localId && exige === 'pa' && !(await prisma.pa_credi.findUnique({ where: { id: localId }, select: { id: true } }))) throw new ErroCotacao('PA da Credi inválido.');
        }
        canal = { canal_venda_id: canalId, loja_id: exige === 'loja' ? localId : null, pa_credi_id: exige === 'pa' ? localId : null };
      }

      await comUsuario(contextoDaRequisicao(request), async (tx) => {
        if (canal) await tx.cotacao.update({ where: { id }, data: canal });
        for (const i of itens) {
          const { seguradoraId, ...dados } = i;
          await tx.cotacao_seguradora.upsert({
            where: { cotacao_id_seguradora_id: { cotacao_id: id, seguradora_id: seguradoraId } },
            create: { cotacao_id: id, seguradora_id: seguradoraId, ...dados },
            update: dados,
          });
        }
        if (typeof corpo.observacao === 'string') {
          await tx.cotacao.update({ where: { id }, data: { observacao: corpo.observacao.trim().slice(0, 2000) || null } });
        }
        if (produtores) {
          await tx.cotacao_produtor.deleteMany({ where: { cotacao_id: id } });
          if (produtores.length) await tx.cotacao_produtor.createMany({ data: produtores.map((p) => ({ cotacao_id: id, ...p })) });
        }
      });
      return await carregar(id, request.sessao!.user.id);
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });
}
