import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { comUsuario } from '../lib/auditoria';
import { consultarDocumento, digitosValidos, normalizarDocumento } from '../lib/documentos';
import { traduzirErroBanco } from '../lib/erros-banco';
import { contextoDaRequisicao, exigirLogin, exigirPermissao, usuarioPode } from '../lib/permissao';
import { situacaoDoCliente } from '../lib/situacao-cliente';
import { MENSAGEM_SEM_VENDA, grupoSemVenda, marcacoesDoCliente, nomeDoGrupo } from '../lib/marcacoes-cliente';
import { gruposDaCotacao } from '../lib/grupo-cotacao';
import { ehProdutoAtivo, produtosAtivos } from '../lib/produtos-ativos';
import { MENSAGEM_SEM_FUNCIONARIO, operadorProdutor, type Operador } from '../lib/operador';

/**
 * Cadastro de cliente (tela "pessoa"), usado pela modal "Novo cliente".
 *
 * Regras (usuário, 06/11/2026):
 *  - CPF (PF) ou CNPJ (PJ), único no sistema; o tipo sai do tamanho do documento.
 *  - PF: nascimento, sexo, estado civil, RG, profissão. PJ: nome fantasia,
 *    inscrição estadual, responsável. (nome = razão social na PJ)
 *  - Grupo de ORIGEM (grupo_cliente; 11/11/2026): o padrão (Escritório), se não vier.
 *  - Vários telefones e e-mails, um principal de cada.
 *  - Endereço pelo CEP: logradouro da base ou digitado (criado no município).
 *  - Ramos de interesse (pessoa_ramo) e, para cada ramo, cotação aberta já no
 *    cadastro (do usuário logado, `Em andamento`) — exige incluir em `cotacao`.
 * Tudo grava numa transação só, auditada com o usuário.
 */

export const ESTADOS_CIVIS = ['solteiro', 'casado', 'uniao_estavel', 'divorciado', 'separado', 'viuvo'] as const;
export const TIPOS_TELEFONE = ['celular', 'fixo', 'comercial'] as const;
export const TIPOS_LOGRADOURO = ['Rua', 'Avenida', 'Travessa', 'Alameda', 'Praça', 'Rodovia', 'Estrada', 'Largo', 'Viela', 'Servidão', 'Outro'];

class ErroCliente extends Error {
  constructor(
    mensagem: string,
    public status = 400,
  ) {
    super(mensagem);
  }
}

interface TelefoneEntrada {
  tipo?: string;
  numero?: string;
  whatsapp?: boolean;
  principal?: boolean;
}
interface EmailEntrada {
  email?: string;
  principal?: boolean;
}
interface EnderecoEntrada {
  cep?: string;
  logradouroId?: number | null;
  municipioId?: number | null;
  tipo?: string;
  logradouro?: string;
  bairro?: string;
  numero?: string;
  complemento?: string;
}
export interface ClienteEntrada {
  documento?: string;
  nome?: string;
  grupoClienteId?: number | string | null;
  /** Grupo de ORIGEM é o grupoClienteId (VIP é um grupo). Especial: marca de vez, com motivo (11/11/2026) */
  especial?: boolean;
  especialMotivo?: string;
  observacao?: string;
  dataNascimento?: string;
  sexo?: string;
  estadoCivil?: string;
  rg?: string;
  profissao?: string;
  nomeFantasia?: string;
  inscricaoEstadual?: string;
  responsavel?: string;
  telefones?: TelefoneEntrada[];
  emails?: EmailEntrada[];
  endereco?: EnderecoEntrada | null;
  ramos?: (number | string)[];
  cotacoes?: CotacaoEntrada[];
}
interface CotacaoEntrada {
  ramoId?: number | string;
  tipoSeguroId?: number | string;
  seguradoras?: (number | string)[];
  observacao?: string;
  /** Ramo com veículo: grupo de produção (ver lib/grupo-cotacao.ts) — 11/11/2026 */
  grupoProducaoId?: number | string | null;
  /** Loja ou PA da Credi que o grupo pede */
  localId?: number | string | null;
  /** Produtor que está efetivando: f<id> (funcionário) ou l<id> (produtor de loja) */
  produtor?: string | null;
  /** Renovação (25/11/2026): apólice do cliente que esta cotação renova; vazio = não está no sistema */
  apoliceRenovadaId?: number | string | null;
}

const texto = (v: unknown, max = 200): string | null => {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (t.length > max) throw new ErroCliente(`Texto maior que ${max} caracteres.`);
  return t || null;
};
const inteiro = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Razão social da última consulta do CNPJ que a API confirmou (consulta_documento),
 * vencida ou não — é o nome oficial até alguém consultar de novo. null = nunca validado.
 */
export async function razaoSocialValidada(cnpj: string): Promise<string | null> {
  const c = await prisma.consulta_documento.findFirst({
    where: { documento: cnpj, tipo: 'CNPJ', NOT: { situacao: 'INVÁLIDO' } },
    orderBy: { consultado_em: 'desc' },
    select: { dados_retorno: true },
  });
  const razao = (c?.dados_retorno as { razao_social?: unknown } | null)?.razao_social;
  return typeof razao === 'string' && razao.trim() ? razao.trim().replace(/\s+/g, ' ') : null;
}

