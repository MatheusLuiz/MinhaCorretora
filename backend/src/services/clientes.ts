import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';
import { idPositivo } from '../util/validacao';
import { consultarDocumento, digitosValidos, normalizarDocumento } from '../integrations/documentos';
import { usuarioPode } from './permissoes';
import { situacaoDoCliente } from '../services/situacao-cliente';
import { MENSAGEM_SEM_VENDA, grupoSemVenda, marcacoesDoCliente, nomeDoGrupo } from '../services/marcacoes-cliente';
import { gruposDaCotacao } from '../services/grupo-cotacao';
import { ehProdutoAtivo, produtosAtivos } from '../services/produtos-ativos';
import { MENSAGEM_SEM_FUNCIONARIO, operadorProdutor, type Operador } from '../services/operador';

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

/** Erro previsto do cadastro de cliente: responde { erro: codigo, mensagem } (404 = 'nao_encontrado'). */
export class ErroCliente extends ErroNegocio {
  constructor(mensagem: string, status = 400, codigo: 'invalido' | 'nao_encontrado' = status === 404 ? 'nao_encontrado' : 'invalido') {
    super(mensagem, status, codigo);
  }
}

export const naoEncontrado = () => new ErroCliente('Cliente não encontrado.', 404);

export async function exigirCliente(id: number) {
  if (!(await prisma.pessoa.findUnique({ where: { id }, select: { id: true } }))) throw naoEncontrado();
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
  /** Ramo com veículo: grupo de produção (ver services/grupo-cotacao.ts) — 11/11/2026 */
  grupoProducaoId?: number | string | null;
  /** Loja ou PA da Credi que o grupo pede */
  localId?: number | string | null;
  /** Produtor que está efetivando: f<id> (funcionário) ou l<id> (produtor de loja) */
  produtor?: string | null;
  /** Renovação (25/11/2026): apólice do cliente que esta cotação renova; vazio = não está no sistema */
  apoliceRenovadaId?: number | string | null;
}

export const texto = (v: unknown, max = 200): string | null => {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (t.length > max) throw new ErroCliente(`Texto maior que ${max} caracteres.`);
  return t || null;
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

  const grupoClienteId = idPositivo(e.grupoClienteId);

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
    .map((t) => ({
      tipo: String(t.tipo ?? 'celular'),
      numero: String(t.numero ?? '').replace(/\D/g, ''),
      whatsapp: t.whatsapp === true,
      principal: t.principal === true,
    }))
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
    .map((m) => ({
      email: String(m.email ?? '')
        .trim()
        .toLowerCase(),
      principal: m.principal === true,
    }))
    .filter((m) => m.email !== '');
  const vistosEmail = new Set<string>();
  for (const m of emails) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.email) || m.email.length > 200) throw new ErroCliente(`E-mail inválido: ${m.email}.`);
    if (vistosEmail.has(m.email)) throw new ErroCliente(`E-mail repetido: ${m.email}.`);
    vistosEmail.add(m.email);
  }
  ajustarPrincipal(emails);

  // Endereço (opcional; se veio o CEP, o resto é exigido)
  let endereco: null | {
    cep: string | null;
    logradouroId: number | null;
    municipioId: number | null;
    tipo: string;
    logradouro: string | null;
    bairro: string | null;
    numero: string | null;
    complemento: string | null;
  } = null;
  const en = e.endereco;
  if (en && (en.cep || en.logradouroId || en.logradouro)) {
    const cep = String(en.cep ?? '').replace(/\D/g, '') || null;
    if (cep && cep.length !== 8) throw new ErroCliente('CEP deve ter 8 dígitos.');
    const logradouroId = idPositivo(en.logradouroId);
    const municipioId = idPositivo(en.municipioId);
    const tipoLog = texto(en.tipo, 30) ?? 'Rua';
    const logradouro = texto(en.logradouro, 150);
    if (!logradouroId) {
      if (!municipioId) throw new ErroCliente('Selecione o município do endereço.');
      if (!logradouro) throw new ErroCliente('Informe o logradouro (rua, avenida...).');
      if (!TIPOS_LOGRADOURO.includes(tipoLog)) throw new ErroCliente('Tipo de logradouro inválido.');
    }
    endereco = {
      cep,
      logradouroId,
      municipioId,
      tipo: tipoLog,
      logradouro,
      bairro: texto(en.bairro, 100),
      numero: texto(en.numero, 20),
      complemento: texto(en.complemento, 100),
    };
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
  const ramos = [...new Set([...(e.ramos ?? []).map(idPositivo).filter((x): x is number => x !== null), ...cotacoes.map((c) => c.ramoId)])];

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
      inscricao_estadual: tipo === 'PJ' ? (texto(e.inscricaoEstadual, 20)?.toUpperCase() ?? null) : null,
      responsavel: tipo === 'PJ' ? texto(e.responsavel, 150) : null,
    },
    telefones,
    emails,
    endereco,
  };
}

