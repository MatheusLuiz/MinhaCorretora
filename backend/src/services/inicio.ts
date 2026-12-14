/**
 * Tela INÍCIO (usuário, 04/12/2026: "o que tem para fazer hoje"). Um número por cartão, e só dos cartões
 * cujas telas o perfil pode VISUALIZAR (o mesmo critério do menu). Cada cartão leva à sua tela.
 * Quais cartões (usuário, 09/12/2026): os marcados no perfil (aba Início de Perfis e permissões) MAIS os marcados no
 * usuário (aba Início de Usuários) — soma, como as liberações extras.
 */
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';
import { RECEBIDA_ERRADA } from './dashboard-comparativo';
import { totalSemVinculo } from './dashboard-sem-vinculo';
import { usuarioPode } from './permissoes';
import { apolicesDoRecorte, CONTA_PRODUCAO, periodoValido } from './producao';

export type CartaoInicio = { chave: string; titulo: string; valor: number; formato: 'numero' | 'moeda'; detalhe: string; para: string };

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

async function producaoDoMes(): Promise<CartaoInicio> {
  const mes = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  const p = periodoValido(mes)!;
  const [n] = await prisma.$queryRaw<{ apolices: number; premio: string | null }[]>`
    SELECT count(*)::int AS apolices, sum(a.premio_liquido)::text AS premio
      FROM app.apolice a WHERE ${apolicesDoRecorte(p, 'a')}`;
  return {
    chave: 'producao',
    titulo: `Produção de ${MESES[Number(mes.slice(5)) - 1]}`,
    valor: n?.apolices ?? 0,
    formato: 'numero',
    detalhe: `apólices · ${brl(Number(n?.premio ?? 0))} de prêmio líquido`,
    para: '/dashboard/producao',
  };
}

async function semVinculo(): Promise<CartaoInicio> {
  const t = await totalSemVinculo();
  return {
    chave: 'sem-vinculo',
    titulo: 'Comissão sem vínculo',
    valor: t.valor,
    formato: 'moeda',
    detalhe: `${t.apolices} apólice(s) no ciclo dez/${t.ciclo - 1}–nov/${t.ciclo}`,
    para: '/dashboard/sem-vinculo',
  };
}

async function parcelasPendentes(): Promise<CartaoInicio> {
  const [t] = await prisma.$queryRaw<{ vencidas: number; vencido: string | null; parcelas: number }[]>`
    SELECT count(*) FILTER (WHERE previsao_pagamento < current_date)::int AS vencidas,
           sum(valor) FILTER (WHERE previsao_pagamento < current_date)::text AS vencido,
           count(*)::int AS parcelas
      FROM app.comissao_pendente`;
  return {
    chave: 'parcelas',
    titulo: 'Parcelas vencidas',
    valor: t?.vencidas ?? 0,
    formato: 'numero',
    detalhe: `${brl(Number(t?.vencido ?? 0))} · ${t?.parcelas ?? 0} pendentes no total`,
    para: '/financeiro/parcelas-pendentes',
  };
}

// Cards novos (usuário, 09/12/2026: "pode criar outros tipos de cards ali conforme o que temos do sistema agora").
const mesAtual = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
const nomeMes = (mes: string) => MESES[Number(mes.slice(5)) - 1];