/** Valida e normaliza a entrada. `documentoFixo`: na edição o documento não muda. */
async function preparar(e: ClienteEntrada, documentoFixo: { documento: string; tipo: 'PF' | 'PJ' } | undefined, usuarioId: string) {
  // Documento
  let documento: string;
  let tipo: 'PF' | 'PJ';
  if (documentoFixo) {
    ({ documento, tipo } = documentoFixo);
  } else {
    const bruto = String(e.documento ?? '');
    const so = bruto.replace(/[^0-9A-Za-z]/g, '');
    if (so.length === 11) tipo = 'PF';
    else if (so.length === 14) tipo = 'PJ';
    else throw new ErroCliente('Informe um CPF (11 dígitos) ou CNPJ (14 caracteres).');
    documento = normalizarDocumento(tipo === 'PF' ? 'CPF' : 'CNPJ', bruto);
    if (!(await digitosValidos(tipo === 'PF' ? 'CPF' : 'CNPJ', documento))) {
      throw new ErroCliente(`${tipo === 'PF' ? 'CPF' : 'CNPJ'} inválido: os dígitos verificadores não conferem.`);
    }
  }

  // PJ com CNPJ validado na API: a razão social é a da Receita, não a digitada
  // (só muda consultando a API de novo). Sem consulta (API desligada/fora), vale a digitada.
  const razaoValidada = tipo === 'PJ' ? await razaoSocialValidada(documento) : null;
  const nome = razaoValidada ?? texto(e.nome, 200);
  if (!nome) throw new ErroCliente(tipo === 'PF' ? 'Informe o nome do cliente.' : 'Informe a razão social.');

  const grupoClienteId = inteiro(e.grupoClienteId);

  // A "origem" do cliente (pessoa.origem_*) saiu da tela (usuário, 11/11/2026): o grupo de origem
  // (grupo_cliente) diz de onde ele veio; loja e PA da Credi ficam na produção (canal da apólice).
  // As colunas antigas não são mais gravadas pela tela (o que já existe fica no banco).
  // Especial (usuário, 11/11/2026): marcado uma vez, fica para sempre e exige o motivo. Quem já é
  // Especial não muda (o PUT ignora; o trigger trg_especial também barra).
  const especial = e.especial === true;
  const especialMotivo = especial ? texto(e.especialMotivo, 1000) : null;
  if (especial && !especialMotivo) throw new ErroCliente('Informe o motivo de marcar o cliente como Especial.');

  // PF
  let dataNascimento: Date | null = null;
  let sexo: string | null = null;
  let estadoCivil: string | null = null;
  if (tipo === 'PF') {
    if (e.dataNascimento) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.dataNascimento)) throw new ErroCliente('Data de nascimento inválida.');
      dataNascimento = new Date(`${e.dataNascimento}T00:00:00Z`);
      if (Number.isNaN(dataNascimento.getTime()) || dataNascimento > new Date() || dataNascimento.getUTCFullYear() < 1900) {
        throw new ErroCliente('Data de nascimento inválida.');
      }
    }
    sexo = texto(e.sexo, 1);
    if (sexo && sexo !== 'M' && sexo !== 'F') throw new ErroCliente('Sexo inválido.');
    estadoCivil = texto(e.estadoCivil, 20);
    if (estadoCivil && !(ESTADOS_CIVIS as readonly string[]).includes(estadoCivil)) throw new ErroCliente('Estado civil inválido.');
  }

  // Telefones
  const telefones = (e.telefones ?? [])
    .map((t) => ({ tipo: String(t.tipo ?? 'celular'), numero: String(t.numero ?? '').replace(/\D/g, ''), whatsapp: t.whatsapp === true, principal: t.principal === true }))
    .filter((t) => t.numero !== '');
  const vistosTel = new Set<string>();
  for (const t of telefones) {
    if (!(TIPOS_TELEFONE as readonly string[]).includes(t.tipo)) throw new ErroCliente('Tipo de telefone inválido.');
    if (!/^[1-9]\d\d{8,9}$/.test(t.numero)) throw new ErroCliente(`Telefone inválido: ${t.numero}. Use DDD + número (10 ou 11 dígitos).`);
    if (vistosTel.has(t.numero)) throw new ErroCliente(`Telefone repetido: ${t.numero}.`);
    vistosTel.add(t.numero);
  }
  ajustarPrincipal(telefones);

  // E-mails
  const emails = (e.emails ?? [])
    .map((m) => ({ email: String(m.email ?? '').trim().toLowerCase(), principal: m.principal === true }))
    .filter((m) => m.email !== '');
  const vistosEmail = new Set<string>();
  for (const m of emails) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.email) || m.email.length > 200) throw new ErroCliente(`E-mail inválido: ${m.email}.`);
    if (vistosEmail.has(m.email)) throw new ErroCliente(`E-mail repetido: ${m.email}.`);
    vistosEmail.add(m.email);
  }
  ajustarPrincipal(emails);

  // Endereço (opcional; se veio o CEP, o resto é exigido)
  let endereco: null | { cep: string | null; logradouroId: number | null; municipioId: number | null; tipo: string; logradouro: string | null; bairro: string | null; numero: string | null; complemento: string | null } = null;
  const en = e.endereco;
  if (en && (en.cep || en.logradouroId || en.logradouro)) {
    const cep = String(en.cep ?? '').replace(/\D/g, '') || null;
    if (cep && cep.length !== 8) throw new ErroCliente('CEP deve ter 8 dígitos.');
    const logradouroId = inteiro(en.logradouroId);
    const municipioId = inteiro(en.municipioId);
    const tipoLog = texto(en.tipo, 30) ?? 'Rua';
    const logradouro = texto(en.logradouro, 150);
    if (!logradouroId) {
      if (!municipioId) throw new ErroCliente('Selecione o município do endereço.');
      if (!logradouro) throw new ErroCliente('Informe o logradouro (rua, avenida...).');
      if (!TIPOS_LOGRADOURO.includes(tipoLog)) throw new ErroCliente('Tipo de logradouro inválido.');
    }
    endereco = { cep, logradouroId, municipioId, tipo: tipoLog, logradouro, bairro: texto(en.bairro, 100), numero: texto(en.numero, 20), complemento: texto(en.complemento, 100) };
  }

  // Ramos de interesse e cotações novas (uma por ramo, só de ramo marcado)
  // Cotação nova (usuário, 11/11/2026): UM ramo por vez — tipo, ramo, grupo (ramo com veículo) com a
  // loja / PA que ele pede e o produtor que está efetivando. O ramo entra nos ramos de interesse.
  if ((e.cotacoes ?? []).length > 1) throw new ErroCliente('Abra uma cotação (um ramo) por vez.');
  const cotacoes = [];
  if ((e.cotacoes ?? []).length) {
    const operador = await operadorProdutor(usuarioId);
    for (const c of e.cotacoes ?? []) cotacoes.push(await prepararCotacao(c, operador));
  }
  const ramos = [...new Set([...(e.ramos ?? []).map(inteiro).filter((x): x is number => x !== null), ...cotacoes.map((c) => c.ramoId)])];

  return {
    documento,
    tipo,
    ramos,
    cotacoes,
    dados: {
      nome,
      ...(grupoClienteId ? { grupo_cliente_id: grupoClienteId } : {}),
      ...(especial ? { especial: true, especial_motivo: especialMotivo } : {}),
      observacao: texto(e.observacao, 2000),
      data_nascimento: dataNascimento,
      sexo,
      estado_civil: estadoCivil,
      rg: tipo === 'PF' ? texto(e.rg, 20) : null,
      profissao: tipo === 'PF' ? texto(e.profissao, 100) : null,
      nome_fantasia: tipo === 'PJ' ? texto(e.nomeFantasia, 200) : null,
      inscricao_estadual: tipo === 'PJ' ? texto(e.inscricaoEstadual, 20)?.toUpperCase() ?? null : null,
      responsavel: tipo === 'PJ' ? texto(e.responsavel, 150) : null,
    },
    telefones,
    emails,
    endereco,
  };
}

