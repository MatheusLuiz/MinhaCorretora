import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';
import { traduzirErroBanco } from '../util/erros-banco';
import { idPositivo } from '../util/validacao';
import { cepApiHabilitada } from '../services/controles';
import { consultarMunicipioIbge } from '../services/enderecos';
import { camposEfetivos, type Campo, type Recurso } from './definicoes';

/**
 * Motor genérico dos cadastros de Configurações: regra de negócio. As rotas (e a permissão pela tela de
 * cada recurso) ficam em registries/rotas.ts; os campos de cada cadastro, em registries/definicoes.ts.
 *
 * Toda escrita passa por comUsuario: a auditoria registra quem fez. Erro do banco é traduzido aqui com o
 * nome do registro (r.singular) e sai como ErroNegocio, respondido pelo tratador global.
 */

/** Quem está operando (regras que dependem do usuário: consulta ao IBGE, o próprio perfil). */
export interface Operador {
  usuarioId: string;
  perfilId: number | null;
}

type Delegate = {
  findMany(args: unknown): Promise<Record<string, unknown>[]>;
  findUnique(args: unknown): Promise<Record<string, unknown> | null>;
  count(args: unknown): Promise<number>;
  create(args: unknown): Promise<Record<string, unknown>>;
  update(args: unknown): Promise<Record<string, unknown>>;
  updateMany(args: unknown): Promise<unknown>;
  delete(args: unknown): Promise<Record<string, unknown>>;
};

const delegate = (cliente: unknown, r: Recurso) => (cliente as Record<string, Delegate>)[r.modelo]!;

/** Regra do cadastro recusou: 400 { erro: "invalido", mensagem }. */
class ErroValidacao extends ErroNegocio {}

const TAMANHO_PAGINA = 50;

// ─────────────────────────── Regras específicas ───────────────────────────

interface Regras {
  /** Antes de criar/editar, FORA da transação (consultas externas). Pode ajustar `dados`. */
  preparar?: (dados: Record<string, unknown>, operador: Operador) => Promise<void>;
  /** Antes de criar/editar (dentro da transação). */
  antesDeSalvar?: (tx: Prisma.TransactionClient, dados: Record<string, unknown>, atual: Record<string, unknown> | null) => Promise<void>;
  /** Antes de desabilitar ou excluir. Lança ErroValidacao para impedir. */
  antesDeRemover?: (registro: Record<string, unknown>, operador: Operador, acao: 'desabilitar' | 'excluir') => Promise<void>;
}

const REGRAS: Record<string, Regras> = {
  'grupos-cliente': {
    async antesDeSalvar(tx, dados, atual) {
      if (atual?.padrao === true && dados.padrao === false) {
        throw new ErroValidacao('Sempre precisa haver um grupo padrão. Marque outro grupo como padrão; este será desmarcado sozinho.');
      }
      if (dados.padrao === true) {
        // Só um padrão: desmarca o anterior na mesma transação.
        await tx.grupo_cliente.updateMany({ where: { padrao: true, ...(atual ? { NOT: { id: atual.id as number } } : {}) }, data: { padrao: false } });
      }
    },
    async antesDeRemover(registro, _operador, acao) {
      if (registro.padrao)
        throw new ErroValidacao(
          `Este é o grupo padrão e não pode ser ${acao === 'excluir' ? 'excluído' : 'desabilitado'}. Marque outro grupo como padrão antes.`,
        );
    },
  },
  municipios: {
    // Com a consulta por API ligada, nome e estado vêm SEMPRE do IBGE (o
    // formulário já preenche; aqui o servidor confere — não dá para gravar
    // um código com nome de outra cidade).
    async preparar(dados, operador) {
      if (!(await cepApiHabilitada())) return;
      const codigo = dados.codigo_ibge as number;
      const m = await consultarMunicipioIbge(codigo, operador.usuarioId);
      if (!m) throw new ErroValidacao(`Código IBGE ${codigo} não encontrado no IBGE.`);
      const estado = await prisma.estado.findUnique({ where: { sigla: m.uf }, select: { id: true } });
      if (!estado) throw new ErroValidacao(`O estado ${m.uf} não está cadastrado (Endereços › Estados).`);
      dados.nome = m.nome;
      dados.estado_id = estado.id;
    },
  },
  'grupos-producao': {
    // Os 4 da regra (têm código) são sempre grupo de produção (usuário, 10/11/2026).
    async antesDeSalvar(_tx, dados) {
      // A lista é só de grupos de produção (usuário, 11/11/2026: a origem do cliente saiu daqui).
      dados.uso_producao = true;
    },
    async antesDeRemover(registro, _operador, acao) {
      if (registro.codigo && acao === 'excluir') {
        throw new ErroValidacao('Este é um grupo de produção da regra do sistema e não pode ser excluído. Você pode mudar o nome.');
      }
    },
  },
  'status-cliente': {
    // A regra é oculta na tela: um status automático (Ativo/Inativo) não pode sumir sem querer.
    async antesDeRemover(registro, _operador, acao) {
      if (registro.regra) {
        throw new ErroValidacao(
          `Este status é calculado pelo sistema e não pode ser ${acao === 'excluir' ? 'excluído' : 'desabilitado'}. Você pode mudar o nome e a descrição.`,
        );
      }
    },
  },
  perfis: {
    async antesDeRemover(registro, operador, acao) {
      if (registro.id === operador.perfilId) {
        throw new ErroValidacao(`Você não pode ${acao} o seu próprio perfil.`);
      }
    },
  },
};

