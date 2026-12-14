import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { controleLigado } from '../services/controles';
import { chamarIntegracao, integracoesAtivas, mascarar, urlConsulta } from './api-externa';

/**
 * Consulta de CPF e CNPJ.
 *
 *  1. Dígitos verificadores conferidos NO SISTEMA (app.cpf_cnpj_valido):
 *     inválido não vai para API nenhuma.
 *  2. Variável de controle desligada (cpf_api_habilitada / cnpj_api_habilitada):
 *     para aqui — só a conferência dos dígitos.
 *  3. Cache: integracao.consulta_documento ainda válida (valido_ate) é
 *     reaproveitada, para não repetir consulta (paga, no futuro).
 *  4. APIs ativas por prioridade (Integrações); o resultado é guardado.
 *
 * BrasilAPI (aberta):
 *  - CPF  /cpf/v1  -> isValid + UFs da região fiscal (NÃO traz nome nem situação)
 *  - CNPJ /cnpj/v1 -> dados da Receita (Minha Receita): razão social, situação, endereço...
 */

export type TipoDocumento = 'CPF' | 'CNPJ';

/** Quanto tempo uma consulta vale antes de consultar de novo. */
const VALIDADE_DIAS: Record<TipoDocumento, number> = { CPF: 365, CNPJ: 30 };
/** Nível gravado em consulta_documento (1 = dígito/região, 3 = dados completos). */
const NIVEL: Record<TipoDocumento, number> = { CPF: 1, CNPJ: 3 };
const CONTROLE: Record<TipoDocumento, string> = { CPF: 'cpf_api_habilitada', CNPJ: 'cnpj_api_habilitada' };