/** Exatamente um principal (o marcado, ou o primeiro). */
function ajustarPrincipal<T extends { principal: boolean }>(lista: T[]) {
  const idx = Math.max(0, lista.findIndex((x) => x.principal));
  lista.forEach((x, i) => (x.principal = i === idx));
}

type Preparado = Awaited<ReturnType<typeof preparar>>;

/** Valida a cotação nova: tipo, ramo, grupo + local (ramo com veículo) e produtor. */
async function prepararCotacao(c: CotacaoEntrada, operador: Operador) {
  const tipoSeguroId = inteiro(c.tipoSeguroId);
  if (!tipoSeguroId) throw new ErroCliente('Informe o tipo de seguro (Seguro novo, Renovação ou Prospecção).');
  const ramoId = inteiro(c.ramoId);
  const ramo = ramoId ? await prisma.ramo.findFirst({ where: { id: ramoId, ativo: true }, select: { id: true, nome: true, dados_veiculo: true } }) : null;
  if (!ramo) throw new ErroCliente('Escolha o ramo da cotação.');
  let canalId: number | null = null;
  let lojaId: number | null = null;
  let paId: number | null = null;
  let deLoja = false;
  let grupoProducaoId: number | null = null;
  let semCotacao = false;
  if (ramo.dados_veiculo) {
    const grupoId = inteiro(c.grupoProducaoId);
    const g = grupoId ? (await gruposDaCotacao()).find((x) => x.id === grupoId) : null;
    if (!g) throw new ErroCliente(`Escolha o grupo de produção da cotação de ${ramo.nome}.`);
    canalId = g.canalId;
    grupoProducaoId = g.id;
    semCotacao = g.semCotacao;
    deLoja = g.produtor === 'loja';
    const localId = inteiro(c.localId);
    if (g.exige === 'loja') {
      if (!localId || !(await prisma.loja.findFirst({ where: { id: localId, ativo: true }, select: { id: true } }))) throw new ErroCliente(`Informe a loja (${g.nome}).`);
      lojaId = localId;
    } else if (g.exige === 'pa') {
      if (!localId || !(await prisma.pa_credi.findFirst({ where: { id: localId, ativo: true }, select: { id: true } }))) throw new ErroCliente(`Informe o PA da Credi (${g.nome}).`);
      paId = localId;
    }
  }
  // Produtor da corretora: o funcionário de quem está operando, travado — salvo perfil que escolhe
  // (lib/operador.ts). Teleport - Loja: o produtor de loja é escolhido.
  let chaveProdutor = String(c.produtor ?? '');
  if (!deLoja && !operador.podeEscolher) {
    if (!operador.produtor) throw new ErroCliente(MENSAGEM_SEM_FUNCIONARIO);
    chaveProdutor = operador.produtor;
  }
  const m = /^([fl])(\d+)$/.exec(chaveProdutor);
  if (!m) throw new ErroCliente('Informe o produtor que está efetivando a cotação.');
  const produtorId = Number(m[2]);
  if (deLoja) {
    if (m[1] !== 'l' || !(await prisma.produtor_loja.findFirst({ where: { id: produtorId, ativo: true }, select: { id: true } }))) throw new ErroCliente('No Teleport - Loja o produtor é um produtor de loja.');
  } else if (m[1] !== 'f' || !(await prisma.funcionario.findFirst({ where: { id: produtorId, ativo: true }, select: { id: true } }))) {
    throw new ErroCliente('Escolha o produtor da corretora que está efetivando a cotação.');
  }
  const seguradoras = [...new Set((c.seguradoras ?? []).map(inteiro).filter((x): x is number => x !== null))];
  // Renovação: a apólice anterior só vale para tipo que exige (a dona e a duplicidade são conferidas ao gravar).
  const tipo = await prisma.tipo_seguro.findUnique({ where: { id: tipoSeguroId }, select: { exige_apolice_anterior: true } });
  const apoliceRenovadaId = tipo?.exige_apolice_anterior ? inteiro(c.apoliceRenovadaId) : null;
  return {
    ramoId: ramo.id,
    tipoSeguroId,
    apoliceRenovadaId,
    seguradoras,
    observacao: texto(c.observacao, 2000),
    canalId,
    lojaId,
    paId,
    grupoProducaoId,
    /** Teleport / Porto Atendimento (13/11/2026): não abre cotação, grava a pendência de importação */
    semCotacao,
    produtor: m[1] === 'f' ? { funcionario_id: produtorId, produtor_loja_id: null } : { funcionario_id: null, produtor_loja_id: produtorId },
  };
}

