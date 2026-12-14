import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { cepApiHabilitada } from './controles';
import { ErroNegocio } from '../util/erros';
import { chamarIntegracao, integracoesAtivas, urlConsulta, type Integracao } from '../integrations/api-externa';

/**
 * Endereços: município pelo código IBGE e consulta de CEP.
 *
 * Regra (usuário, 06/11/2026) — variável "Consulta de CEP por API":
 *  - LIGADA: CEP é procurado primeiro no banco (app.logradouro); se não
 *    estiver, nas APIs de CEP ativas (Integrações, por prioridade: a 2ª é
 *    reserva da 1ª) e o resultado é CADASTRADO na base (município criado
 *    pelo código IBGE se faltar). Município se preenche pelo código IBGE.
 *  - DESLIGADA: só o que está no banco; nenhuma chamada externa.
 * Cada chamada externa vai para integracao.integracao_log.
 */

/** Erro de endereço: responde { erro: 'endereco', mensagem } com o status (400 por padrão). */
export class ErroEndereco extends ErroNegocio {
  constructor(mensagem: string, status = 400) {
    super(mensagem, status, 'endereco');
  }
}

/** Chama a API (integrations/api-externa) e devolve null se ela falhou (rede, tempo, 5xx): aí a reserva é tentada. */
async function chamar(
  integ: Integracao,
  valor: string,
  requisicao: Record<string, unknown>,
  usuarioId?: string | null,
): Promise<{ status: number; corpo: unknown } | null> {
  const r = await chamarIntegracao(integ, urlConsulta(integ, valor), requisicao, usuarioId);
  return r.status === null || r.erro ? null : { status: r.status, corpo: r.corpo };
}

// ─────────────────────────── IBGE ───────────────────────────

export interface MunicipioIbge {
  codigo: number;
  nome: string;
  uf: string;
}

type UfIbge = { sigla?: string };
type MunicipioRespostaIbge = {
  id?: number;
  nome?: string;
  microrregiao?: { mesorregiao?: { UF?: UfIbge } } | null;
  'regiao-imediata'?: { 'regiao-intermediaria'?: { UF?: UfIbge } } | null;
};