/** Exatamente um principal (o marcado, ou o primeiro). */
function ajustarPrincipal<T extends { principal: boolean }>(lista: T[]) {
  const idx = Math.max(
    0,
    lista.findIndex((x) => x.principal),
  );
  lista.forEach((x, i) => (x.principal = i === idx));
}

type Preparado = Awaited<ReturnType<typeof preparar>>;

/** Valida a cotação nova: tipo, ramo, grupo + local (ramo com veículo) e produtor. */
async function prepararCotacao(c: CotacaoEntrada, operador: Operador) {
  const tipoSeguroId = idPositivo(c.tipoSeguroId);
  if (!tipoSeguroId) throw new ErroCliente('Informe o tipo de seguro (Seguro novo, Renovação ou Prospecção).');
  const ramoId = idPositivo(c.ramoId);
  const ramo = ramoId ? await prisma.ramo.findFirst({ where: { id: ramoId, ativo: true }, select: { id: true, nome: true, dados_veiculo: true } }) : null;
  if (!ramo) throw new ErroCliente('Escolha o ramo da cotação.');
  let canalId: number | null = null;
  let lojaId: number | null = null;
  let paId: number | null = null;
  let deLoja = false;
  let grupoProducaoId: number | null = null;
  let semCotacao = false;
  if (ramo.dados_veiculo) {
    const grupoId = idPositivo(c.grupoProducaoId);
    const g = grupoId ? (await gruposDaCotacao()).find((x) => x.id === grupoId) : null;
    if (!g) throw new ErroCliente(`Escolha o grupo de produção da cotação de ${ramo.nome}.`);
    canalId = g.canalId;
    grupoProducaoId = g.id;
    semCotacao = g.semCotacao;
    deLoja = g.produtor === 'loja';
    const localId = idPositivo(c.localId);
    if (g.exige === 'loja') {
      if (!localId || !(await prisma.loja.findFirst({ where: { id: localId, ativo: true }, select: { id: true } })))
        throw new ErroCliente(`Informe a loja (${g.nome}).`);
      lojaId = localId;
    } else if (g.exige === 'pa') {
      if (!localId || !(await prisma.pa_credi.findFirst({ where: { id: localId, ativo: true }, select: { id: true } })))
        throw new ErroCliente(`Informe o PA da Credi (${g.nome}).`);
      paId = localId;
    }
  }
  // Produtor da corretora: o funcionário de quem está operando, travado — salvo perfil que escolhe
  // (services/operador.ts). Teleport - Loja: o produtor de loja é escolhido.
  let chaveProdutor = String(c.produtor ?? '');
  if (!deLoja && !operador.podeEscolher) {
    if (!operador.produtor) throw new ErroCliente(MENSAGEM_SEM_FUNCIONARIO);
    chaveProdutor = operador.produtor;
  }
  const m = /^([fl])(\d+)$/.exec(chaveProdutor);
  if (!m) throw new ErroCliente('Informe o produtor que está efetivando a cotação.');
  const produtorId = Number(m[2]);
  if (deLoja) {
    if (m[1] !== 'l' || !(await prisma.produtor_loja.findFirst({ where: { id: produtorId, ativo: true }, select: { id: true } })))
      throw new ErroCliente('No Teleport - Loja o produtor é um produtor de loja.');
  } else if (m[1] !== 'f' || !(await prisma.funcionario.findFirst({ where: { id: produtorId, ativo: true }, select: { id: true } }))) {
    throw new ErroCliente('Escolha o produtor da corretora que está efetivando a cotação.');
  }
  const seguradoras = [...new Set((c.seguradoras ?? []).map(idPositivo).filter((x): x is number => x !== null))];
  // Renovação: a apólice anterior só vale para tipo que exige (a dona e a duplicidade são conferidas ao gravar).
  const tipo = await prisma.tipo_seguro.findUnique({ where: { id: tipoSeguroId }, select: { exige_apolice_anterior: true } });
  const apoliceRenovadaId = tipo?.exige_apolice_anterior ? idPositivo(c.apoliceRenovadaId) : null;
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
    if (!(await tx.logradouro.findUnique({ where: { id: logradouroId }, select: { id: true } })))
      throw new ErroCliente('O logradouro escolhido não existe mais. Consulte o CEP de novo.');
  } else {
    // Rua digitada: reaproveita a da base ou cadastra no município.
    const municipio = await tx.municipio.findUnique({ where: { id: en.municipioId! }, select: { id: true } });
    if (!municipio) throw new ErroCliente('Município do endereço não encontrado.');
    const existente = await tx.logradouro.findFirst({ where: { municipio_id: municipio.id, tipo: en.tipo, nome: en.logradouro!, bairro: en.bairro } });
    if (existente) {
      logradouroId = existente.id;
      if (!existente.cep && en.cep) await tx.logradouro.update({ where: { id: existente.id }, data: { cep: en.cep } });
    } else {
      logradouroId = (await tx.logradouro.create({ data: { municipio_id: municipio.id, tipo: en.tipo, nome: en.logradouro!, bairro: en.bairro, cep: en.cep } }))
        .id;
    }
  }
  await tx.pessoa_endereco.create({
    data: { pessoa_id: pessoaId, logradouro_id: logradouroId, cep: en.cep, numero: en.numero, complemento: en.complemento, principal: true },
  });
}