/** Grava telefones, e-mails e endereço (substituindo os anteriores), acrescenta os ramos de interesse e abre a cotação nova. */
async function gravarFilhos(tx: Prisma.TransactionClient, pessoaId: number, p: Preparado, usuarioId: string) {
  // Ramos de interesse: só acrescenta (a tela não tem mais a lista de ramos; 11/11/2026).
  const jaTem = new Set((await tx.pessoa_ramo.findMany({ where: { pessoa_id: pessoaId }, select: { ramo_id: true } })).map((r) => r.ramo_id));
  const novos = p.ramos.filter((r) => !jaTem.has(r));
  if (novos.length) await tx.pessoa_ramo.createMany({ data: novos.map((ramo_id) => ({ pessoa_id: pessoaId, ramo_id })) });
  for (const c of p.cotacoes) {
    // Grupo sem cotação (Teleport - Loja, Teleport - Escritório, Porto Atendimento; usuário, 13/11/2026):
    // o cliente fica cadastrado e o que foi informado vai para o quadro "Pendências de importação".
    if (c.semCotacao) {
      await tx.importacao_pendente.create({
        data: {
          pessoa_id: pessoaId,
          usuario_id: usuarioId,
          tipo_seguro_id: c.tipoSeguroId,
          ramo_id: c.ramoId,
          grupo_producao_id: c.grupoProducaoId!,
          canal_venda_id: c.canalId,
          loja_id: c.lojaId,
          pa_credi_id: c.paId,
          observacao: c.observacao,
          ...c.produtor,
        },
      });
      continue;
    }
    let observacao = c.observacao;
    if (c.apoliceRenovadaId) {
      const anterior = await tx.apolice.findFirst({
        where: { id: c.apoliceRenovadaId, pessoa_id: pessoaId },
        select: { numero: true, fim_vigencia: true },
      });
      if (!anterior) throw new ErroCliente('A apólice anterior escolhida não é deste cliente.');
      const ja = await tx.cotacao.findFirst({ where: { apolice_renovada_id: c.apoliceRenovadaId }, select: { id: true } });
      if (ja) throw new ErroCliente(`A apólice ${anterior.numero ?? ''} já tem a cotação de renovação nº ${ja.id}.`);
      // Mesmo texto do "A renovar" do quadro, quando o produtor não escreveu nada.
      observacao ??= `Renovação da apólice ${anterior.numero ?? 'sem número'} (vence em ${anterior.fim_vigencia.toISOString().slice(0, 10).split('-').reverse().join('/')}).`;
    }
    await tx.cotacao.create({
      data: {
        pessoa_id: pessoaId,
        usuario_id: usuarioId,
        ramo_id: c.ramoId,
        tipo_seguro_id: c.tipoSeguroId,
        apolice_renovada_id: c.apoliceRenovadaId,
        observacao,
        canal_venda_id: c.canalId,
        loja_id: c.lojaId,
        pa_credi_id: c.paId,
        seguradoras: { create: c.seguradoras.map((seguradora_id) => ({ seguradora_id })) },
        produtores: { create: [{ ...c.produtor, percentual: 100 }] },
      },
    });
  }

  await tx.pessoa_telefone.deleteMany({ where: { pessoa_id: pessoaId } });
  await tx.pessoa_email.deleteMany({ where: { pessoa_id: pessoaId } });
  if (p.telefones.length) await tx.pessoa_telefone.createMany({ data: p.telefones.map((t) => ({ ...t, pessoa_id: pessoaId })) });
  if (p.emails.length) await tx.pessoa_email.createMany({ data: p.emails.map((m) => ({ ...m, pessoa_id: pessoaId })) });

  await tx.pessoa_endereco.deleteMany({ where: { pessoa_id: pessoaId } });
  const en = p.endereco;
  if (!en) return;
  let logradouroId = en.logradouroId;
  if (logradouroId) {
    if (!(await tx.logradouro.findUnique({ where: { id: logradouroId }, select: { id: true } }))) throw new ErroCliente('O logradouro escolhido não existe mais. Consulte o CEP de novo.');
  } else {
    // Rua digitada: reaproveita a da base ou cadastra no município.
    const municipio = await tx.municipio.findUnique({ where: { id: en.municipioId! }, select: { id: true } });
    if (!municipio) throw new ErroCliente('Município do endereço não encontrado.');
    const existente = await tx.logradouro.findFirst({ where: { municipio_id: municipio.id, tipo: en.tipo, nome: en.logradouro!, bairro: en.bairro } });
    if (existente) {
      logradouroId = existente.id;
      if (!existente.cep && en.cep) await tx.logradouro.update({ where: { id: existente.id }, data: { cep: en.cep } });
    } else {
      logradouroId = (await tx.logradouro.create({ data: { municipio_id: municipio.id, tipo: en.tipo, nome: en.logradouro!, bairro: en.bairro, cep: en.cep } })).id;
    }
  }
  await tx.pessoa_endereco.create({
    data: { pessoa_id: pessoaId, logradouro_id: logradouroId, cep: en.cep, numero: en.numero, complemento: en.complemento, principal: true },
  });
}