/** Canceladas no mês (pelo mês do cancelamento, como o card da Produção). */
async function canceladasDoMes(): Promise<CartaoInicio> {
  const mes = mesAtual();
  const [n] = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM app.apolice a WHERE ${apolicesDoRecorte(periodoValido(mes)!, 'c')}`;
  return {
    chave: 'canceladas',
    titulo: `Canceladas em ${nomeMes(mes)}`,
    valor: n?.n ?? 0,
    formato: 'numero',
    detalhe: 'apólices canceladas no mês',
    para: '/dashboard/producao',
  };
}

/** Renovações dos próximos 30 dias: apólices vigentes (que contam na produção) com fim de vigência até daqui a 30 dias. */
async function renovacoes30(): Promise<CartaoInicio> {
  const [n] = await prisma.$queryRaw<{ n: number; premio: string | null }[]>`
    SELECT count(*)::int AS n, sum(a.premio_liquido)::text AS premio
      FROM app.apolice a JOIN app.status_apolice s ON s.id = a.status_apolice_id
     WHERE s.efeito = 'vigente' AND ${CONTA_PRODUCAO}
       AND a.fim_vigencia >= current_date AND a.fim_vigencia < current_date + 30`;
  return {
    chave: 'renovacoes',
    titulo: 'Renovações em 30 dias',
    valor: n?.n ?? 0,
    formato: 'numero',
    detalhe: `apólices vencendo · ${brl(Number(n?.premio ?? 0))} de prêmio líquido`,
    para: '/dashboard/projecao',
  };
}

/** Comissão recebida no mês (relatório de comissão recebida; sem os lançamentos errados, como a dashboard Comissões). */
async function recebidaDoMes(): Promise<CartaoInicio> {
  const mes = mesAtual();
  const [n] = await prisma.$queryRaw<{ valor: string | null; parcelas: number }[]>`
    SELECT sum(c.valor)::text AS valor, count(*)::int AS parcelas FROM app.comissao_recebida c
     WHERE c.data_recebimento >= ${`${mes}-01`}::date AND c.data_recebimento < (${`${mes}-01`}::date + interval '1 month') AND NOT ${RECEBIDA_ERRADA}`;
  return {
    chave: 'recebida',
    titulo: `Comissão recebida em ${nomeMes(mes)}`,
    valor: Number(n?.valor ?? 0),
    formato: 'moeda',
    detalhe: `${n?.parcelas ?? 0} parcela(s) recebida(s)`,
    para: '/dashboard/comparativo',
  };
}


const contagem = (chave: string, titulo: string, detalhe: string, para: string, contar: () => Promise<number>) => async (): Promise<CartaoInicio> => ({
  chave,
  titulo,
  valor: await contar(),
  formato: 'numero',
  detalhe,
  para,
});

/** Cartões do Início: chave (gravada no perfil/usuário), nome na configuração e tela exigida. A ordem aqui é a ordem na tela. */
const CARTOES: { chave: string; titulo: string; tela: string; gerar: () => Promise<CartaoInicio> }[] = [
  { chave: 'producao', titulo: 'Produção do mês', tela: 'dashboard_producao', gerar: producaoDoMes },
  { chave: 'sem-vinculo', titulo: 'Comissão sem vínculo', tela: 'dashboard_sem_vinculo', gerar: semVinculo },
  { chave: 'parcelas', titulo: 'Parcelas vencidas', tela: 'parcelas_pendentes', gerar: parcelasPendentes },
  {
    chave: 'primeiro-pagamento',
    titulo: 'Pendentes do 1º pagamento',
    tela: 'pendencia_pagamento',
    gerar: contagem('primeiro-pagamento', 'Pendentes do 1º pagamento', 'apólices esperando o 1º pagamento', '/financeiro/primeiro-pagamento', () =>
      prisma.pendencia_pagamento.count({ where: { status: 'pendente' } }),
    ),
  },
  {
    chave: 'documentais',
    titulo: 'Pendências documentais',
    tela: 'pendencia_documento',
    gerar: contagem('documentais', 'Pendências documentais', 'documentos ou vistorias em aberto', '/administrativo/pendencias-documentais', () =>
      prisma.pendencia_documento.count({ where: { status: { in: ['pendente', 'enviado'] } } }),
    ),
  },
  {
    chave: 'importacao',
    titulo: 'Pendências de importação',
    tela: 'importacao_pendente',
    gerar: contagem('importacao', 'Pendências de importação', 'esperando o administrativo', '/administrativo/pendencias', () =>
      prisma.importacao_pendente.count({ where: { status: 'pendente' } }),
    ),
  },
];
CARTOES.push(
  { chave: 'canceladas', titulo: 'Canceladas no mês', tela: 'dashboard_producao', gerar: canceladasDoMes },
  { chave: 'renovacoes', titulo: 'Renovações em 30 dias', tela: 'dashboard_projecao', gerar: renovacoes30 },
  { chave: 'recebida', titulo: 'Comissão recebida no mês', tela: 'dashboard_comparativo', gerar: recebidaDoMes },
  {
    chave: 'cotacoes',
    titulo: 'Cotações em andamento',
    tela: 'cotacao',
    gerar: contagem('cotacoes', 'Cotações em andamento', 'cotações abertas no quadro', '/cotacoes', () =>
      prisma.cotacao.count({ where: { status: 'Em andamento' } }),
    ),
  },
  {
    chave: 'atendimentos',
    titulo: 'Atendimentos abertos',
    tela: 'atendimento',
    gerar: contagem('atendimentos', 'Atendimentos abertos', 'atendimentos e sinistros em aberto', '/atendimentos', () =>
      prisma.atendimento.count({ where: { status: { in: ['aberto', 'em_andamento'] } } }),
    ),
  },
);
const CHAVES = new Set(CARTOES.map((c) => c.chave));

/** Perfil ativo do usuário (perfil inativo não dá nada, como nas permissões). */
async function perfilDoUsuario(usuarioId: string): Promise<number | null> {
  const u = await prisma.user.findUnique({ where: { id: usuarioId }, select: { perfilId: true, perfil: { select: { ativo: true } } } });
  return u?.perfil?.ativo ? u.perfilId : null;
}

export async function resumoInicio(usuarioId: string): Promise<{ cartoes: CartaoInicio[] }> {
  const perfilId = await perfilDoUsuario(usuarioId);
  const [doPerfil, doUsuario] = await Promise.all([
    prisma.perfil_cartao_inicio.findMany({ where: { perfil_id: perfilId ?? -1 }, select: { cartao: true } }),
    prisma.usuario_cartao_inicio.findMany({ where: { usuario_id: usuarioId }, select: { cartao: true } }),
  ]);
  const escolhidos = new Set([...doPerfil, ...doUsuario].map((c) => c.cartao));
  const lista = CARTOES.filter((c) => escolhidos.has(c.chave));
  const pode = new Map(await Promise.all([...new Set(lista.map((c) => c.tela))].map(async (t) => [t, await usuarioPode(usuarioId, t, 'visualizar')] as const)));
  const cartoes = await Promise.all(lista.filter((c) => pode.get(c.tela)).map((c) => c.gerar()));
  return { cartoes };
}

/** Lista para as abas Início (perfil e usuário): cada cartão com o nome da tela que ele exige. */
async function catalogo() {
  const telas = await prisma.tela.findMany({ where: { codigo: { in: CARTOES.map((c) => c.tela) } }, select: { codigo: true, nome: true } });
  const nome = new Map(telas.map((t) => [t.codigo, t.nome]));
  return CARTOES.map((c) => ({ chave: c.chave, titulo: c.titulo, tela: nome.get(c.tela) ?? c.tela }));
}

const chavesValidas = (lista: unknown): string[] => {
  if (!Array.isArray(lista)) throw new ErroNegocio('Lista de cards inválida.');
  return [...new Set(lista.filter((c): c is string => typeof c === 'string' && CHAVES.has(c)))];
};

/** Aba Início de Perfis e permissões (09/12/2026). */
export async function cartoesDoPerfil(perfilIdBruto: string) {
  const perfilId = Number(perfilIdBruto);
  if (!Number.isInteger(perfilId) || !(await prisma.perfil.findUnique({ where: { id: perfilId }, select: { id: true } })))
    throw new ErroNegocio('Perfil não encontrado.', 404);
  const marcados = new Set((await prisma.perfil_cartao_inicio.findMany({ where: { perfil_id: perfilId }, select: { cartao: true } })).map((c) => c.cartao));
  return { cartoes: (await catalogo()).map((c) => ({ ...c, doPerfil: false, marcado: marcados.has(c.chave) })) };
}

export async function gravarCartoesDoPerfil(perfilIdBruto: string, lista: unknown, contexto: ContextoAuditoria) {
  const perfilId = Number(perfilIdBruto);
  if (!Number.isInteger(perfilId) || !(await prisma.perfil.findUnique({ where: { id: perfilId }, select: { id: true } })))
    throw new ErroNegocio('Perfil não encontrado.', 404);
  const chaves = chavesValidas(lista);
  await comUsuario(contexto, async (tx) => {
    await tx.perfil_cartao_inicio.deleteMany({ where: { perfil_id: perfilId, cartao: { notIn: chaves } } });
    await tx.perfil_cartao_inicio.createMany({ data: chaves.map((cartao) => ({ perfil_id: perfilId, cartao })), skipDuplicates: true });
  });
  return { ok: true };
}

/** Aba Início de Usuários (09/12/2026): os do perfil ficam travados; aqui marca os a mais. */
export async function cartoesDoUsuario(id: string) {
  if (!(await prisma.user.findUnique({ where: { id }, select: { id: true } }))) throw new ErroNegocio('Usuário não encontrado.', 404);
  const perfilId = await perfilDoUsuario(id);
  const [doPerfil, extras] = await Promise.all([
    prisma.perfil_cartao_inicio.findMany({ where: { perfil_id: perfilId ?? -1 }, select: { cartao: true } }),
    prisma.usuario_cartao_inicio.findMany({ where: { usuario_id: id }, select: { cartao: true } }),
  ]);
  const p = new Set(doPerfil.map((c) => c.cartao));
  const x = new Set(extras.map((c) => c.cartao));
  return { cartoes: (await catalogo()).map((c) => ({ ...c, doPerfil: p.has(c.chave), marcado: x.has(c.chave) })) };
}

export async function gravarCartoesDoUsuario(id: string, lista: unknown, contexto: ContextoAuditoria) {
  if (!(await prisma.user.findUnique({ where: { id }, select: { id: true } }))) throw new ErroNegocio('Usuário não encontrado.', 404);
  const chaves = chavesValidas(lista);
  await comUsuario(contexto, async (tx) => {
    await tx.usuario_cartao_inicio.deleteMany({ where: { usuario_id: id, cartao: { notIn: chaves } } });
    await tx.usuario_cartao_inicio.createMany({ data: chaves.map((cartao) => ({ usuario_id: id, cartao })), skipDuplicates: true });
  });
  return { ok: true };
}