/** Abrir cotação exige incluir na tela de cotações. */
async function exigirCotar(usuarioId: string, p: Preparado, pessoaId?: number) {
  if (p.cotacoes.length && !(await usuarioPode(usuarioId, 'cotacao', 'incluir'))) {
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
export function dataOcorrencia(v: unknown): Date {
  const t = String(v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new ErroCliente('Informe a data da ocorrência.');
  const d = new Date(`${t}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new ErroCliente('Data da ocorrência inválida.');
  if (d.getTime() > Date.now()) throw new ErroCliente('A data da ocorrência não pode ser futura.');
  return d;
}

/** Cliente completo, no formato da modal. null = não existe. */
export async function carregarCliente(id: number) {
  const p = await prisma.pessoa.findUnique({
    where: { id },
    include: {
      pessoa_telefone: { orderBy: [{ principal: 'desc' }, { id: 'asc' }] },
      pessoa_email: { orderBy: [{ principal: 'desc' }, { id: 'asc' }] },
      pessoa_endereco: { where: { principal: true }, include: { logradouro: { include: { municipio: { include: { estado: true } } } } } },
      pessoa_ramo: { select: { ramo_id: true } },
      cotacao: {
        orderBy: { id: 'desc' },
        include: {
          ramo: { select: { nome: true } },
          tipo_seguro: { select: { nome: true } },
          usuario: { select: { name: true } },
          seguradoras: { include: { seguradora: { select: { nome: true } } } },
        },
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
    /** Ativo / Inativo / null (ainda não é cliente) — regra em services/situacao-cliente.ts */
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
    pendencias: p.importacoes_pendentes.map((x) => ({
      id: x.id,
      data: x.criado_em.toISOString().slice(0, 10),
      ramo: x.ramo.nome,
      grupo: x.grupo_producao.nome,
      status: x.status,
    })),
    criadoEm: p.criado_em,
    atualizadoEm: p.atualizado_em,
  };
}

// ───────────── Operações usadas pelas rotas (routes/clientes.ts) ─────────────

/** Listas da modal: grupos, estados, ramos, tipos, seguradoras; e se o usuário pode abrir cotação. */
export async function opcoesDoCadastro(usuarioId: string) {
  const [gruposCliente, estados, ramos, tiposSeguro, seguradoras, podeCotar, gruposProducao, lojas, pas, funcionarios, produtoresLoja] = await Promise.all([
    // Grupos de ORIGEM (11/11/2026): o padrão (Escritório) primeiro, depois na ordem do cadastro.
    prisma.grupo_cliente.findMany({ where: { ativo: true }, orderBy: [{ padrao: 'desc' }, { id: 'asc' }], select: { id: true, nome: true, padrao: true } }),
    prisma.estado.findMany({ where: { ativo: true }, orderBy: { sigla: 'asc' }, select: { id: true, sigla: true, nome: true } }),
    prisma.ramo.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, descricao: true, dados_veiculo: true } }),
    // exige_apolice_anterior = Renovação: a tela pede a apólice que está sendo renovada (25/11/2026)
    prisma.tipo_seguro.findMany({ where: { ativo: true }, orderBy: { id: 'asc' }, select: { id: true, nome: true, exige_apolice_anterior: true } }),
    prisma.seguradora.findMany({
      where: { ativo: true },
      orderBy: { nome: 'asc' },
      select: { id: true, nome: true, seguradora_ramo: { select: { ramo_id: true } } },
    }),
    usuarioPode(usuarioId, 'cotacao', 'incluir'),
    // Abrir a cotação (11/11/2026): grupo (ramo com veículo), loja / PA e o produtor que efetiva.
    gruposDaCotacao(),
    prisma.loja.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    prisma.pa_credi.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
    prisma.funcionario.findMany({ where: { ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true, usuario_id: true } }),
    prisma.produtor_loja.findMany({
      where: { ativo: true },
      orderBy: { nome: 'asc' },
      select: { id: true, nome: true, loja_id: true, loja: { select: { nome: true } } },
    }),
  ]);
  // Produtor da cotação: o funcionário de quem opera, travado — salvo perfil que escolhe (services/operador.ts).
  const eu = await operadorProdutor(usuarioId);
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
    podeCotar,
    tiposLogradouro: TIPOS_LOGRADOURO,
  };
}

/**
 * Ao digitar o CPF/CNPJ: diz se já é cliente e consulta o documento
 * (dígitos + API, conforme as variáveis de controle). CNPJ traz dados da Receita.
 */
export async function verificarDocumento(bruto: string, usuarioId: string) {
  const so = bruto.replace(/[^0-9A-Za-z]/g, '');
  const tipo = so.length === 11 ? 'CPF' : so.length === 14 ? 'CNPJ' : null;
  if (!tipo) throw new ErroCliente('Informe um CPF (11 dígitos) ou CNPJ (14 caracteres).');
  const documento = normalizarDocumento(tipo, bruto);
  const existente = await prisma.pessoa.findUnique({ where: { cpf_cnpj: documento }, select: { id: true, nome: true } });
  if (existente) return { tipo, documento, existente, consulta: null };
  const consulta = await consultarDocumento(tipo, documento, { usuarioId });
  return { tipo, documento, existente: null, consulta };
}

/** Cadastra o cliente (com telefones, e-mails, endereço, ramos e cotações) numa transação auditada. */
export async function criarCliente(entrada: ClienteEntrada, contexto: ContextoAuditoria) {
  const p = await preparar(entrada, undefined, contexto.usuarioId);
  await exigirCotar(contexto.usuarioId, p);
  const id = await comUsuario(contexto, async (tx) => {
    const pessoa = await tx.pessoa.create({ data: { ...p.dados, cpf_cnpj: p.documento, tipo_pessoa: p.tipo }, select: { id: true } });
    await gravarFilhos(tx, pessoa.id, p, contexto.usuarioId);
    return pessoa.id;
  });
  return carregarCliente(id);
}

export async function atualizarCliente(id: number, entrada: ClienteEntrada, contexto: ContextoAuditoria) {
  const atual = await prisma.pessoa.findUnique({ where: { id }, select: { cpf_cnpj: true, tipo_pessoa: true, especial: true } });
  if (!atual) throw naoEncontrado();
  const p = await preparar(entrada, { documento: atual.cpf_cnpj, tipo: atual.tipo_pessoa as 'PF' | 'PJ' }, contexto.usuarioId);
  await exigirCotar(contexto.usuarioId, p, id);
  // Já é Especial: a marcação e o motivo não mudam.
  if (atual.especial) {
    delete (p.dados as { especial?: boolean }).especial;
    delete (p.dados as { especial_motivo?: string | null }).especial_motivo;
  }
  await comUsuario(contexto, async (tx) => {
    await tx.pessoa.update({ where: { id }, data: p.dados });
    await gravarFilhos(tx, id, p, contexto.usuarioId);
  });
  return carregarCliente(id);
}

/**
 * Ocorrências (cliente Especial): o que aconteceu, com data e apólice opcional.
 * Não se apaga: encerra (ativo = false) ou reabre. Devolve as marcações atualizadas.
 */
export async function registrarOcorrencia(id: number, corpo: { data?: unknown; descricao?: unknown; apoliceId?: unknown }, contexto: ContextoAuditoria) {
  await exigirCliente(id);
  const descricao = texto(corpo.descricao, 2000);
  if (!descricao) throw new ErroCliente('Descreva o que aconteceu.');
  const apoliceId = idPositivo(corpo.apoliceId);
  if (apoliceId && !(await prisma.apolice.findFirst({ where: { id: apoliceId, pessoa_id: id }, select: { id: true } })))
    throw new ErroCliente('Apólice inválida para este cliente.');
  const data = dataOcorrencia(corpo.data);
  await comUsuario(contexto, (tx) => tx.pessoa_ocorrencia.create({ data: { pessoa_id: id, apolice_id: apoliceId, data_ocorrencia: data, descricao } }));
  return marcacoesDoCliente(id);
}

export async function alterarOcorrencia(id: number, ocorrenciaId: number, corpo: { descricao?: unknown; ativo?: unknown }, contexto: ContextoAuditoria) {
  const oc = await prisma.pessoa_ocorrencia.findFirst({ where: { id: ocorrenciaId, pessoa_id: id }, select: { id: true } });
  if (!oc) throw new ErroCliente('Ocorrência não encontrada.', 404);
  const dados: { descricao?: string; ativo?: boolean } = {};
  if (corpo.descricao !== undefined) {
    const d = texto(corpo.descricao, 2000);
    if (!d) throw new ErroCliente('Descreva o que aconteceu.');
    dados.descricao = d;
  }
  if (typeof corpo.ativo === 'boolean') dados.ativo = corpo.ativo;
  await comUsuario(contexto, (tx) => tx.pessoa_ocorrencia.update({ where: { id: oc.id }, data: dados }));
  return marcacoesDoCliente(id);
}