/** Abrir cotação exige incluir na tela de cotações. */
async function exigirCotar(request: FastifyRequest, p: Preparado, pessoaId?: number) {
  if (p.cotacoes.length && !(await usuarioPode(request.sessao!.user.id, 'cotacao', 'incluir'))) {
    throw new ErroCliente('Seu perfil não tem permissão para abrir cotações. Desmarque as cotações ou peça acesso.', 403);
  }
  // Cliente da Credi: não podemos vender outros seguros/serviços (usuário, 10/11/2026).
  if (p.cotacoes.length) {
    const grupoId =
      (p.dados as { grupo_cliente_id?: number }).grupo_cliente_id ??
      (pessoaId ? (await prisma.pessoa.findUnique({ where: { id: pessoaId }, select: { grupo_cliente_id: true } }))?.grupo_cliente_id : null);
    if (grupoSemVenda(await nomeDoGrupo(grupoId))) throw new ErroCliente(MENSAGEM_SEM_VENDA);
  }
}

/** Data AAAA-MM-DD válida (não futura). */
function dataOcorrencia(v: unknown): Date {
  const t = String(v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new ErroCliente('Informe a data da ocorrência.');
  const d = new Date(`${t}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new ErroCliente('Data da ocorrência inválida.');
  if (d.getTime() > Date.now()) throw new ErroCliente('A data da ocorrência não pode ser futura.');
  return d;
}

function responderErro(reply: FastifyReply, request: FastifyRequest, erro: unknown) {
  if (erro instanceof ErroCliente) return reply.code(erro.status).send({ erro: 'invalido', mensagem: erro.message });
  const t = traduzirErroBanco(erro, 'cliente');
  if (t) {
    if (t.status === 409 && t.corpo.erro === 'duplicado' && /cpf_cnpj/.test(JSON.stringify(erro) + String(erro))) {
      return reply.code(409).send({ erro: 'duplicado', mensagem: 'Já existe um cliente com este CPF/CNPJ.' });
    }
    return reply.code(t.status).send(t.corpo);
  }
  request.log.error({ err: erro }, 'falha no cadastro de cliente');
  return reply.code(500).send({ erro: 'interno', mensagem: 'Não foi possível salvar o cliente. Tente novamente.' });
}

/** Cliente completo, no formato da modal. */
async function carregar(id: number) {
  const p = await prisma.pessoa.findUnique({
    where: { id },
    include: {
      pessoa_telefone: { orderBy: [{ principal: 'desc' }, { id: 'asc' }] },
      pessoa_email: { orderBy: [{ principal: 'desc' }, { id: 'asc' }] },
      pessoa_endereco: { where: { principal: true }, include: { logradouro: { include: { municipio: { include: { estado: true } } } } } },
      pessoa_ramo: { select: { ramo_id: true } },
      cotacao: {
        orderBy: { id: 'desc' },
        include: { ramo: { select: { nome: true } }, tipo_seguro: { select: { nome: true } }, usuario: { select: { name: true } }, seguradoras: { include: { seguradora: { select: { nome: true } } } } },
      },
      // Pendências de importação (Teleport / Porto Atendimento; 13/11/2026)
      importacoes_pendentes: { orderBy: { id: 'desc' }, include: { ramo: { select: { nome: true } }, grupo_producao: { select: { nome: true } } } },
    },
  });
  if (!p) return null;
  const en = p.pessoa_endereco[0];
  return {
    id: p.id,
    tipoPessoa: p.tipo_pessoa,
    /** razão social travada: veio da API e só muda consultando de novo */
    razaoSocialValidada: p.tipo_pessoa === 'PJ' && (await razaoSocialValidada(p.cpf_cnpj)) !== null,
    /** Ativo / Inativo / null (ainda não é cliente) — regra em lib/situacao-cliente.ts */
    situacao: await situacaoDoCliente(p.id),
    /** VIP, Diretoria, Credi (sem venda) e Especial (ocorrências), em destaque na janela */
    marcacoes: await marcacoesDoCliente(p.id),
    /** apólices do cliente (para ligar a ocorrência a uma delas) */
    apolices: (
      await prisma.apolice.findMany({
        where: { pessoa_id: p.id },
        orderBy: { inicio_vigencia: 'desc' },
        take: 30,
        select: {
          id: true,
          numero: true,
          inicio_vigencia: true,
          fim_vigencia: true,
          ramo_id: true,
          ramo: { select: { nome: true } },
          seguradora: { select: { nome: true } },
          status_apolice: { select: { nome: true } },
        },
      })
    ).map((a) => ({
      id: a.id,
      rotulo: `${a.numero ?? 'sem número'} · ${a.ramo.nome} · ${a.inicio_vigencia.toISOString().slice(0, 4)}`,
      // Renovação na cotação (25/11/2026): escolher a apólice anterior do mesmo ramo
      ramoId: a.ramo_id,
      seguradora: a.seguradora.nome,
      fim: a.fim_vigencia.toISOString().slice(0, 10),
      status: a.status_apolice.nome,
    })),
    documento: p.cpf_cnpj,
    nome: p.nome,
    grupoClienteId: p.grupo_cliente_id,
    especial: p.especial,
    especialMotivo: p.especial_motivo ?? '',
    observacao: p.observacao ?? '',
    dataNascimento: p.data_nascimento ? p.data_nascimento.toISOString().slice(0, 10) : '',
    sexo: p.sexo ?? '',
    estadoCivil: p.estado_civil ?? '',
    rg: p.rg ?? '',
    profissao: p.profissao ?? '',
    nomeFantasia: p.nome_fantasia ?? '',
    inscricaoEstadual: p.inscricao_estadual ?? '',
    responsavel: p.responsavel ?? '',
    telefones: p.pessoa_telefone.map((t) => ({ tipo: t.tipo, numero: t.numero, whatsapp: t.whatsapp, principal: t.principal })),
    emails: p.pessoa_email.map((m) => ({ email: m.email, principal: m.principal })),
    endereco: en
      ? {
          cep: en.cep ?? en.logradouro.cep ?? '',
          logradouroId: en.logradouro_id,
          municipioId: en.logradouro.municipio_id,
          estadoId: en.logradouro.municipio.estado_id,
          tipo: en.logradouro.tipo,
          logradouro: en.logradouro.nome,
          bairro: en.logradouro.bairro ?? '',
          municipio: en.logradouro.municipio.nome,
          uf: en.logradouro.municipio.estado.sigla,
          numero: en.numero ?? '',
          complemento: en.complemento ?? '',
        }
      : null,
    ramos: p.pessoa_ramo.map((r) => r.ramo_id),
    cotacoes: p.cotacao.map((c) => ({
      id: c.id,
      data: c.data.toISOString().slice(0, 10),
      status: c.status,
      ramoId: c.ramo_id,
      ramo: c.ramo.nome,
      tipo: c.tipo_seguro.nome,
      responsavel: c.usuario.name,
      seguradoras: c.seguradoras.map((s) => s.seguradora.nome),
      observacao: c.observacao ?? '',
    })),
    /** Pendências de importação: cadastro em grupo sem cotação (Teleport, Porto Atendimento) */
    pendencias: p.importacoes_pendentes.map((x) => ({ id: x.id, data: x.criado_em.toISOString().slice(0, 10), ramo: x.ramo.nome, grupo: x.grupo_producao.nome, status: x.status })),
    criadoEm: p.criado_em,
    atualizadoEm: p.atualizado_em,
  };
}

export async function rotasClientes(app: FastifyInstance) {
  /** Listas da modal: grupos, estados, ramos, tipos, seguradoras; e se o usuário pode abrir cotação. */
  app.get('/api/clientes/opcoes', { preHandler: exigirLogin }, async (request) => {
    const [gruposCliente, estados, ramos, tiposSeguro, seguradoras, podeCotar, gruposProducao, lojas, pas, funcionarios, produtoresLoja] = await Promise.all([
      // Grupos de ORIGEM (11/11/2026): o padrão (Escritório) primeiro, depois na ordem do cadastro.
      prisma.grupo_cliente.findMany({ where: { ativo: true }, orderBy: [{ padrao: 'desc' }, { id: 'asc' }], select: { id: true, nome: true, padrao: true } }),
      prisma.estado.findMany({ where: { ativo: true }, orderBy: { sigla: 'asc' }, select: { id: true, sigla: true, nome: true } }),
      prisma.ramo.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, descricao: true, dados_veiculo: true } }),
      // exige_apolice_anterior = Renovação: a tela pede a apólice que está sendo renovada (25/11/2026)
      prisma.tipo_seguro.findMany({ where: { ativo: true }, orderBy: { id: 'asc' }, select: { id: true, nome: true, exige_apolice_anterior: true } }),
      prisma.seguradora.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, seguradora_ramo: { select: { ramo_id: true } } } }),
      usuarioPode(request.sessao!.user.id, 'cotacao', 'incluir'),
      // Abrir a cotação (11/11/2026): grupo (ramo com veículo), loja / PA e o produtor que efetiva.
      gruposDaCotacao(),
      prisma.loja.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
      prisma.pa_credi.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
      prisma.funcionario.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, usuario_id: true } }),
      prisma.produtor_loja.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, loja_id: true, loja: { select: { nome: true } } } }),
    ]);
    // Produtor da cotação: o funcionário de quem opera, travado — salvo perfil que escolhe (lib/operador.ts).
    const eu = await operadorProdutor(request.sessao!.user.id);
    return {
      gruposCliente,
      estados,
      ramos: ramos.map((r) => ({ id: r.id, nome: r.nome, descricao: r.descricao, veiculo: r.dados_veiculo })),
      gruposProducao,
      lojas,
      pas,
      funcionarios: funcionarios.map((x) => ({ chave: `f${x.id}`, nome: x.nome })),
      produtoresLoja: produtoresLoja.map((x) => ({ chave: `l${x.id}`, nome: x.nome, lojaId: x.loja_id, loja: x.loja?.nome ?? null })),
      /** produtor: o funcionário do usuário logado; escolheProdutor = o perfil pode trocar */
      meuProdutor: eu.produtor,
      meuProdutorNome: eu.nome,
      escolheProdutor: eu.podeEscolher,
      tiposSeguro,
      // ramos: os que a seguradora opera (a aba Cotação só oferece a seguradora nesses)
      seguradoras: seguradoras.map((s) => ({ id: s.id, nome: s.nome, ramos: s.seguradora_ramo.map((x) => x.ramo_id) })),
      podeCotar, tiposLogradouro: TIPOS_LOGRADOURO };
  });

  /** Municípios de um estado (endereço digitado à mão). */
  app.get('/api/enderecos/estados/:id/municipios', { preHandler: exigirLogin }, async (request) => {
    const estadoId = Number((request.params as { id: string }).id);
    return prisma.municipio.findMany({ where: { estado_id: estadoId, ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } });
  });

  /**
   * Ao digitar o CPF/CNPJ: diz se já é cliente e consulta o documento
   * (dígitos + API, conforme as variáveis de controle). CNPJ traz dados da Receita.
   */
  app.get('/api/clientes/documento/:documento', { preHandler: exigirPermissao('pessoa', 'incluir') }, async (request, reply) => {
    const bruto = (request.params as { documento: string }).documento;
    const so = bruto.replace(/[^0-9A-Za-z]/g, '');
    const tipo = so.length === 11 ? 'CPF' : so.length === 14 ? 'CNPJ' : null;
    if (!tipo) return reply.code(400).send({ erro: 'invalido', mensagem: 'Informe um CPF (11 dígitos) ou CNPJ (14 caracteres).' });
    const documento = normalizarDocumento(tipo, bruto);
    const existente = await prisma.pessoa.findUnique({ where: { cpf_cnpj: documento }, select: { id: true, nome: true } });
    if (existente) return { tipo, documento, existente, consulta: null };
    const consulta = await consultarDocumento(tipo, documento, { usuarioId: request.sessao!.user.id });
    return { tipo, documento, existente: null, consulta };
  });

  app.post('/api/clientes', { preHandler: exigirPermissao('pessoa', 'incluir') }, async (request, reply) => {
    try {
      const p = await preparar((request.body ?? {}) as ClienteEntrada, undefined, request.sessao!.user.id);
      await exigirCotar(request, p);
      const id = await comUsuario(contextoDaRequisicao(request), async (tx) => {
        const pessoa = await tx.pessoa.create({ data: { ...p.dados, cpf_cnpj: p.documento, tipo_pessoa: p.tipo }, select: { id: true } });
        await gravarFilhos(tx, pessoa.id, p, request.sessao!.user.id);
        return pessoa.id;
      });
      return reply.code(201).send(await carregar(id));
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  app.get('/api/clientes/:id', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request, reply) => {
    const c = await carregar(Number((request.params as { id: string }).id));
    return c ?? reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cliente não encontrado.' });
  });

  app.put('/api/clientes/:id', { preHandler: exigirPermissao('pessoa', 'editar') }, async (request, reply) => {
    try {
      const id = Number((request.params as { id: string }).id);
      const atual = await prisma.pessoa.findUnique({ where: { id }, select: { cpf_cnpj: true, tipo_pessoa: true, especial: true } });
      if (!atual) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cliente não encontrado.' });
      const p = await preparar((request.body ?? {}) as ClienteEntrada, { documento: atual.cpf_cnpj, tipo: atual.tipo_pessoa as 'PF' | 'PJ' }, request.sessao!.user.id);
      await exigirCotar(request, p, id);
      // Já é Especial: a marcação e o motivo não mudam.
      if (atual.especial) {
        delete (p.dados as { especial?: boolean }).especial;
        delete (p.dados as { especial_motivo?: string | null }).especial_motivo;
      }
      await comUsuario(contextoDaRequisicao(request), async (tx) => {
        await tx.pessoa.update({ where: { id }, data: p.dados });
        await gravarFilhos(tx, id, p, request.sessao!.user.id);
      });
      return carregar(id);
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  /**
   * Ocorrências (cliente Especial): o que aconteceu, com data e apólice opcional.
   * Não se apaga: encerra (ativo = false) ou reabre. Devolve as marcações atualizadas.
   */
  app.post('/api/clientes/:id/ocorrencias', { preHandler: exigirPermissao('pessoa', 'editar') }, async (request, reply) => {
    try {
      const id = Number((request.params as { id: string }).id);
      if (!(await prisma.pessoa.findUnique({ where: { id }, select: { id: true } }))) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cliente não encontrado.' });
      const corpo = (request.body ?? {}) as { data?: unknown; descricao?: unknown; apoliceId?: unknown };
      const descricao = texto(corpo.descricao, 2000);
      if (!descricao) throw new ErroCliente('Descreva o que aconteceu.');
      const apoliceId = inteiro(corpo.apoliceId);
      if (apoliceId && !(await prisma.apolice.findFirst({ where: { id: apoliceId, pessoa_id: id }, select: { id: true } }))) throw new ErroCliente('Apólice inválida para este cliente.');
      const data = dataOcorrencia(corpo.data);
      await comUsuario(contextoDaRequisicao(request), (tx) => tx.pessoa_ocorrencia.create({ data: { pessoa_id: id, apolice_id: apoliceId, data_ocorrencia: data, descricao } }));
      return reply.code(201).send(await marcacoesDoCliente(id));
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  app.patch('/api/clientes/:id/ocorrencias/:ocorrenciaId', { preHandler: exigirPermissao('pessoa', 'editar') }, async (request, reply) => {
    try {
      const { id: idTxt, ocorrenciaId } = request.params as { id: string; ocorrenciaId: string };
      const id = Number(idTxt);
      const oc = await prisma.pessoa_ocorrencia.findFirst({ where: { id: Number(ocorrenciaId), pessoa_id: id }, select: { id: true } });
      if (!oc) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Ocorrência não encontrada.' });
      const corpo = (request.body ?? {}) as { descricao?: unknown; ativo?: unknown };
      const dados: { descricao?: string; ativo?: boolean } = {};
      if (corpo.descricao !== undefined) {
        const d = texto(corpo.descricao, 2000);
        if (!d) throw new ErroCliente('Descreva o que aconteceu.');
        dados.descricao = d;
      }
      if (typeof corpo.ativo === 'boolean') dados.ativo = corpo.ativo;
      await comUsuario(contextoDaRequisicao(request), (tx) => tx.pessoa_ocorrencia.update({ where: { id: oc.id }, data: dados }));
      return marcacoesDoCliente(id);
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });

  /**
   * Ficha do cliente (usuário, 11/11/2026: ao abrir um cliente cadastrado, abas Apólices,
   * Atendimento e Sinistros no lugar de Cotação): apólices com os detalhes, atendimentos
   * registrados e cotações (para a linha do tempo do atendimento).
   */
  app.get('/api/clientes/:id/ficha', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!(await prisma.pessoa.findUnique({ where: { id }, select: { id: true } }))) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cliente não encontrado.' });
    return ficha(id);
  });

  /**
   * Aba Financeiro da ficha (usuário, 25/11/2026: "deve ter a aba de financeiro onde exibe as parcelas
   * pagas e as comissões pagas de cada parcela"). Fonte: `comissao_recebida` — hoje só o EXTRATO das
   * seguradoras (a comissão do Quiver foi zerada em 24/11/2026). Cada linha do extrato = uma parcela que
   * o cliente pagou e a comissão que a seguradora pagou por ela.
   * Casa a linha com o cliente pelo nº da apólice dele na seguradora do extrato (ou nas do grupo dela,
   * `comissao_por_id`; também no formato Quiver "sucursal/ramo/apólice-N", como o importador) ou pelo CPF/CNPJ.
   */
  app.get('/api/clientes/:id/financeiro', { preHandler: exigirPermissao('pessoa', 'visualizar') }, async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const pessoa = await prisma.pessoa.findUnique({ where: { id }, select: { cpf_cnpj: true } });
    if (!pessoa) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cliente não encontrado.' });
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
              SELECT a.id, a.numero, a.seguradora_id, a.ramo_id FROM app.apolice a
               WHERE a.pessoa_id = ${id}
                 AND a.seguradora_id IN (SELECT s2.id FROM app.seguradora s2 WHERE s2.id = f.seguradora_id OR s2.comissao_por_id = f.seguradora_id)
                 AND (a.numero = c.apolice
                      OR (split_part(a.numero, '/', 2) = c.ramo
                          AND regexp_replace(split_part(a.numero, '/', 3), '-\\d+$', '') = c.apolice))
               ORDER BY a.inicio_vigencia DESC LIMIT 1) a ON true
        LEFT JOIN app.seguradora s ON s.id = a.seguradora_id
        LEFT JOIN app.ramo r ON r.id = a.ramo_id
        LEFT JOIN app.ramo rc ON rc.id = c.ramo_id
       WHERE a.id IS NOT NULL OR c.cliente_documento = ${pessoa.cpf_cnpj}
       GROUP BY a.id, coalesce(a.numero, c.apolice), coalesce(s.nome, c.seguradora), r.nome, c.endosso, c.parcela, c.data_recebimento
       ORDER BY c.data_recebimento DESC, min(c.id) DESC`;
    const num = (v: string | null) => (v === null ? null : Number(v));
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
        premio: num(l.premio),
        percentual: num(l.percentual),
        comissao: Number(l.valor),
        comissaoLiquida: num(l.valor_liquido),
      })),
    };
  });

  /** Registra um atendimento (quem atendeu = usuário logado). Devolve a ficha atualizada. */
  app.post('/api/clientes/:id/atendimentos', { preHandler: exigirPermissao('pessoa', 'editar') }, async (request, reply) => {
    try {
      const id = Number((request.params as { id: string }).id);
      if (!(await prisma.pessoa.findUnique({ where: { id }, select: { id: true } }))) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cliente não encontrado.' });
      const corpo = (request.body ?? {}) as { canal?: unknown; assuntoId?: unknown; descricao?: unknown; produtoId?: unknown };
      const canal = String(corpo.canal ?? '');
      if (!CANAIS_ATENDIMENTO.includes(canal)) throw new ErroCliente('Escolha por onde foi o atendimento.');
      const assuntoId = Number(corpo.assuntoId);
      const assunto = Number.isInteger(assuntoId) ? await prisma.assunto_atendimento.findFirst({ where: { id: assuntoId, ativo: true }, select: { id: true, nome: true } }) : null;
      if (!assunto) throw new ErroCliente('Escolha o assunto do atendimento.');
      const descricao = texto(corpo.descricao, 4000);
      // Atendimento só com produto ativo (usuário, 13/11/2026). Na ficha é o registro de um contato já
      // resolvido: entra concluído; o que precisa de acompanhamento abre pelo menu Atendimentos.
      const apoliceId = Number(corpo.produtoId);
      if (!Number.isInteger(apoliceId) || !(await ehProdutoAtivo(id, apoliceId))) {
        throw new ErroCliente('Escolha um produto ativo do cliente: só é possível registrar atendimento com apólice vigente.');
      }
      const usuarioId = request.sessao!.user.id;
      await comUsuario(contextoDaRequisicao(request), (tx) =>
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
      return reply.code(201).send(await ficha(id));
    } catch (erro) {
      return responderErro(reply, request, erro);
    }
  });
}

const CANAIS_ATENDIMENTO = ['telefone', 'whatsapp', 'email', 'presencial', 'outro'];
const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Decimal do Prisma (ou null) → number */
const num = (v: { toString(): string } | null) => (v === null ? null : Number(v.toString()));

async function ficha(pessoaId: number) {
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
      select: { id: true, data: true, criado_em: true, status: true, observacao: true, ramo: { select: { nome: true } }, tipo_seguro: { select: { nome: true } }, usuario: { select: { name: true } } },
    }),
    prisma.pessoa.findUnique({ where: { id: pessoaId }, select: { especial: true, especial_motivo: true, especial_em: true, especial_usuario: { select: { name: true } } } }),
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
    })),
    /** Marcação de Especial (11/11/2026): entra na linha do tempo do histórico */
    especial:
      pessoa?.especial && pessoa.especial_em
        ? { dataHora: pessoa.especial_em.toISOString(), motivo: pessoa.especial_motivo ?? '', por: pessoa.especial_usuario?.name ?? null }
        : null,
  };
}