export function normalizarDocumento(tipo: TipoDocumento, bruto: string): string {
  return tipo === 'CPF' ? bruto.replace(/\D/g, '') : bruto.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

export async function digitosValidos(tipo: TipoDocumento, documento: string): Promise<boolean> {
  const [r] = await prisma.$queryRaw<{ v: boolean }[]>`SELECT app.cpf_cnpj_valido(${documento}, ${tipo === 'CPF' ? 'PF' : 'PJ'}) AS v`;
  return r?.v === true;
}

export interface ResultadoDocumento {
  documento: string;
  tipo: TipoDocumento;
  /** dígitos verificadores conferem (e, se a API respondeu, ela confirma) */
  valido: boolean;
  /** local = só dígitos; cache = consulta anterior ainda válida; api = consultado agora */
  fonte: 'local' | 'cache' | 'api';
  /** false = a API respondeu que não existe (ex.: CNPJ não encontrado na Receita) */
  encontrado?: boolean;
  situacao?: string | null;
  resumo?: Record<string, unknown>;
  integracao?: string;
  consultadoEm?: Date;
  validoAte?: Date | null;
  mensagem?: string;
}

type CorpoCnpj = Record<string, unknown>;

function resumoCnpj(c: CorpoCnpj) {
  return {
    razaoSocial: c.razao_social ?? null,
    nomeFantasia: c.nome_fantasia || null,
    situacao: c.descricao_situacao_cadastral ?? null,
    dataSituacao: c.data_situacao_cadastral ?? null,
    abertura: c.data_inicio_atividade ?? null,
    matrizFilial: c.descricao_identificador_matriz_filial ?? null,
    naturezaJuridica: c.natureza_juridica ?? null,
    porte: c.porte ?? null,
    cnae: c.cnae_fiscal ? `${c.cnae_fiscal} - ${c.cnae_fiscal_descricao ?? ''}`.trim() : null,
    simples: c.opcao_pelo_simples ?? null,
    mei: c.opcao_pelo_mei ?? null,
    telefone: c.ddd_telefone_1 || null,
    email: c.email || null,
    endereco: {
      tipoLogradouro: c.descricao_tipo_de_logradouro || null,
      logradouro: c.logradouro || null,
      numero: c.numero || null,
      complemento: c.complemento || null,
      bairro: c.bairro || null,
      cep: c.cep || null,
      municipio: c.municipio || null,
      uf: c.uf || null,
      codigoIbge: c.codigo_municipio_ibge ?? null,
    },
  };
}

function resumoCpf(c: Record<string, unknown>) {
  return { regiaoFiscal: c.rf ?? null, ufs: Array.isArray(c.ufs) ? c.ufs : [] };
}

function resultadoDoCache(
  tipo: TipoDocumento,
  documento: string,
  linha: { situacao: string | null; dados_retorno: unknown; consultado_em: Date; valido_ate: Date | null; integracao: { codigo: string } | null },
): ResultadoDocumento {
  const dados = (linha.dados_retorno ?? {}) as Record<string, unknown>;
  return {
    documento,
    tipo,
    valido: linha.situacao !== 'INVÁLIDO',
    fonte: 'cache',
    encontrado: true,
    situacao: linha.situacao,
    resumo: tipo === 'CNPJ' ? resumoCnpj(dados) : resumoCpf(dados),
    integracao: linha.integracao?.codigo,
    consultadoEm: linha.consultado_em,
    validoAte: linha.valido_ate,
  };
}

/**
 * Consulta CPF/CNPJ seguindo a regra acima.
 * `forcar` ignora o cache (para teste). `pessoaId` liga a consulta à pessoa, se houver.
 */
export async function consultarDocumento(
  tipo: TipoDocumento,
  bruto: string,
  opcoes: { usuarioId?: string | null; forcar?: boolean; pessoaId?: number | null } = {},
): Promise<ResultadoDocumento> {
  const documento = normalizarDocumento(tipo, bruto);

  // 1) Dígitos
  if (!(await digitosValidos(tipo, documento))) {
    return { documento, tipo, valido: false, fonte: 'local', mensagem: `${tipo} inválido: os dígitos verificadores não conferem.` };
  }

  // 2) Controle
  if (!(await controleLigado(CONTROLE[tipo]))) {
    return { documento, tipo, valido: true, fonte: 'local', mensagem: `Dígitos conferem. A consulta de ${tipo} por API está desligada.` };
  }

  // 3) Cache
  if (!opcoes.forcar) {
    const cache = await prisma.consulta_documento.findFirst({
      where: { documento, tipo, valido_ate: { gt: new Date() } },
      orderBy: { consultado_em: 'desc' },
      select: { situacao: true, dados_retorno: true, consultado_em: true, valido_ate: true, integracao: { select: { codigo: true } } },
    });
    if (cache) return resultadoDoCache(tipo, documento, cache);
  }

  // 4) APIs
  const apis = await integracoesAtivas(tipo);
  if (!apis.length) return { documento, tipo, valido: true, fonte: 'local', mensagem: `Dígitos conferem. Nenhuma integração de ${tipo} ativa.` };

  let falhou = 0;
  const chaveRecusada: string[] = []; // 401/403 com chave enviada: a chave do .env não vale
  const bloqueada: string[] = []; // 401/403 SEM chave: o provedor bloqueou o acesso deste servidor
  for (const api of apis) {
    const r = await chamarIntegracao(api, urlConsulta(api, documento), { [tipo.toLowerCase()]: mascarar(documento) }, opcoes.usuarioId);
    if (r.status === 401 || r.status === 403) {
      if (r.chaveEnviada) chaveRecusada.push(`${api.codigo} (variável ${api.variavel_ambiente})`);
      else bloqueada.push(api.codigo);
      continue;
    }
    if (r.status === null || r.erro) {
      falhou++;
      continue; // fora do ar: tenta a reserva
    }
    const corpo = (r.corpo ?? {}) as Record<string, unknown>;

    let valido: boolean;
    let situacao: string | null;
    let resumo: Record<string, unknown>;
    if (tipo === 'CPF') {
      valido = r.status === 200 && corpo.isValid === true;
      situacao = valido ? 'VÁLIDO' : 'INVÁLIDO';
      resumo = resumoCpf(corpo);
    } else {
      if (r.status === 404) {
        return {
          documento,
          tipo,
          valido: true,
          fonte: 'api',
          encontrado: false,
          integracao: api.codigo,
          mensagem: 'CNPJ com dígitos válidos, mas não encontrado na Receita.',
        };
      }
      valido = r.status === 200;
      situacao = valido ? String(corpo.descricao_situacao_cadastral ?? '') || null : 'INVÁLIDO';
      resumo = valido ? resumoCnpj(corpo) : {};
    }

    const agora = new Date();
    const validoAte = new Date(agora.getTime() + VALIDADE_DIAS[tipo] * 86_400_000);
    await prisma.consulta_documento.create({
      data: {
        pessoa_id: opcoes.pessoaId ?? null,
        documento,
        tipo,
        nivel: NIVEL[tipo],
        situacao,
        dados_retorno: corpo as Prisma.InputJsonValue,
        integracao_id: api.id,
        consultado_em: agora,
        valido_ate: validoAte,
      },
    });
    return { documento, tipo, valido, fonte: 'api', encontrado: true, situacao, resumo, integracao: api.codigo, consultadoEm: agora, validoAte };
  }

  const partes: string[] = [];
  if (chaveRecusada.length) partes.push(`a API recusou a chave: ${chaveRecusada.join(', ')} — confira o .env (API aberta: deixe a variável vazia)`);
  if (bloqueada.length) partes.push(`o provedor bloqueou o acesso deste servidor (HTTP 403, sem chave enviada): ${bloqueada.join(', ')}`);
  if (falhou) partes.push(falhou === 1 ? 'uma API não respondeu agora' : `${falhou} APIs não responderam agora`);
  return { documento, tipo, valido: true, fonte: 'local', mensagem: `Dígitos conferem, mas ${partes.join('; ')}.` };
}