/** Município pelo código IBGE na API do IBGE. null = código inexistente. Lança se nenhuma API respondeu. */
export async function consultarMunicipioIbge(codigo: number, usuarioId?: string | null): Promise<MunicipioIbge | null> {
  const apis = await integracoesAtivas('IBGE');
  if (!apis.length) throw new ErroEndereco('Nenhuma integração do IBGE ativa (Configurações › Integrações).', 503);
  for (const api of apis) {
    const r = await chamar(api, String(codigo), { municipio_ibge: codigo }, usuarioId);
    if (!r) continue; // falhou: tenta a reserva
    const m = (Array.isArray(r.corpo) ? null : r.corpo) as MunicipioRespostaIbge | null;
    if (!m?.id || !m.nome) return null; // o IBGE responde [] para código inexistente
    const uf = m.microrregiao?.mesorregiao?.UF?.sigla ?? m['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla;
    if (!uf) return null;
    return { codigo: m.id, nome: m.nome, uf };
  }
  throw new ErroEndereco('Não foi possível consultar o IBGE agora. Tente de novo em instantes.', 503);
}

/**
 * Garante o município na base a partir dos dados do IBGE: acha pelo código;
 * senão pelo estado + nome (e completa o código); senão cria.
 */
export async function garantirMunicipio(tx: Prisma.TransactionClient, m: MunicipioIbge) {
  const porCodigo = await tx.municipio.findUnique({ where: { codigo_ibge: m.codigo } });
  if (porCodigo) return porCodigo;
  const estado = await tx.estado.findUnique({ where: { sigla: m.uf } });
  if (!estado) throw new ErroEndereco(`O estado ${m.uf} não está cadastrado (Configurações › Endereços › Estados).`);
  const porNome = await tx.municipio.findUnique({ where: { estado_id_nome: { estado_id: estado.id, nome: m.nome } } });
  if (porNome) return tx.municipio.update({ where: { id: porNome.id }, data: { codigo_ibge: m.codigo } });
  return tx.municipio.create({ data: { estado_id: estado.id, nome: m.nome, codigo_ibge: m.codigo } });
}

// ─────────────────────────── CEP ───────────────────────────

const TIPOS_LOGRADOURO: [RegExp, string][] = [
  [/^(rua|r\.)\s+/i, 'Rua'],
  [/^(avenida|av\.?)\s+/i, 'Avenida'],
  [/^(travessa|tv\.?)\s+/i, 'Travessa'],
  [/^(alameda|al\.?)\s+/i, 'Alameda'],
  [/^(praça|praca|pç\.?)\s+/i, 'Praça'],
  [/^(rodovia|rod\.?)\s+/i, 'Rodovia'],
  [/^(estrada|estr\.?)\s+/i, 'Estrada'],
  [/^largo\s+/i, 'Largo'],
  [/^viela\s+/i, 'Viela'],
  [/^servidão\s+/i, 'Servidão'],
];

/** "Praça Tiradentes" -> { tipo: 'Praça', nome: 'Tiradentes' }. Sem tipo reconhecido: 'Outro'. */
export function separarTipoLogradouro(texto: string): { tipo: string; nome: string } {
  const t = texto.trim().replace(/\s+/g, ' ');
  for (const [re, tipo] of TIPOS_LOGRADOURO) if (re.test(t)) return { tipo, nome: t.replace(re, '').trim() || t };
  return { tipo: 'Outro', nome: t };
}

interface CepApi {
  rua: string;
  bairro: string;
  cidade: string;
  uf: string;
  ibge: number | null;
}

/** Interpreta a resposta conforme a API (pelo código da integração). null = CEP não existe. */
function lerCep(codigo: string, corpo: unknown): CepApi | null | undefined {
  const c = (corpo ?? {}) as Record<string, unknown>;
  if (codigo.includes('viacep')) {
    if (c.erro === true || c.erro === 'true' || !c.localidade) return null;
    return {
      rua: String(c.logradouro ?? ''),
      bairro: String(c.bairro ?? ''),
      cidade: String(c.localidade),
      uf: String(c.uf),
      ibge: c.ibge ? Number(c.ibge) : null,
    };
  }
  if (codigo.includes('brasilapi')) {
    if (!c.city) return null;
    const ibge = (c.ibge as { city?: string } | undefined)?.city;
    return { rua: String(c.street ?? ''), bairro: String(c.neighborhood ?? ''), cidade: String(c.city), uf: String(c.state), ibge: ibge ? Number(ibge) : null };
  }
  return undefined; // API sem leitor implementado: ignora e tenta a próxima
}

export interface ResultadoCep {
  cep: string;
  /** de onde veio: banco do sistema ou API externa (já cadastrado na base) */
  fonte: 'base' | 'api';
  logradouro: { id: number; tipo: string; nome: string; bairro: string | null } | null;
  municipio: { id: number; nome: string; codigo_ibge: number | null };
  estado: { id: number; sigla: string; nome: string };
  /** só quando veio de API e não foi cadastrado (ex.: CEP geral da cidade, sem rua) */
  sugestao?: { tipo: string; nome: string; bairro: string | null };
}

export function normalizarCep(cep: string): string {
  const d = cep.replace(/\D/g, '');
  if (d.length !== 8) throw new ErroEndereco('CEP deve ter 8 dígitos.');
  return d;
}

/**
 * Consulta um CEP seguindo a regra da variável de controle.
 * `registrar` = cadastrar o logradouro vindo da API (padrão). Com false,
 * só o município é garantido e a rua volta como sugestão (formulário de logradouro).
 * null = CEP não encontrado.
 */
export async function consultarCep(cepBruto: string, ctx: ContextoAuditoria | null, registrar = true): Promise<ResultadoCep | null> {
  const cep = normalizarCep(cepBruto);

  // 1) Banco do sistema
  const daBase = await prisma.logradouro.findFirst({
    where: { cep, ativo: true },
    include: { municipio: { include: { estado: true } } },
    orderBy: { id: 'asc' },
  });
  if (daBase) {
    const { municipio: m } = daBase;
    return {
      cep,
      fonte: 'base',
      logradouro: { id: daBase.id, tipo: daBase.tipo, nome: daBase.nome, bairro: daBase.bairro },
      municipio: { id: m.id, nome: m.nome, codigo_ibge: m.codigo_ibge },
      estado: { id: m.estado.id, sigla: m.estado.sigla, nome: m.estado.nome },
    };
  }

  // 2) Desligada: só o banco
  if (!(await cepApiHabilitada())) return null;

  // 3) APIs de CEP por prioridade (a seguinte é reserva da anterior)
  const apis = await integracoesAtivas('CEP');
  if (!apis.length) throw new ErroEndereco('Nenhuma integração de CEP ativa (Configurações › Integrações).', 503);
  let achado: CepApi | null = null;
  let respondeu = false;
  for (const api of apis) {
    const r = await chamar(api, cep, { cep }, ctx?.usuarioId);
    if (!r) continue;
    const lido = lerCep(api.codigo, r.corpo);
    if (lido === undefined) continue;
    respondeu = true;
    if (lido) {
      achado = lido;
      break;
    }
    // Esta API não conhece o CEP: as bases diferem, então a reserva ainda é consultada.
  }
  if (!achado) {
    if (!respondeu) throw new ErroEndereco('Não foi possível consultar o CEP agora (APIs fora do ar). Tente de novo em instantes.', 503);
    return null;
  }

  // Sem código IBGE na resposta: busca no IBGE pelo nome (o código é obrigatório com a API ligada).
  let municipioIbge: MunicipioIbge | null = achado.ibge ? { codigo: achado.ibge, nome: achado.cidade, uf: achado.uf } : null;
  if (municipioIbge) {
    // Nome oficial do IBGE (com acentos corretos) prevalece.
    municipioIbge = (await consultarMunicipioIbge(municipioIbge.codigo, ctx?.usuarioId)) ?? municipioIbge;
  } else {
    throw new ErroEndereco('A API de CEP não informou o código IBGE do município; cadastre o município manualmente.', 422);
  }

  // 4) Cadastra na base (auditado com o usuário, quando houver)
  const executar = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => (ctx ? comUsuario(ctx, fn) : prisma.$transaction(fn));
  return executar(async (tx) => {
    const municipio = await garantirMunicipio(tx, municipioIbge!);
    const estado = await tx.estado.findUniqueOrThrow({ where: { id: municipio.estado_id } });
    const rua = achado!.rua ? separarTipoLogradouro(achado!.rua) : null;
    const bairro = achado!.bairro.trim() || null;

    let logradouro: ResultadoCep['logradouro'] = null;
    if (rua && registrar) {
      const existente = await tx.logradouro.findFirst({ where: { municipio_id: municipio.id, tipo: rua.tipo, nome: rua.nome, bairro } });
      const l = existente
        ? existente.cep
          ? existente
          : await tx.logradouro.update({ where: { id: existente.id }, data: { cep } })
        : await tx.logradouro.create({ data: { municipio_id: municipio.id, tipo: rua.tipo, nome: rua.nome, bairro, cep } });
      logradouro = { id: l.id, tipo: l.tipo, nome: l.nome, bairro: l.bairro };
    }

    return {
      cep,
      fonte: 'api' as const,
      logradouro,
      municipio: { id: municipio.id, nome: municipio.nome, codigo_ibge: municipio.codigo_ibge },
      estado: { id: estado.id, sigla: estado.sigla, nome: estado.nome },
      ...(rua && !logradouro ? { sugestao: { tipo: rua.tipo, nome: rua.nome, bairro } } : {}),
    };
  });
}

// ─────────────────────────── Para a tela (routes/enderecos.ts) ───────────────────────────

/** Municípios ativos de um estado (endereço digitado à mão). */
export const municipiosDoEstado = (estadoId: number) =>
  prisma.municipio.findMany({ where: { estado_id: estadoId, ativo: true }, orderBy: { nome: 'asc' }, select: { id: true, nome: true } });

/** Município pelo código IBGE (formulário de novo município): dados do IBGE + se já está na base. */
export async function municipioPorIbge(codigoBruto: unknown, usuarioId: string) {
  if (!(await cepApiHabilitada())) {
    throw new ErroNegocio('A consulta por API está desligada (Configurações › Sistema › Variáveis de controle).', 409, 'desligada');
  }
  const codigo = Number(codigoBruto);
  if (!Number.isInteger(codigo) || codigo < 1000000 || codigo > 9999999) throw new ErroEndereco('O código IBGE do município tem 7 dígitos.');

  const naBase = await prisma.municipio.findUnique({ where: { codigo_ibge: codigo }, include: { estado: true } });
  const m = await consultarMunicipioIbge(codigo, usuarioId);
  if (!m) throw new ErroNegocio(`Código IBGE ${codigo} não encontrado no IBGE.`, 404);

  const estado = await prisma.estado.findUnique({ where: { sigla: m.uf } });
  return {
    codigo: m.codigo,
    nome: m.nome,
    uf: m.uf,
    estadoId: estado?.id ?? null,
    estadoNome: estado?.nome ?? null,
    /** já existe na base (com este código) — o formulário de novo município avisa */
    jaCadastrado: naBase ? { id: naBase.id, nome: naBase.nome } : null,
  };
}

/** Consulta de CEP para a tela; não achado = 404 com a mensagem conforme a consulta por API está ligada ou não. */
export async function cepParaTela(cep: string, ctx: ContextoAuditoria, registrar: boolean) {
  const r = await consultarCep(cep, ctx, registrar);
  if (r) return r;
  const ligada = await cepApiHabilitada();
  throw new ErroNegocio(
    ligada ? 'CEP não encontrado (nem no sistema, nem nas APIs de CEP).' : 'CEP não cadastrado no sistema (a consulta por API está desligada).',
    404,
  );
}