// ─────────────────────────── Validação ───────────────────────────

function converterCampo(campo: Campo, bruto: unknown): unknown {
  const vazio = bruto === undefined || bruto === null || (typeof bruto === 'string' && bruto.trim() === '');

  if (campo.tipo === 'booleano') return bruto === true || bruto === 'true';

  if (campo.detalhe) return converterDetalhe(campo, bruto);

  if (campo.ligacao) {
    const lista = Array.isArray(bruto) ? bruto : [];
    return [...new Set(lista.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  }

  if (campo.tipo === 'multisselecao') {
    const lista = Array.isArray(bruto) ? bruto : [];
    const validos = new Set((campo.opcoes ?? []).map((o) => String(o.valor)));
    const filtrados = lista.filter((v) => validos.has(String(v)));
    const numericos = (campo.opcoes ?? []).every((o) => typeof o.valor === 'number');
    return numericos ? filtrados.map(Number) : filtrados.map(String);
  }

  if (vazio) {
    if (campo.obrigatorio) throw new ErroValidacao(`Preencha "${campo.rotulo}".`);
    return null;
  }

  switch (campo.tipo) {
    case 'numero': {
      const n = Number(bruto);
      if (!Number.isInteger(n)) throw new ErroValidacao(`"${campo.rotulo}" deve ser um número inteiro.`);
      if (campo.minimo !== undefined && n < campo.minimo) throw new ErroValidacao(`"${campo.rotulo}" deve ser no mínimo ${campo.minimo}.`);
      if (campo.maximo !== undefined && n > campo.maximo) throw new ErroValidacao(`"${campo.rotulo}" deve ser no máximo ${campo.maximo}.`);
      return n;
    }
    case 'referencia': {
      const n = Number(bruto);
      if (!Number.isInteger(n) || n <= 0) throw new ErroValidacao(`Selecione "${campo.rotulo}".`);
      return n;
    }
    case 'selecao': {
      const v = String(bruto);
      if (!(campo.opcoes ?? []).some((o) => String(o.valor) === v)) throw new ErroValidacao(`Opção inválida em "${campo.rotulo}".`);
      return v;
    }
    case 'cnpj':
      return String(bruto)
        .replace(/[^0-9A-Za-z]/g, '')
        .toUpperCase();
    case 'cpf': {
      const cpf = String(bruto).replace(/\D/g, '').padStart(11, '0');
      if (cpf.length !== 11) throw new ErroValidacao(`"${campo.rotulo}" deve ter 11 dígitos.`);
      return cpf;
    }
    case 'data': {
      const t = String(bruto).slice(0, 10);
      const d = new Date(`${t}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(d.getTime())) throw new ErroValidacao(`Data inválida em "${campo.rotulo}".`);
      if (d.getUTCFullYear() < 1900 || d > new Date()) throw new ErroValidacao(`Data fora do intervalo em "${campo.rotulo}".`);
      return d;
    }
    case 'cep': {
      const cep = String(bruto).replace(/\D/g, '');
      if (cep.length !== 8) throw new ErroValidacao('CEP deve ter 8 dígitos.');
      return cep;
    }
    case 'url': {
      const u = String(bruto).trim();
      if (!/^https?:\/\/\S+$/.test(u)) throw new ErroValidacao(`"${campo.rotulo}" deve começar com http:// ou https://.`);
      if (campo.max && u.length > campo.max) throw new ErroValidacao(`"${campo.rotulo}" pode ter no máximo ${campo.max} caracteres.`);
      return u;
    }
    default: {
      let t = String(bruto).trim().replace(/\s+/g, ' ');
      if (campo.tipo === 'texto_longo') t = String(bruto).trim();
      if (campo.maiusculas) t = t.toUpperCase();
      if (campo.minusculas) t = t.toLowerCase();
      if (campo.max && t.length > campo.max) throw new ErroValidacao(`"${campo.rotulo}" pode ter no máximo ${campo.max} caracteres.`);
      return t;
    }
  }
}

/**
 * detalhe_ligacao: [{ id do alvo, coluna: valor }] -> lista validada (percentual com 2 casas,
 * booleano que exige outra coluna preenchida, referência = id). O id do alvo vem em `id`.
 */
function converterDetalhe(campo: Campo, bruto: unknown): Record<string, unknown>[] {
  const lista = Array.isArray(bruto) ? bruto : [];
  const vistos = new Set<number>();
  const saida: Record<string, unknown>[] = [];
  for (const item of lista) {
    if (!item || typeof item !== 'object') continue;
    const linha = item as Record<string, unknown>;
    const alvo = Number(linha.id);
    if (!Number.isInteger(alvo) || alvo <= 0 || vistos.has(alvo)) continue;
    vistos.add(alvo);
    const rotuloLinha = typeof linha.rotulo === 'string' && linha.rotulo ? `${linha.rotulo}: ` : '';
    const dados: Record<string, unknown> = { id: alvo };
    for (const col of campo.detalhe!.colunas) {
      const v = linha[col.nome];
      const vazio = v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
      if (col.tipo === 'booleano') {
        dados[col.nome] = v === true || v === 'true';
        continue;
      }
      if (vazio) {
        dados[col.nome] = null;
        continue;
      }
      const n = Number(typeof v === 'string' ? v.replace(',', '.') : v);
      if (col.tipo === 'referencia') {
        if (!Number.isInteger(n) || n <= 0) throw new ErroValidacao(`${rotuloLinha}opção inválida em "${col.rotulo}".`);
        dados[col.nome] = n;
        continue;
      }
      const maximo = col.maximo ?? 100;
      if (!Number.isFinite(n) || n < 0 || n > maximo) throw new ErroValidacao(`${rotuloLinha}"${col.rotulo}" deve ficar entre 0 e ${maximo}.`);
      dados[col.nome] = Math.round(n * 100) / 100;
    }
    for (const col of campo.detalhe!.colunas) {
      if (col.tipo === 'booleano' && col.exige && dados[col.nome] === true && dados[col.exige] === null) {
        const exigida = campo.detalhe!.colunas.find((c) => c.nome === col.exige)?.rotulo ?? col.exige;
        throw new ErroValidacao(`${rotuloLinha}para marcar "${col.rotulo}", preencha "${exigida}".`);
      }
    }
    saida.push(dados);
  }
  return saida;
}

/** Valida e converte a entrada pelos campos que valem agora (variáveis de controle). */
async function normalizar(r: Recurso, corpo: unknown): Promise<Record<string, unknown>> {
  const entrada = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;
  const campos = await comOpcoesDeLigacao(camposEfetivos(r, await cepApiHabilitada()));
  const dados: Record<string, unknown> = {};
  for (const campo of campos) {
    // Campo travado (preenchido por consulta) não precisa vir preenchido: o `preparar` completa.
    dados[campo.nome] = converterCampo(campo.travado ? { ...campo, obrigatorio: false } : campo, entrada[campo.nome]);
  }
  return dados;
}

interface Ligacoes {
  listas: Map<Campo, number[]>;
  /** detalhe_ligacao: campo de detalhe -> linhas validadas */
  detalhes: Map<Campo, Record<string, unknown>[]>;
}

/** Tira dos dados os campos de ligação (N:N) e seus detalhes: vão para a tabela de ligação, não para o registro. */
function separarLigacoes(r: Recurso, dados: Record<string, unknown>): Ligacoes {
  const listas = new Map<Campo, number[]>();
  const detalhes = new Map<Campo, Record<string, unknown>[]>();
  for (const c of r.campos) {
    if (c.ligacao) listas.set(c, (dados[c.nome] as number[] | undefined) ?? []);
    else if (c.detalhe) detalhes.set(c, (dados[c.nome] as Record<string, unknown>[] | undefined) ?? []);
    else continue;
    delete dados[c.nome];
  }
  return { listas, detalhes };
}

type DelegateLigacao = {
  deleteMany(a: unknown): Promise<unknown>;
  findMany(a: unknown): Promise<Record<string, number>[]>;
  createMany(a: unknown): Promise<unknown>;
  updateMany(a: unknown): Promise<unknown>;
};

/**
 * Deixa a tabela de ligação igual à lista escolhida (apaga as desmarcadas, cria as novas; as que
 * continuam marcadas ficam, com o que já tinham). Depois grava os detalhes de cada linha marcada.
 */
async function gravarLigacoes(tx: Prisma.TransactionClient, r: Recurso, id: number, { listas, detalhes }: Ligacoes) {
  for (const [c, ids] of listas) {
    const l = c.ligacao!;
    const d = (tx as unknown as Record<string, DelegateLigacao>)[l.modelo]!;
    await d.deleteMany({ where: { [l.dono]: id, [l.alvo]: { notIn: ids } } });
    const ja = new Set((await d.findMany({ where: { [l.dono]: id }, select: { [l.alvo]: true } })).map((x) => x[l.alvo]));
    const novos = ids.filter((x) => !ja.has(x));
    if (novos.length) await d.createMany({ data: novos.map((x) => ({ [l.dono]: id, [l.alvo]: x })) });
  }
  for (const [c, linhas] of detalhes) {
    const dono = r.campos.find((x) => x.nome === c.detalhe!.campoLigacao && x.ligacao);
    if (!dono) continue;
    const l = dono.ligacao!;
    const marcados = new Set(listas.get(dono) ?? []);
    const d = (tx as unknown as Record<string, DelegateLigacao>)[l.modelo]!;
    for (const { id: alvo, ...colunas } of linhas) {
      if (!marcados.has(alvo as number)) continue; // ramo desmarcado: a linha já saiu
      await d.updateMany({ where: { [l.dono]: id, [l.alvo]: alvo }, data: colunas });
    }
  }
}

/** Opções dos campos de ligação (os ativos do modelo alvo) e das seleções com opções vindas do banco. */
async function comOpcoesDeLigacao(campos: Campo[]): Promise<Campo[]> {
  return Promise.all(
    campos.map(async (c) => {
      if (c.opcoesDoBanco) {
        const o = c.opcoesDoBanco;
        const d = (prisma as unknown as Record<string, Delegate>)[o.modelo]!;
        const linhas = await d.findMany({ orderBy: o.ordenarPor ?? { [o.rotulo]: 'asc' }, select: { [o.valor]: true, [o.rotulo]: true } });
        return { ...c, opcoes: [...(c.opcoes ?? []), ...linhas.map((x) => ({ valor: String(x[o.valor]), rotulo: String(x[o.rotulo]) }))] };
      }
      if (!c.ligacao) return c;
      const d = (prisma as unknown as Record<string, Delegate>)[c.ligacao.alvoModelo]!;
      const linhas = await d.findMany({ where: { ativo: true }, orderBy: { [c.ligacao.exibir]: 'asc' }, select: { id: true, [c.ligacao.exibir]: true } });
      return { ...c, opcoes: linhas.map((x) => ({ valor: x.id as number, rotulo: String(x[c.ligacao!.exibir]) })) };
    }),
  );
}

function incluirReferencias(r: Recurso) {
  const include: Record<string, unknown> = {};
  for (const c of r.campos) if (c.referencia) include[c.referencia.relacao] = { select: { [c.referencia.exibir]: true } };
  for (const c of r.campos) {
    if (!c.ligacao) continue;
    // Colunas de detalhe desta ligação (ex.: comissão de cada ramo) vêm junto.
    const extras = Object.fromEntries(
      r.campos.filter((x) => x.detalhe?.campoLigacao === c.nome).flatMap((x) => x.detalhe!.colunas.map((col) => [col.nome, true])),
    );
    include[c.ligacao.relacao] = {
      select: { [c.ligacao.alvo]: true, ...extras, [c.ligacao.alvoRelacao]: { select: { [c.ligacao.exibir]: true } } },
      orderBy: { [c.ligacao.alvoRelacao]: { [c.ligacao.exibir]: 'asc' } },
    };
  }
  return Object.keys(include).length ? include : undefined;
}

/** Valor de um campo detalhe_ligacao a partir das linhas da ligação (Decimal -> número). */
function linhasDoDetalhe(r: Recurso, c: Campo, item: Record<string, unknown>) {
  const dono = r.campos.find((x) => x.nome === c.detalhe!.campoLigacao && x.ligacao);
  if (!dono) return [];
  const l = dono.ligacao!;
  const linhas = (item[l.relacao] as Record<string, unknown>[] | undefined) ?? [];
  return linhas.map((x) => {
    const saida: Record<string, unknown> = { id: x[l.alvo], rotulo: (x[l.alvoRelacao] as Record<string, unknown> | undefined)?.[l.exibir] ?? '' };
    for (const col of c.detalhe!.colunas) {
      const v = x[col.nome];
      saida[col.nome] = col.tipo === 'percentual' && v !== null && v !== undefined ? Number(v) : (v ?? null);
    }
    return saida;
  });
}

function comRotulos(r: Recurso, item: Record<string, unknown>) {
  const saida: Record<string, unknown> = { ...item };
  // Detalhes primeiro: leem a relação da ligação, que sai do registro logo abaixo.
  for (const c of r.campos) if (c.detalhe) saida[c.nome] = linhasDoDetalhe(r, c, item);
  for (const c of r.campos) {
    if (c.ligacao) {
      const linhas = (item[c.ligacao.relacao] as Record<string, unknown>[] | undefined) ?? [];
      saida[c.nome] = linhas.map((x) => x[c.ligacao!.alvo]);
      saida[`${c.nome}__rotulo`] = linhas.map((x) => (x[c.ligacao!.alvoRelacao] as Record<string, unknown>)[c.ligacao!.exibir]).join(', ');
      delete saida[c.ligacao.relacao];
      continue;
    }
    if (!c.referencia) continue;
    const rel = item[c.referencia.relacao] as Record<string, unknown> | null | undefined;
    saida[`${c.nome}__rotulo`] = rel ? rel[c.referencia.exibir] : null;
    delete saida[c.referencia.relacao];
  }
  return saida;
}

// ─────────────────────────── Operações ───────────────────────────

/** Erro do banco vira ErroNegocio com o nome do registro (duplicado, em uso, não encontrado...). */
async function traduzindo<T>(r: Recurso, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (erro) {
    if (erro instanceof ErroNegocio) throw erro;
    const t = traduzirErroBanco(erro, r.singular);
    if (t) throw new ErroNegocio(t.corpo.mensagem, t.status, t.corpo.erro);
    throw erro;
  }
}

function idDoRegistro(idTexto: unknown): number {
  const id = idPositivo(idTexto);
  if (!id) throw new ErroValidacao('Identificador inválido.');
  return id;
}

/** Registro atual dentro da transação, ou "não encontrado" (traduzido como 404). */
async function atualOuErro(tx: Prisma.TransactionClient, r: Recurso, id: number) {
  const atual = await delegate(tx, r).findUnique({ where: { id } });
  if (!atual) throw Object.assign(new Error('não encontrado'), { code: 'P2025' });
  return atual;
}

/** Campos (com as opções do banco) para a tela montar o formulário. */
export async function definicao(r: Recurso, permissoes: { incluir: boolean; editar: boolean; excluir: boolean }) {
  const cepApi = await cepApiHabilitada();
  return {
    chave: r.chave,
    titulo: r.titulo,
    singular: r.singular,
    campos: await comOpcoesDeLigacao(camposEfetivos(r, cepApi)),
    abas: r.abas,
    permissoes,
    controles: { cepApi },
  };
}

/** Lista com busca, situação (ativos | desabilitados) e página. */
export async function listar(r: Recurso, q: { busca?: string; situacao?: string; pagina?: string }) {
  const busca = q.busca?.trim();
  const pagina = Math.max(1, Number(q.pagina) || 1);

  const where: Record<string, unknown> = {};
  if (q.situacao === 'ativos') where.ativo = true;
  if (q.situacao === 'desabilitados') where.ativo = false;
  if (busca) where.OR = r.busca.map((campo) => ({ [campo]: { contains: busca, mode: 'insensitive' } }));

  const d = delegate(prisma, r);
  const [itens, total] = await Promise.all([
    d.findMany({ where, orderBy: r.ordenarPor, include: incluirReferencias(r), skip: (pagina - 1) * TAMANHO_PAGINA, take: TAMANHO_PAGINA }),
    d.count({ where }),
  ]);
  return { itens: itens.map((i) => comRotulos(r, i)), total, pagina, tamanhoPagina: TAMANHO_PAGINA };
}

/** {id, rotulo} dos ativos, para os selects. */
export async function opcoes(r: Recurso) {
  const linhas = await delegate(prisma, r).findMany({ where: { ativo: true }, select: r.opcao.select, orderBy: r.ordenarPor, take: 2000 });
  return linhas.map((l) => ({ id: l.id, rotulo: r.opcao.rotulo(l) }));
}

export function criar(r: Recurso, corpo: unknown, operador: Operador, contexto: ContextoAuditoria) {
  return traduzindo(r, async () => {
    const dados = await normalizar(r, corpo);
    await REGRAS[r.chave]?.preparar?.(dados, operador);
    const ligacoes = separarLigacoes(r, dados);
    return comUsuario(contexto, async (tx) => {
      await REGRAS[r.chave]?.antesDeSalvar?.(tx, dados, null);
      const novo = await delegate(tx, r).create({ data: dados });
      await gravarLigacoes(tx, r, novo.id as number, ligacoes);
      return novo;
    });
  });
}

export function editar(r: Recurso, idTexto: unknown, corpo: unknown, operador: Operador, contexto: ContextoAuditoria) {
  return traduzindo(r, async () => {
    const id = idDoRegistro(idTexto);
    const dados = await normalizar(r, corpo);
    await REGRAS[r.chave]?.preparar?.(dados, operador);
    const ligacoes = separarLigacoes(r, dados);
    return comUsuario(contexto, async (tx) => {
      const atual = await atualOuErro(tx, r, id);
      await REGRAS[r.chave]?.antesDeSalvar?.(tx, dados, atual);
      const salvo = await delegate(tx, r).update({ where: { id }, data: dados });
      await gravarLigacoes(tx, r, id, ligacoes);
      return salvo;
    });
  });
}

/** Desabilita / habilita (desabilitar passa pela regra de remoção do cadastro). */
export function alterarAtivo(r: Recurso, idTexto: unknown, ativo: boolean, operador: Operador, contexto: ContextoAuditoria) {
  return traduzindo(r, async () => {
    const id = idDoRegistro(idTexto);
    return comUsuario(contexto, async (tx) => {
      const atual = await atualOuErro(tx, r, id);
      if (!ativo) await REGRAS[r.chave]?.antesDeRemover?.(atual, operador, 'desabilitar');
      return delegate(tx, r).update({ where: { id }, data: { ativo } });
    });
  });
}

/** Exclui (o banco bloqueia se estiver em uso: vira 409 "em uso"). */
export function excluir(r: Recurso, idTexto: unknown, operador: Operador, contexto: ContextoAuditoria) {
  return traduzindo(r, async () => {
    const id = idDoRegistro(idTexto);
    await comUsuario(contexto, async (tx) => {
      const atual = await atualOuErro(tx, r, id);
      await REGRAS[r.chave]?.antesDeRemover?.(atual, operador, 'excluir');
      await delegate(tx, r).delete({ where: { id } });
    });
  });
}
